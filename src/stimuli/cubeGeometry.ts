import type { CubeArrow, CubeCell } from '../types';

type Vector3 = readonly [number, number, number];

export interface FoldedFace {
  right: Vector3;
  down: Vector3;
  normal: Vector3;
}

export const CUBE_EDGE_NAMES = ['top', 'right', 'bottom', 'left'] as const;

const neighborStep: Record<CubeArrow['edge'], readonly [number, number]> = {
  top: [0, -1],
  right: [1, 0],
  bottom: [0, 1],
  left: [-1, 0],
};

const negate = ([x, y, z]: Vector3): Vector3 => [-x, -y, -z];
const vectorEquals = (a: Vector3, b: Vector3) => a.every((value, index) => value === b[index]);
const faceEquals = (a: FoldedFace, b: FoldedFace) =>
  vectorEquals(a.right, b.right) && vectorEquals(a.down, b.down) && vectorEquals(a.normal, b.normal);

function turnFace(face: FoldedFace, edge: CubeArrow['edge']): FoldedFace {
  switch (edge) {
    case 'top': return { right: face.right, down: face.normal, normal: negate(face.down) };
    case 'right': return { right: negate(face.normal), down: face.down, normal: face.right };
    case 'bottom': return { right: face.right, down: negate(face.normal), normal: face.down };
    case 'left': return { right: face.normal, down: face.down, normal: negate(face.right) };
  }
}

/** Fold each square by 90 degrees and preserve its local right/down axes. */
export function foldCubeNet(cells: readonly CubeCell[]): FoldedFace[] {
  if (cells.length !== 6) throw new Error('立方体の展開図は6枚の正方形で構成します．');
  const indices = new Map(cells.map((cell, index) => [`${cell.x},${cell.y}`, index]));
  if (indices.size !== 6 || cells.some(cell => !Number.isInteger(cell.x) || !Number.isInteger(cell.y))) {
    throw new Error('展開図の座標は重複のない整数にしてください．');
  }
  const folded: Array<FoldedFace | undefined> = new Array(6);
  folded[0] = { right: [1, 0, 0], down: [0, 1, 0], normal: [0, 0, 1] };
  const queue = [0];
  for (let head = 0; head < queue.length; head += 1) {
    const index = queue[head];
    const face = folded[index]!;
    const cell = cells[index];
    for (const edge of CUBE_EDGE_NAMES) {
      const [dx, dy] = neighborStep[edge];
      const next = indices.get(`${cell.x + dx},${cell.y + dy}`);
      if (next === undefined) continue;
      const expected = turnFace(face, edge);
      if (folded[next]) {
        if (!faceEquals(folded[next]!, expected)) throw new Error('この形状は立方体に折りたためません．');
      } else {
        folded[next] = expected;
        queue.push(next);
      }
    }
  }
  if (queue.length !== 6) throw new Error('展開図の正方形が接続していません．');
  const result = folded as FoldedFace[];
  if (new Set(result.map(face => face.normal.join(','))).size !== 6) {
    throw new Error('折りたたむと面が重なる展開図です．');
  }
  return result;
}

/** Only outer edges can be marked by the two arrows. */
export function boundaryEdges(cells: readonly CubeCell[]): CubeArrow[] {
  const occupied = new Set(cells.map(cell => `${cell.x},${cell.y}`));
  return cells.flatMap((cell, index) => CUBE_EDGE_NAMES
    .filter(edge => {
      const [dx, dy] = neighborStep[edge];
      return !occupied.has(`${cell.x + dx},${cell.y + dy}`);
    })
    .map(edge => ({ cell: index, edge })));
}

function corner(face: FoldedFace, right: number, down: number): Vector3 {
  const coordinate = (axis: number) => face.normal[axis] + right * face.right[axis] + down * face.down[axis];
  return [coordinate(0), coordinate(1), coordinate(2)];
}

/** Cube edge endpoints use exact integer coordinates; no floating-point tolerance is needed. */
export function foldedEdgeKeyFromFaces(faces: readonly FoldedFace[], arrow: CubeArrow): string {
  const face = faces[arrow.cell];
  if (!face) throw new Error('矢印の面番号が展開図の範囲外です．');
  let endpoints: [Vector3, Vector3];
  switch (arrow.edge) {
    case 'top': endpoints = [corner(face, -1, -1), corner(face, 1, -1)]; break;
    case 'right': endpoints = [corner(face, 1, -1), corner(face, 1, 1)]; break;
    case 'bottom': endpoints = [corner(face, -1, 1), corner(face, 1, 1)]; break;
    case 'left': endpoints = [corner(face, -1, -1), corner(face, -1, 1)]; break;
  }
  return endpoints.map(point => point.join(',')).sort().join('|');
}

export function foldedEdgeKey(cells: readonly CubeCell[], arrow: CubeArrow): string {
  return foldedEdgeKeyFromFaces(foldCubeNet(cells), arrow);
}

export function foldedEdgesMeet(cells: readonly CubeCell[], a: CubeArrow, b: CubeArrow): boolean {
  if (a.cell === b.cell && a.edge === b.edge) return false;
  const faces = foldCubeNet(cells);
  return foldedEdgeKeyFromFaces(faces, a) === foldedEdgeKeyFromFaces(faces, b);
}

export function cubeEdgePairs(cells: readonly CubeCell[], meet: boolean): [CubeArrow, CubeArrow][] {
  const edges = boundaryEdges(cells);
  const faces = foldCubeNet(cells);
  const pairs: [CubeArrow, CubeArrow][] = [];
  for (let i = 0; i < edges.length; i += 1) {
    for (let j = i + 1; j < edges.length; j += 1) {
      if (edges[i].cell === edges[j].cell) continue;
      const same = foldedEdgeKeyFromFaces(faces, edges[i]) === foldedEdgeKeyFromFaces(faces, edges[j]);
      if (same === meet) pairs.push([edges[i], edges[j]]);
    }
  }
  return pairs;
}
