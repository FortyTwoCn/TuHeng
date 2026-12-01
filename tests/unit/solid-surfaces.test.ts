import { describe, expect, it } from 'vitest';
import {
  addProjectionAxis,
  reconstructSolid3D,
  type ReconstructedSolid3D,
} from '@tuheng/geometry-core';
import { boxDrawing, cylinderDrawing, outline } from '../drawing-projection-fixtures';
import {
  linkedSurfaces,
  pickSolidFace,
  projectSolid,
} from '../../packages/geometry-editor/src/modules/solid3d/solid-view';

const solid = (doc = boxDrawing()) => {
  const result = reconstructSolid3D(doc);
  if (!result.ok) throw Error(result.reason);
  return result.solid;
};
function reversible(mesh: ReconstructedSolid3D) {
  expect(mesh.surfaces.flatMap((s) => s.triangleIndices).sort((a, b) => a - b)).toEqual(
    mesh.triangles.map((_, i) => i),
  );
  for (const s of mesh.surfaces) {
    for (const i of s.triangleIndices) expect(mesh.triangleSurfaceIds[i]).toBe(s.id);
    for (const id of s.linkedEntityIds) expect(mesh.entityToSurfaceIds[id]).toContain(s.id);
  }
}
describe('完整物理表面及其投影', () => {
  it('箱体六个连通平面均回投到三个视图，内部三角边不参与匹配', () => {
    const mesh = solid();
    expect(mesh.surfaces).toHaveLength(6);
    reversible(mesh);
    for (const s of mesh.surfaces) {
      expect(s.kind).toBe('PLANAR');
      expect(s.triangleIndices.length).toBeGreaterThanOrEqual(2);
      expect(Object.keys(s.linkedByView).sort()).toEqual(['view-0', 'view-1', 'view-2']);
      expect(s.boundaryLoops).toHaveLength(1);
    }
    const top = mesh.surfaces.find((s) => s.normal?.[2] === 1)!;
    expect(top.linkedByView['view-0'].sort()).toEqual(['front-3', 'front-p2', 'front-p3']);
    expect(top.linkedByView['view-1'].sort()).toEqual([
      'top-1',
      'top-2',
      'top-3',
      'top-4',
      'top-p0',
      'top-p1',
      'top-p2',
      'top-p3',
    ]);
    expect(top.linkedByView['view-2'].sort()).toEqual(['left-3', 'left-p2', 'left-p3']);
    expect(mesh.entityToSurfaceIds['front-p2']).toContain(top.id);
    expect(mesh.entityToSurfaceIds['front-p0']).not.toContain(top.id);
    expect(linkedSurfaces(mesh, new Set(['unrelated']))).toEqual(new Set());
  });
  it('贯穿孔内壁、外圆柱和两个环状端面分别完整，侧投影仅关联对应素线', () => {
    const mesh = solid(cylinderDrawing(true));
    expect(mesh.surfaces.map((s) => s.kind).sort()).toEqual([
      'CYLINDRICAL',
      'CYLINDRICAL',
      'PLANAR',
      'PLANAR',
    ]);
    const wall = mesh.surfaces.find((s) => s.cylinder?.radius === 4)!;
    expect(wall.triangleIndices.length).toBeGreaterThan(32);
    expect(wall.linkedByView['view-1']).toEqual(['through']);
    for (const v of [0, 2])
      expect(wall.linkedByView['view-' + v].sort()).toEqual(
        [-4, 4]
          .flatMap((x) => ['1', 'p0', 'p1'].map((part) => 'hidden-' + v + '-' + x + '-' + part))
          .sort(),
      );
    for (const s of mesh.surfaces) expect(s.boundaryLoops).toHaveLength(2);
    reversible(mesh);
    // The hole's 2D circle is shared with the rims, but picking the wall selects only the wall.
    expect(mesh.entityToSurfaceIds.through).toHaveLength(3);
    expect(
      linkedSurfaces(mesh, new Set(), {
        viewId: 'view-1',
        entityIds: wall.linkedEntityIds,
        surfaceId: wall.id,
      }),
    ).toEqual(new Set([wall.id]));
  });
  it('同一外圆由两个半圆图元构成时还原为一张柱面', () => {
    const doc = cylinderDrawing();
    const circle = doc.entities.find((e) => e.id === 'outside');
    if (circle?.kind !== 'circle') throw Error('夹具缺少外圆');
    doc.entities = doc.entities.filter((e) => e !== circle);
    for (const startAngle of [0, 180])
      doc.entities.push({
        ...circle,
        kind: 'arc',
        id: 'arc-' + startAngle,
        startAngle,
        sweep: 180,
      });
    const mesh = solid(doc),
      walls = mesh.surfaces.filter((s) => s.kind === 'CYLINDRICAL');
    expect(walls).toHaveLength(1);
    expect(walls[0].linkedByView['view-1'].sort()).toEqual(['arc-0', 'arc-180']);
  });
  it('孔洞保持穿透，环面任一侧拾取相同物理面并回传所有实体', () => {
    const mesh = solid(cylinderDrawing(true)),
      view = projectSolid(mesh, { yaw: Math.PI, pitch: Math.PI / 2, zoom: 1 }, 600, 400, false);
    const hit = (p: [number, number, number]) => {
      const q = view.at(p);
      return pickSolidFace(mesh, view, q.x, q.y);
    };
    expect(hit([0, 0, 15])).toBeUndefined();
    const a = hit([7, 1, 15]),
      b = hit([-7, -1, 15]);
    expect(a).toBeDefined();
    expect(a).toEqual(b);
    expect(a?.entityIds).toContain('through');
  });
  it('保留面内斜轴上的辅助视图仅匹配重合边，剔除横穿面内部的无关图元', () => {
    const doc = addProjectionAxis(
      boxDrawing(),
      {
        name: 'X1',
        viewName: 'V1',
        method: 'FREE',
        retainedViewId: 'view-1',
        replacedViewId: 'view-0',
        parentId: null,
        anchor: { x: 0, y: 0 },
        through: { x: -3, y: -4 },
        side: 1,
        referenceEntityId: null,
      },
      'student',
    );
    const length = 20 * 0.6 + 14 * 0.8;
    outline(
      doc,
      3,
      'aux-top',
      [
        [0, 10],
        [length, 10],
      ],
      false,
    );
    outline(
      doc,
      3,
      'aux-cross',
      [
        [2, 5],
        [8, 7],
      ],
      false,
    );
    const mesh = solid(doc),
      top = mesh.surfaces.find((s) => s.normal?.[2] === 1)!;
    expect(top.linkedByView[doc.views[3].id].sort()).toEqual([
      'aux-top-1',
      'aux-top-p0',
      'aux-top-p1',
    ]);
    expect(mesh.entityToSurfaceIds['aux-cross-1']).toBeUndefined();
    const plane = mesh.auxiliaryPlanes[0];
    expect(plane.axisName).toBe('X1');
    expect(plane.feet).toHaveLength(8);
    const edge = plane.segments.find((s) =>
      s.sources.some((source) => source.entityId === 'aux-top-1'),
    )!;
    expect(edge.surfaceIds).toHaveLength(2);
    expect(
      linkedSurfaces(mesh, undefined, { viewId: doc.views[3].id, surfaceIds: edge.surfaceIds }),
    ).toEqual(new Set(edge.surfaceIds));
  });
});
