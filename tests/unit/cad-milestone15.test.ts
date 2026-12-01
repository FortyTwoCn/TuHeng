import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GeometryDocument, type Vec2 } from '@tuheng/contracts';
import {
  addDrawing,
  cadStep,
  combineAnswer,
  createDocument,
  drawingLayer,
  exportDocumentToDxf,
  exportGeometryBundle,
  importDxfToDocument,
  inspectDrawing,
  loadGeometryDocument,
  point,
  setCadAppearance,
  snapCandidates,
  solveDraftingSnap,
  startCadSession,
  targetCapabilities,
  trackingBase,
  type DraftingSnapOptions,
} from '@tuheng/geometry-core';

const view = 'view-0';
const v = (x: number, y: number) => ({ x, y });
const sheet = () => createDocument('VHW_PROJECTION');
const add = (d: GeometryDocument, a: Vec2, b: Vec2) =>
  addDrawing(d, 'segment', view, [a, b], 'student');
const solve = (doc: GeometryDocument, pointer: Vec2, options: DraftingSnapOptions = {}) =>
  solveDraftingSnap(doc, view, pointer, 5, { axes: false, ...options });

describe('milestone 15 snapping', () => {
  it.each([
    [v(21.8, 10.3), v(20, 10)],
    [v(22.8, 10.2), v(25, 10)],
    [v(10.2, 21.8), v(10, 20)],
    [v(9.8, 22.8), v(10, 25)],
  ])('continues grid quantization from a tracked origin at %j', (pointer, expected) => {
    const { candidate, position } = solve(sheet(), pointer, {
      origins: [v(10, 10)],
      trackingBases: [],
      grid: true,
      gridSpacing: 5,
      objects: false,
    });
    expect(position).toEqual(expected);
    expect(candidate).toMatchObject({ kind: 'GRID', tracks: [{ point: v(10, 10) }] });
  });

  it('keeps the off-grid elevation of an active direction and snaps only its free coordinate', () => {
    const { candidate, position } = solve(sheet(), v(29.1, 12.6), {
      origins: [v(9, 12.4)],
      grid: true,
      gridSpacing: 5,
      objects: false,
    });
    expect(position).toEqual(v(30, 12.4));
    expect(candidate?.kind).toBe('GRID');
  });

  it('lets nearby real features and exact compound intersections take precedence over the grid', () => {
    const options = { origins: [v(10, 10)], grid: true, trackingBases: [] };
    const p = v(29.4, 10.6);
    const annotated = addDrawing(sheet(), 'point', view, [p], 'student');
    expect(solve(annotated, v(29.2, 10.5), options).candidate).toMatchObject({
      kind: 'COINCIDENT',
      position: p,
    });
    const crossing = add(sheet(), v(31, 4), v(31, 18));
    expect(
      solve(crossing, v(31.3, 10.3), { ...options, objectTypes: ['intersection'] }).candidate,
    ).toMatchObject({ composite: 'constraints', position: v(31, 10) });
  });

  it('uses a remote oblique edge only after a feature on that edge has been acquired', () => {
    const doc = add(sheet(), v(70, 80), v(80, 85));
    const origin = v(10, 20),
      pointer = v(30, 30.2);
    const options: DraftingSnapOptions = { origins: [origin], objectTypes: [] };
    expect(solve(doc, pointer, options)).toMatchObject({ position: pointer, candidate: undefined });
    const source = doc.entities.at(-1)!;
    const base = trackingBase(doc, view, {
      kind: 'MIDPOINT',
      position: v(75, 82.5),
      entityIds: [source.id],
      distance: 0,
    });
    expect(solve(doc, pointer, { ...options, trackingBases: [base] }).candidate).toMatchObject({
      kind: 'PARALLEL',
      guide: { sourceId: source.id, implicit: true },
    });
  });

  it('uses a nearby oblique edge for intentional directions and preserves the axis and grid', () => {
    const doc = add(sheet(), v(28, 34), v(34, 37));
    expect(
      solve(doc, v(30, 30.1), { origins: [v(10, 20)], objectTypes: [] }).candidate,
    ).toMatchObject({ kind: 'PARALLEL', guide: { implicit: true } });
    const shallow = add(sheet(), v(22, 23), v(44, 23.8));
    const options: DraftingSnapOptions = { origins: [v(10, 20)], objectTypes: [] };
    expect(solve(shallow, v(30, 20.55), options).candidate?.kind).toBe('AXIS_DIRECTION');
    expect(solve(shallow, v(30.7, 20.55), { ...options, grid: true }).candidate).toMatchObject({
      kind: 'GRID',
      position: v(30, 20),
    });
  });

  it('releases a retained endpoint outside 115 percent of the CSS capture radius', () => {
    const target = v(20, 20);
    const doc = addDrawing(sheet(), 'point', view, [target], 'student');
    const options = { axes: false, objectTypes: ['endpoint'] as const };
    const previous = snapCandidates(doc, view, v(21.8, 20), 5, undefined, options)[0];
    expect(
      snapCandidates(doc, view, v(22.2, 20), 5, undefined, { ...options, previous })[0]?.position,
    ).toEqual(target);
    expect(snapCandidates(doc, view, v(22.4, 20), 5, undefined, { ...options, previous })).toEqual(
      [],
    );
  });

  it('guards extended crossings by acute angle, extension reach and an 8 px capture radius', () => {
    const intersection = v(20, 20);
    const options = { objectTypes: ['intersection'] as const, threshold: 16 };
    const horizontal = add(sheet(), v(2, 20), v(10, 20));
    const nearby = add(horizontal, v(20, 6), v(20, 14));
    expect(solve(nearby, v(20.9, 20.9), options).candidate).toMatchObject({
      composite: 'extension',
      position: intersection,
    });
    expect(solve(nearby, v(21.65, 20), options).candidate).toBeUndefined();
    const shallow = add(horizontal, v(28, 20.4), v(38, 20.9));
    expect(solve(shallow, intersection, options).candidate).toBeUndefined();
    const distant = add(horizontal, v(20, 100), v(20, 110));
    expect(solve(distant, intersection, options).candidate).toBeUndefined();
  });
});

