export const RESOURCES = ["code", "server", "spec", "coffee", "test"] as const;
export type Resource = (typeof RESOURCES)[number];

export type TileKind =
  | "devroom"
  | "datacenter"
  | "meetingroom"
  | "cafe"
  | "qalab"
  | "legacy";

export type ResourceCount = Record<Resource, number>;

export type PlayerId = string;
export type VertexId = string;
export type EdgeId = string;
export type TileId = string;

export type Tile = {
  id: TileId;
  q: number;
  r: number;
  kind: TileKind;
  number: number | null;
};

export type Board = {
  tiles: Tile[];
};

export type Building = { owner: PlayerId; kind: "service" | "platform" };

export type Player = {
  id: PlayerId;
  nickname: string;
  disconnected: boolean;
  /** Computer player: plays its own turns on the server and is never marked disconnected. */
  bot?: boolean;
};

export type TradeOffer = {
  give: ResourceCount;
  want: ResourceCount;
  responses: Record<PlayerId, "accept" | "reject">;
};

export type Phase =
  | { kind: "setup"; step: number; sub: "service" | "road"; lastService: VertexId | null }
  | { kind: "roll" }
  | { kind: "discard"; pending: Record<PlayerId, number> }
  | { kind: "move-bug" }
  | { kind: "steal"; candidates: PlayerId[] }
  | { kind: "main" }
  | { kind: "finished"; winner: PlayerId };

export type LogEntry = { at: number; text: string };

export type GameState = {
  board: Board;
  bugTile: TileId;
  /** Seat order. players[current] is the player whose turn it is. */
  players: Player[];
  current: number;
  phase: Phase;
  turnDeadline: number;
  lastRoll: [number, number] | null;
  buildings: Record<VertexId, Building>;
  roads: Record<EdgeId, PlayerId>;
  hands: Record<PlayerId, ResourceCount>;
  trade: TradeOffer | null;
  log: LogEntry[];
};

export type Action =
  | { type: "place-setup-service"; vertex: VertexId }
  | { type: "place-setup-road"; edge: EdgeId }
  | { type: "roll" }
  | { type: "discard"; resources: ResourceCount }
  | { type: "move-bug"; tile: TileId }
  | { type: "steal"; target: PlayerId }
  | { type: "build-road"; edge: EdgeId }
  | { type: "build-service"; vertex: VertexId }
  | { type: "build-platform"; vertex: VertexId }
  | { type: "outsource"; give: Resource; get: Resource }
  | { type: "offer-trade"; give: ResourceCount; want: ResourceCount }
  | { type: "respond-trade"; accept: boolean }
  | { type: "confirm-trade"; with: PlayerId }
  | { type: "cancel-trade" }
  | { type: "end-turn" };

export type Ctx = { rng: () => number; now: number };

export type ActionResult = { ok: true; state: GameState } | { ok: false; error: string };

export function emptyHand(): ResourceCount {
  return { code: 0, server: 0, spec: 0, coffee: 0, test: 0 };
}

export function hand(partial: Partial<ResourceCount>): ResourceCount {
  return { ...emptyHand(), ...partial };
}

export const TILE_RESOURCE: Record<TileKind, Resource | null> = {
  devroom: "code",
  datacenter: "server",
  meetingroom: "spec",
  cafe: "coffee",
  qalab: "test",
  legacy: null,
};

export const TURN_MS = 90_000;
export const DISCONNECT_MS = 30_000;
export const WIN_POINTS = 10;
export const LIMITS = { road: 15, service: 5, platform: 4 } as const;
export const COSTS = {
  road: hand({ code: 1, server: 1 }),
  service: hand({ code: 1, server: 1, spec: 1, coffee: 1 }),
  platform: hand({ coffee: 2, test: 3 }),
} as const;
