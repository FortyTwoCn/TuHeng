import { describe, expect, it } from 'vitest';
import {
  addDrawing,
  cadGrips,
  confirmSnap,
  createDocument,
  DocumentHistory,
  gripDraftingTarget,
  mergePoints,
  previewCadGrip,
  reconstructDrawing3D,
  solveDraftingSnap,
} from '@tuheng/geometry-core';
import { unjoinedBox } from '../drawing-projection-fixtures';
import { sampleContourPaths } from '../../packages/geometry-core/src/audit/contour-sampling';
import {
  boundaryAt,
  boundaryShape,
} from '../../packages/geometry-core/src/primitives/parametric-geometry';

describe('轮廓接点与端点合并', () => {
  it.each(['夹点拖拽', '合点工具', '容差贴合'])('%s 后恢复矩形区域与闭合实体', (mode) => {
    const { doc, last, start, loose } = unjoinedBox(mode === '容差贴合' ? 0.015 : 1);
    const history = new DocumentHistory(doc);
    let joined = doc;
    if (mode === '夹点拖拽') {
      const grip = cadGrips(doc, last, 'student').find((g) => g.key === 'end')!;
      const target = gripDraftingTarget(doc, grip, [])!;
      expect(target.pointId).toBe(loose.id);
      const snap = solveDraftingSnap(doc, last.viewId, { x: 0.01, y: 0 }, 10, {
        exclude: [loose.id, last.id],
        origins: target.origins,
        grid: false,
      });
      expect(snap.candidate).toMatchObject({ kind: 'COINCIDENT', entityIds: [start.id] });
      const preview = previewCadGrip(doc, grip, snap.position, 'student');
      joined = confirmSnap(doc, preview, snap.candidate!, target.pointId, 'student');
    } else if (mode === '合点工具') joined = mergePoints(doc, loose.id, start.id, 'student');
    if (mode !== '容差贴合') {
      expect(joined.entities.find((e) => e.id === last.id)).toMatchObject({ endPoint: start.id });
      expect(joined.entities.some((e) => e.id === loose.id)).toBe(false);
      history.commit(joined);
      expect(history.undo()).toEqual(doc);
      expect(history.redo()).toEqual(joined);
    }
    const r = reconstructDrawing3D(joined);
    expect(r.audit.status).toBe('PASS');
    expect(r).toMatchObject({
      ok: true,
      scene: { kind: 'SOLID', volumeMm3: expect.closeTo(2800, 6) },
    });
  });
  it('拒绝自环，并且保留题干目标点本身', () => {
    const { doc, last, start, loose } = unjoinedBox();
    expect(() => mergePoints(doc, last.startPoint, loose.id, 'student')).toThrow('零长度');
    start.layerId = 'stem';
    start.lineStyle = 'PROBLEM_VISIBLE';
    const joined = mergePoints(doc, loose.id, start.id, 'student');
    expect(joined.entities.find((p) => p.id === start.id)).toEqual(start);
    expect(() => mergePoints(doc, start.id, loose.id, 'student')).toThrow('只读');
  });
  it('密集圆组按弦高预算减小采样量，仍保持工程容差与极值锚点', () => {
    let doc = createDocument('ISOMETRIC');
    for (let i = 0; i < 16; i++)
      doc = addDrawing(
        doc,
        'circle',
        doc.views[0].id,
        [
          { x: 50 * i, y: 0 },
          { x: 50 * i + 20, y: 0 },
        ],
        'student',
      );
    const circles = doc.entities.filter((e) => e.kind === 'circle');
    const { tolerance } = doc.settings;
    const single = sampleContourPaths(doc, circles.slice(0, 1), tolerance)[0];
    const dense = sampleContourPaths(doc, circles, tolerance)[0];
    expect(dense.points.length).toBeLessThan(single.points.length);
    expect(dense.keyPoints).toEqual(single.keyPoints);
    for (const [i, p] of dense.points.slice(1).entries()) {
      const q = dense.points[i];
      expect(20 - Math.hypot((p.x + q.x) / 2, (p.y + q.y) / 2)).toBeLessThanOrEqual(tolerance / 2);
    }
  });
  it.each(['circle', 'ellipse', 'curve'] as const)(
    '将交点与中途端点强制插入 %s 的有序采样',
    (kind) => {
      let doc = createDocument('ISOMETRIC');
      const viewId = doc.views[0].id;
      if (kind === 'curve')
        doc = addDrawing(
          doc,
          'curve',
          viewId,
          [
            { x: 0, y: 1 },
            { x: 4, y: 9 },
            { x: 12, y: 3 },
          ],
          'student',
        );
      else {
        doc = addDrawing(
          doc,
          'circle',
          viewId,
          [
            { x: 0, y: 0 },
            { x: 12, y: 0 },
          ],
          'student',
        );
        const circle = doc.entities.at(-1)!;
        if (kind === 'ellipse' && circle.kind === 'circle') {
          const { radius, ...attributes } = circle;
          doc.entities[doc.entities.length - 1] = {
            ...attributes,
            kind: 'ellipse',
            majorRadius: radius,
            minorRadius: 5,
            angle: 26,
            startAngle: 0,
            sweep: 360,
          };
        }
      }
      const curve = doc.entities.at(-1)!,
        shape = boundaryShape(doc, curve)!;
      const a = boundaryAt(shape, 0.1731),
        b = boundaryAt(shape, 0.6483);
      doc = addDrawing(doc, 'segment', viewId, [a, { x: a.x + 6, y: a.y + 4 }], 'student');
      doc = addDrawing(
        doc,
        'segment',
        viewId,
        [
          { x: b.x, y: b.y - 5 },
          { x: b.x, y: b.y + 5 },
        ],
        'student',
      );
      const paths = sampleContourPaths(
        doc,
        doc.entities.filter((e) => e.kind !== 'point'),
        0.05,
      );
      for (const expected of [a, b])
        expect(
          Math.min(...paths[0].points.map((p) => Math.hypot(p.x - expected.x, p.y - expected.y))),
        ).toBeLessThan(1e-8);
    },
  );
});
