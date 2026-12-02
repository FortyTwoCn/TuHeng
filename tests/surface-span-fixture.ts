import { readFileSync } from 'node:fs';
import { loadGeometryDocument, type ReconstructedSolid3D } from '@tuheng/geometry-core';

export const earDrawing = () =>
  loadGeometryDocument(
    readFileSync('docs/geometry-examples/reconstruction/7-24-THREE-VIEW-COMPLETE.json', 'utf8'),
  );
export function planeAt(mesh: ReconstructedSolid3D, id: number) {
  const face = mesh.surfaces[id];
  const axis = face.normal?.findIndex((v) => Math.abs(v) === 1) ?? -1;
  if (axis < 0) return face.kind;
  const vertex = mesh.triangles[face.triangleIndices[0]][0];
  return 'xyz'[axis] + '=' + mesh.vertices[vertex][axis];
}
