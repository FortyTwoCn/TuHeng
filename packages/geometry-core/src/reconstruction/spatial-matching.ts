import type { SpatialSegment } from './spatial-faces';
import type { ProjectionDirection } from '../projection-coordinates';
import { distance } from '../vectors';
import type {
  ProjectedPoint,
  ProjectionWire,
  ProjectionSource,
  SpatialPoint,
} from './spatial-wire';

export function matchProjectionNodes(
  front: ProjectedPoint[],
  top: ProjectedPoint[],
  side: ProjectedPoint[],
  wires: ProjectionWire[],
  tolerance: number,
  guide: (a: ProjectedPoint, b: ProjectedPoint) => number,
  grouped: (a: ProjectedPoint, b: ProjectedPoint) => boolean,
) {
  const neighbors = new Map<string, Set<string>>();
  for (const {
    ends: [a, b],
    role,
  } of wires)
    if (role !== 'CONSTRUCTION')
      for (const [from, to] of [
        [a, b],
        [b, a],
      ]) {
        const list = neighbors.get(from) ?? new Set<string>();
        list.add(to);
        neighbors.set(from, list);
      }
  const close = (a: number, b: number) => Math.abs(a - b) <= tolerance;
  const compatible = (a: ProjectedPoint, b: ProjectedPoint) =>
    !a.name || !b.name || a.name === b.name;
  type Pair = {
    a: ProjectedPoint;
    b: ProjectedPoint;
    w?: ProjectedPoint;
    rank: number;
    support: number;
  };
  const pairs: Pair[] = [];
  const bySide = [new Map<string, Pair[]>(), new Map<string, Pair[]>()];
  for (const a of front)
    for (const b of top) {
      if (!compatible(a, b) || (!close(a.projected.x, b.projected.x) && !grouped(a, b))) continue;
      const matches = side.filter(
        (w) =>
          compatible(a, w) &&
          compatible(b, w) &&
          close(w.projected.x, b.projected.y) &&
          close(w.projected.y, a.projected.y),
      );
      const rank = guide(a, b) * 4 + (matches.length === 1 ? 2 : 0);
      const pair = { a, b, w: matches.length === 1 ? matches[0] : undefined, rank, support: 0 };
      pairs.push(pair);
      if (pairs.length > 12000) return [];
      for (const [i, node] of [a, b].entries()) {
        const bucket = bySide[i].get(node.nodeId) ?? [];
        bucket.push(pair);
        bySide[i].set(node.nodeId, bucket);
      }
    }
  // A repeated X is often resolved by the other end of its segment. Prefer a
  // pairing for which the incident lines also correspond in the other views.
  const linked = (a: string, b: string) => a === b || !!neighbors.get(a)?.has(b);
  for (const pair of pairs) {
    const connected = [...(neighbors.get(pair.a.nodeId) ?? [])].filter((id) =>
      bySide[0]
        .get(id)
        ?.some(
          (other) =>
            linked(pair.b.nodeId, other.b.nodeId) &&
            (!pair.w || !other.w || linked(pair.w.nodeId, other.w.nodeId)),
        ),
    );
    pair.support = connected.length;
  }
  const best = bySide.map(
    (map) =>
      new Map(
        [...map].map(([id, ps]) => {
          const rank = Math.max(...ps.map((p) => p.rank));
          const strongest = ps.filter((p) => p.rank === rank);
          const support = Math.max(...strongest.map((p) => p.support));
          return [id, strongest.filter((p) => p.support === support)];
        }),
      ),
  );
  // A projected node can stand for a whole chain parallel to the viewing direction.
  // Each counterpart must uniquely require it. Connectivity or distinct side
  // projections distinguish accumulation from an arbitrary choice of orientation.
  const allowed = bySide.map((map, i) => {
    const accepted = new Set<Pair>();
    for (const [node, ps] of map) {
      const highest = Math.max(...ps.map((p) => p.rank));
      const rivals = ps.filter((p) => p.rank === highest);
      const opposite = (p: Pair) => (i === 0 ? p.b.nodeId : p.a.nodeId);
      if (
        rivals.length > 1 &&
        rivals.every((p) => {
          const options = best[1 - i].get(opposite(p))!;
          return options.length === 1 && options[0] === p;
        })
      ) {
        const unseen = new Set(rivals.map(opposite));
        const queue = [opposite(rivals[0])];
        unseen.delete(queue[0]);
        for (const id of queue)
          for (const n of neighbors.get(id) ?? []) if (unseen.delete(n)) queue.push(n);
        const sides = new Set(rivals.flatMap((p) => (p.w ? [p.w.nodeId] : [])));
        if (!unseen.size || sides.size === rivals.length) {
          for (const p of rivals) accepted.add(p);
          continue;
        }
      }
      const strongest = best[i].get(node)!;
      if (strongest.length === 1) accepted.add(strongest[0]);
    }
    return accepted;
  });
  return pairs.filter((p) => allowed[0].has(p) && allowed[1].has(p));
}

export function spatialSegments(
  points: SpatialPoint[],
  wires: ProjectionWire[],
  tolerance: number,
) {
  const covered = new Set<ProjectionWire>();
  const candidates = new Map<string, SpatialPoint[]>();
  for (const point of points)
    for (const { nodeId } of point.projections) {
      const matching = candidates.get(nodeId) ?? [];
      matching.push(point);
      candidates.set(nodeId, matching);
    }
  const byPair = new Map<
    string,
    {
      ends: [SpatialPoint, SpatialPoint];
      lines: Map<ProjectionDirection, ProjectionWire>;
    }
  >();
  for (const wire of wires) {
    const [a, b] = wire.ends;
    for (const first of candidates.get(a) ?? [])
      for (const last of candidates.get(b) ?? []) {
        if (first === last) continue;
        const ends: [SpatialPoint, SpatialPoint] =
          first.id < last.id ? [first, last] : [last, first];
        const key = JSON.stringify(ends.map(({ id }) => id));
        const pair = byPair.get(key) ?? { ends, lines: new Map() };
        pair.lines.set(wire.direction, wire);
        byPair.set(key, pair);
      }
  }
  const segments = [...byPair.values()].flatMap(({ ends, lines }): SpatialSegment[] => {
    const sources: ProjectionSource[] = [];
    const roles: SpatialSegment['role'][] = [];
    for (const direction of ['V', 'H', 'W'] as const) {
      const line = lines.get(direction);
      if (line) {
        sources.push({ viewId: line.viewId, entityId: line.entityId });
        roles.push(line.role);
        continue;
      }
      const [a, b] = ends.map(({ projections }) =>
        projections.find((p) => p.direction === direction),
      );
      if (a && b && distance(a.projected, b.projected) <= tolerance) {
        sources.push(a);
        if (a.entityId !== b.entityId) sources.push(b);
      } else if (direction !== 'W' || (a && b)) return [];
    }
    for (const wire of lines.values()) covered.add(wire);
    const role = roles.includes('CONSTRUCTION')
      ? 'CONSTRUCTION'
      : roles.includes('ANSWER')
        ? 'ANSWER'
        : 'PROBLEM';
    return [
      {
        ends: [ends[0].id, ends[1].id],
        points: [ends[0].position, ends[1].position],
        role,
        sources,
      },
    ];
  });
  return { segments, covered };
}