describe('business line roles', () => {
  it('changes roles without altering a shared answer endpoint and preserves style through DXF', () => {
    const original = add(sheet(), v(14, 22), v(24, 22));
    const answer = original.entities.at(-1)!;
    if (answer.kind !== 'segment') throw Error('Expected segment');
    let session = startCadSession('segment', original, view, 'teacher');
    session = cadStep(session, original, {
      type: 'point',
      position: v(24, 22),
      entityId: answer.endPoint,
    }).session!;
    const doc = cadStep({ ...session, lineRole: 'ANSWER' }, original, {
      type: 'point',
      position: v(32, 29),
    }).document!;
    const second = doc.entities.at(-1)!;
    const correction = setCadAppearance(
      doc,
      [second.id],
      { pattern: 'PHANTOM', widthMm: 0.25 },
      'teacher',
      'AI_CORRECTION',
    );
    const line = correction.entities.find((e) => e.id === second.id)!;
    expect(line).toMatchObject({
      kind: 'segment',
      layerId: drawingLayer(correction, 'AI_CORRECTION')!.id,
      lineStyle: 'AI_CORRECTION',
    });
    if (line.kind !== 'segment') throw Error('Expected segment');
    expect(line.startPoint).not.toBe(answer.endPoint);
    expect(point(correction, line.startPoint)).toEqual(point(original, answer.endPoint));
    expect(correction.entities.find((e) => e.id === answer.id)).toEqual(answer);
    const bundle = exportGeometryBundle(correction);
    expect(bundle.narrative).toContain('AI_CORRECTION，AI_CORRECTION，PHANTOM');
    expect(bundle.derivedRelations.some((r) => r.entityIds.includes(line.id))).toBe(false);
    const imported = importDxfToDocument(exportDocumentToDxf(correction)).document;
    expect(
      imported.entities.find((e) => e.kind === 'segment' && e.lineStyle === 'AI_CORRECTION'),
    ).toMatchObject({ appearance: { pattern: 'PHANTOM', widthMm: 0.25 } });
    expect(
      inspectDrawing(correction).views.flatMap((view) =>
        view.boundary.map((path) => path.entity.id),
      ),
    ).toEqual([answer.id]);
    const student = importDxfToDocument(exportDocumentToDxf(correction), { role: 'student' });
    expect(student.document.entities.every((e) => e.layerId === 'answer')).toBe(true);
    expect(student.warnings.some((warning) => warning.message.includes('AI 纠错线'))).toBe(true);
  });

  it('keeps the legacy JSON unchanged and prevents changes to legacy infinite lines and frozen layers', () => {
    const raw = readFileSync('docs/geometry-examples/pen-repair/auxiliary-1366.json', 'utf8');
    const legacy = loadGeometryDocument(raw);
    expect(legacy).toEqual(JSON.parse(raw));
    const line = legacy.entities.find((e) => e.kind === 'line')!;
    expect(line).toBeDefined();
    expect(() => startCadSession('xl', legacy, view, 'teacher')).toThrow('未识别的 CAD 命令');
    expect(
      targetCapabilities(legacy, { kind: 'entity', entityId: line.id }, 'teacher'),
    ).toMatchObject({ editable: false, referenceable: true, snappable: true });
    expect(() => setCadAppearance(legacy, [line.id], { pattern: 'CENTER' }, 'teacher')).toThrow();
    const doc = add(sheet(), v(10, 15), v(24, 15));
    const id = doc.entities.at(-1)!.id;
    expect(() => setCadAppearance(doc, [id], {}, 'student', 'PROBLEM')).toThrow(/学生/);
    const correction = setCadAppearance(
      doc,
      [id],
      { pattern: 'DASHED' },
      'teacher',
      'AI_CORRECTION',
    );
    expect(() => combineAnswer(sheet(), correction)).toThrow('GEOMETRY_STEM_CHANGED');
    expect(GeometryDocument.safeParse(correction).success).toBe(true);
  });
});
