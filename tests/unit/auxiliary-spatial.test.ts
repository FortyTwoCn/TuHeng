import { describe, expect, it } from 'vitest';
import {
  adjustProjectionAxis,
  addProjectionAxis,
  changedPlaneProjection,
  createDocument,
  localToSheet,
  projectLocal,
  projectPoint,
  projectionFrames,
  reconstructDrawing3D,
  sheetToLocal,
  solveDraftingSnap,
  trackingGuides,
  viewAxes,
  type AxisConstruction,
} from '@tuheng/geometry-core';
import {
  dot3,
  sub3,
  norm3,
  type SolidPoint,
} from '../../packages/geometry-core/src/reconstruction/spatial-math';
import { outline } from '../drawing-projection-fixtures';
const spec: AxisConstruction = {
  name: 'X1',
  viewName: 'V1',
  parentId: null,
  retainedViewId: 'view-1',
  replacedViewId: 'view-0',
  method: 'FREE',
  referenceEntityId: null,
  anchor: { x: -16, y: -9 },
  through: { x: -19, y: -13 },
  side: -1,
};
const base = () => addProjectionAxis(createDocument('VH_PROJECTION'), spec, 'student');
const close = (a: SolidPoint, b: SolidPoint) => expect(norm3(sub3(a, b))).toBeLessThan(1e-8);
const A: SolidPoint = [12, 20, 14];
describe('换面空间与展开坐标', () => {
  it.each([1, -1] as const)('保留 H 时，轴位于 z=0，空间高度在展开侧 %s 正确还原', (side) => {
    const doc = addProjectionAxis(createDocument('VH_PROJECTION'), { ...spec, side }, 'student'),
      axis = doc.auxiliarySystems![0];
    const frame = projectionFrames(doc).get(axis.newViewId)!;
    close(frame.origin, [16, 9, 0]);
    close(frame.u, [0.6, 0.8, 0]);
    close(frame.v, [0, 0, 1]);
    const unfolded = changedPlaneProjection({ x: -12, y: -20 }, { x: -12, y: 14 }, axis);
    const local = projectPoint(doc, { x: 12, y: 20, z: 14 }, axis.newViewId);
    expect(local.x).toBeCloseTo(6.4);
    expect(local.y).toBeCloseTo(14);
    const expected = localToSheet(doc, axis.newViewId, local);
    expect(expected.x).toBeCloseTo(unfolded.x);
    expect(expected.y).toBeCloseTo(unfolded.y);
  });
  it('保留 V 时在 y=0 上建轴，且二次换面的空间正投影与两次展开一致', () => {
    const doc = addProjectionAxis(
      createDocument('VH_PROJECTION'),
      {
        ...spec,
        retainedViewId: 'view-0',
        replacedViewId: 'view-1',
        anchor: { x: -7, y: 3 },
        viewName: 'H1',
      },
      'student',
    );
    const first = doc.auxiliarySystems![0];
    const second = addProjectionAxis(
      doc,
      {
        ...spec,
        name: 'X2',
        viewName: 'V2',
        retainedViewId: first.newViewId,
        replacedViewId: first.retainedViewId,
        parentId: first.id,
        anchor: { x: -25, y: 25 },
        through: { x: -19, y: 22 },
      },
      'student',
    );
    const frames = projectionFrames(second),
      last = second.auxiliarySystems![1],
      frame = frames.get(last.newViewId)!;
    close(frames.get(first.newViewId)!.origin, [7, 0, 3]);
    expect(Math.abs(dot3(frame.normal, frames.get(first.newViewId)!.normal))).toBeLessThan(1e-8);
    const retained = changedPlaneProjection({ x: -12, y: 14 }, { x: -12, y: -20 }, first);
    const expected = changedPlaneProjection(retained, { x: -12, y: 14 }, last);
    const actual = localToSheet(second, last.newViewId, projectLocal(frame, A));
    expect(actual.x).toBeCloseTo(expected.x);
    expect(actual.y).toBeCloseTo(expected.y);
  });
  it('调整父轴时二次换面的局部锚点随之移动，学生不能修改教师轴', () => {
    const doc = base(),
      parent = doc.auxiliarySystems![0];
    const chain = addProjectionAxis(
      doc,
      {
        ...spec,
        name: 'X2',
        viewName: 'H2',
        retainedViewId: parent.newViewId,
        replacedViewId: parent.retainedViewId,
        parentId: parent.id,
        anchor: { x: -10, y: -8 },
        through: { x: -12, y: -12 },
      },
      'student',
    );
    const previous = chain.auxiliarySystems![1],
      local = sheetToLocal(chain, parent.newViewId, previous.anchor);
    const changed = adjustProjectionAxis(chain, parent.id, 3, 38, 1, 'student'),
      [first, child] = changed.auxiliarySystems!;
    const actual = sheetToLocal(changed, first.newViewId, child.anchor);
    expect(actual.x).toBeCloseTo(local.x);
    expect(actual.y).toBeCloseTo(local.y);
    expect(child.oldAxis.anchor).toEqual(first.anchor);
    expect(child.oldAxis.tangent).toEqual(first.tangent);
    const locked = addProjectionAxis(createDocument('VH_PROJECTION'), spec, 'teacher');
    expect(() =>
      adjustProjectionAxis(locked, locked.auxiliarySystems![0].id, 3, 38, 1, 'student'),
    ).toThrow();
  });
  it('点、线、面和辅助面上的已画图元共享对应关系，正交落点为 a1′', () => {
    const doc = base(),
      axis = doc.auxiliarySystems![0],
      frame = projectionFrames(doc).get(axis.newViewId)!;
    const points: SolidPoint[] = [A, [22, 25, 23], [28, 14, 17]];
    for (const v of [0, 1, 2])
      outline(
        doc,
        v,
        'v' + v,
        points.map((p) => {
          const q = v === 2 ? projectLocal(frame, p) : { x: p[0], y: p[v === 0 ? 2 : 1] };
          return [q.x, q.y];
        }),
      );
    for (const e of doc.entities)
      if (e.kind === 'point')
        e.name = ['a', 'b', 'c'][Number(e.id.slice(-1))] + (e.viewId === 'view-0' ? "'" : '');
    const result = reconstructDrawing3D(doc);
    if (!result.ok || result.scene.kind !== 'DESCRIPTIVE_GEOMETRY') throw Error('空间重建失败');
    const scene = result.scene,
      plane = scene.auxiliaryPlanes[0],
      foot = plane.feet.find((f) => f.label === 'a1′')!;
    close(foot.foot, [19.84, 14.12, 14]);
    expect(dot3(sub3(foot.point, foot.foot), frame.u)).toBeCloseTo(0);
    expect(dot3(sub3(foot.point, foot.foot), frame.v)).toBeCloseTo(0);
    expect(foot.sources.map((s) => s.entityId).sort()).toEqual(['v0-p0', 'v1-p0', 'v2-p0']);
    expect(plane.segments).toHaveLength(3);
    expect(scene.faces[0].sources.some((s) => s.viewId === axis.newViewId)).toBe(true);
  });
  it('F8 和方向线使用 X1 局部轴，垂线联立轴线，留面追踪可跨轴并传递旧轴距离', () => {
    const doc = base(),
      axis = doc.auxiliarySystems![0],
      id = axis.newViewId;
    outline(
      doc,
      0,
      'v',
      [
        [12, 14],
        [24, 18],
      ],
      false,
    );
    outline(
      doc,
      1,
      'h',
      [
        [12, 20],
        [24, 28],
      ],
      false,
    );
    expect(viewAxes(doc, id).x.x).toBeCloseTo(1);
    const origin = { x: 2, y: 6 };
    for (const [p, label, x, y] of [
      [{ x: 8.8, y: 6.2 }, '平行于 X1', 8.8, 6],
      [{ x: 2.2, y: 10 }, '垂直于 X1', 2, 10],
    ] as const) {
      const snap = solveDraftingSnap(doc, id, p, 10, {
        ortho: true,
        origins: [origin],
        objects: false,
        axes: false,
      });
      expect(snap.position.x).toBeCloseTo(x);
      expect(snap.position.y).toBeCloseTo(y);
      expect(snap.candidate?.label).toContain(label);
    }
    const foot = solveDraftingSnap(doc, id, { x: 2.03, y: 0.07 }, 10, {
      ortho: true,
      origins: [origin],
      axes: true,
    });
    expect(foot.position.x).toBeCloseTo(2);
    expect(foot.position.y).toBeCloseTo(0);
    expect(foot.candidate?.reference).toEqual({ kind: 'projectionAxis', systemId: axis.id });
    const basePoint = { x: 12, y: -20 };
    const guides = trackingGuides(doc, id, [{ viewId: axis.retainedViewId, position: basePoint }]);
    expect(guides.guides.find((g) => g.label.includes('X1'))?.direction.x).toBeCloseTo(0);
    const x = sheetToLocal(doc, id, localToSheet(doc, axis.retainedViewId, basePoint)).x;
    const aligned = solveDraftingSnap(doc, id, { x: x + 0.1, y: 10 }, 12, {
      axes: false,
      projection: true,
    });
    expect(aligned.position.x).toBeCloseTo(x);
    expect(aligned.candidate?.label).toContain('X1');
    const exact = solveDraftingSnap(doc, id, { x: x + 0.1, y: 14.15 }, 12, {
      projection: true,
      axes: false,
    });
    expect(exact.position.x).toBeCloseTo(x);
    expect(exact.position.y).toBeCloseTo(14);
    expect(exact.candidate?.entityIds.sort()).toEqual(['h-p0', 'v-p0']);
  });
});
