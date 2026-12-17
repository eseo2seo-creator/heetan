import { shuffle } from "./rng";
import type { Board, EdgeId, Tile, TileId, TileKind, VertexId } from "./types";

/**
 * Pointy-top hex board of radius 2 (19 tiles), axial coordinates.
 * Corners live on an integer lattice: X in units of sqrt(3)/2, Y in units of 1/2.
 */
const RADIUS = 2;

export const TILE_COORDS: { q: number; r: number }[] = [];
for (let q = -RADIUS; q <= RADIUS; q++) {
  for (let r = -RADIUS; r <= RADIUS; r++) {
    if (Math.abs(q + r) <= RADIUS) TILE_COORDS.push({ q, r });
  }
}

export function tileId(q: number, r: number): TileId {
  return `t:${q},${r}`;
}

export function tileCenter(q: number, r: number): { x: number; y: number } {
  return { x: 2 * q + r, y: 3 * r };
}

const CORNER_OFFSETS = [
  [0, -2],
  [1, -1],
  [1, 1],
  [0, 2],
  [-1, 1],
  [-1, -1],
] as const;

function vertexId(x: number, y: number): VertexId {
  return `v:${x},${y}`;
}

function edgeId(a: VertexId, b: VertexId): EdgeId {
  return a < b ? `e:${a}|${b}` : `e:${b}|${a}`;
}

export function vertexPoint(v: VertexId): { x: number; y: number } {
  const [x, y] = v.slice(2).split(",").map(Number);
  return { x, y };
}

export function edgeEndpoints(e: EdgeId): [VertexId, VertexId] {
  const [a, b] = e.slice(2).split("|");
  return [a, b];
}

type Geometry = {
  tileCorners: Map<TileId, VertexId[]>;
  vertexTiles: Map<VertexId, TileId[]>;
  vertexNeighbors: Map<VertexId, VertexId[]>;
  vertexEdges: Map<VertexId, EdgeId[]>;
  tileNeighbors: Map<TileId, TileId[]>;
  vertices: VertexId[];
  edges: EdgeId[];
};

function buildGeometry(): Geometry {
  const tileCorners = new Map<TileId, VertexId[]>();
  const vertexTiles = new Map<VertexId, TileId[]>();
  const vertexNeighbors = new Map<VertexId, Set<VertexId>>();
  const edges = new Set<EdgeId>();

  for (const { q, r } of TILE_COORDS) {
    const id = tileId(q, r);
    const c = tileCenter(q, r);
    const corners = CORNER_OFFSETS.map(([dx, dy]) => vertexId(c.x + dx, c.y + dy));
    tileCorners.set(id, corners);
    corners.forEach((v, i) => {
      if (!vertexTiles.has(v)) vertexTiles.set(v, []);
      vertexTiles.get(v)!.push(id);
      const next = corners[(i + 1) % 6];
      edges.add(edgeId(v, next));
      if (!vertexNeighbors.has(v)) vertexNeighbors.set(v, new Set());
      if (!vertexNeighbors.has(next)) vertexNeighbors.set(next, new Set());
      vertexNeighbors.get(v)!.add(next);
      vertexNeighbors.get(next)!.add(v);
    });
  }

  const vertexEdges = new Map<VertexId, EdgeId[]>();
  for (const e of edges) {
    for (const v of edgeEndpoints(e)) {
      if (!vertexEdges.has(v)) vertexEdges.set(v, []);
      vertexEdges.get(v)!.push(e);
    }
  }

  const tileNeighbors = new Map<TileId, TileId[]>();
  const dirs = [
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, 0],
    [-1, 1],
    [0, 1],
  ];
  for (const { q, r } of TILE_COORDS) {
    tileNeighbors.set(
      tileId(q, r),
      dirs
        .map(([dq, dr]) => ({ q: q + dq, r: r + dr }))
        .filter((n) => Math.abs(n.q) <= RADIUS && Math.abs(n.r) <= RADIUS && Math.abs(n.q + n.r) <= RADIUS)
        .map((n) => tileId(n.q, n.r)),
    );
  }

  return {
    tileCorners,
    vertexTiles,
    vertexNeighbors: new Map([...vertexNeighbors].map(([k, s]) => [k, [...s]])),
    vertexEdges,
    tileNeighbors,
    vertices: [...vertexTiles.keys()],
    edges: [...edges],
  };
}

const G = buildGeometry();

export const ALL_VERTICES: readonly VertexId[] = G.vertices;
export const ALL_EDGES: readonly EdgeId[] = G.edges;
export const tileCorners = (t: TileId) => G.tileCorners.get(t) ?? [];
export const vertexTiles = (v: VertexId) => G.vertexTiles.get(v) ?? [];
export const vertexNeighbors = (v: VertexId) => G.vertexNeighbors.get(v) ?? [];
export const vertexEdges = (v: VertexId) => G.vertexEdges.get(v) ?? [];
export const tileNeighbors = (t: TileId) => G.tileNeighbors.get(t) ?? [];
const EDGE_SET = new Set(G.edges);
export const isVertex = (v: string) => G.vertexTiles.has(v);
export const isEdge = (e: string) => EDGE_SET.has(e);

export const TILE_KIND_COUNTS: Record<TileKind, number> = {
  devroom: 4,
  datacenter: 3,
  meetingroom: 4,
  cafe: 4,
  qalab: 3,
  legacy: 1,
};

export const NUMBER_TOKENS = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];

export function generateBoard(rng: () => number): Board {
  const kinds = shuffle(
    (Object.entries(TILE_KIND_COUNTS) as [TileKind, number][]).flatMap(([k, n]) => Array<TileKind>(n).fill(k)),
    rng,
  );
  const tiles = TILE_COORDS.map(({ q, r }, i): Tile => ({ id: tileId(q, r), q, r, kind: kinds[i], number: null }));
  const producing = tiles.filter((t) => t.kind !== "legacy");
  const byId = new Map(tiles.map((t) => [t.id, t]));
  const hot = (n: number | null) => n === 6 || n === 8;
  for (;;) {
    const numbers = shuffle(NUMBER_TOKENS, rng);
    producing.forEach((t, i) => (t.number = numbers[i]));
    const ok = producing.every((t) => !hot(t.number) || tileNeighbors(t.id).every((n) => !hot(byId.get(n)!.number)));
    if (ok) return { tiles };
  }
}
