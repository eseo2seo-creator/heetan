import {
  ALL_EDGES,
  ALL_VERTICES,
  edgeEndpoints,
  generateBoard,
  isEdge,
  isVertex,
  tileCorners,
  vertexEdges,
  vertexNeighbors,
  vertexTiles,
} from "./board";
import { pick, shuffle } from "./rng";
import {
  COSTS,
  LIMITS,
  RESOURCES,
  TILE_RESOURCE,
  TURN_MS,
  WIN_POINTS,
  emptyHand,
  type Action,
  type ActionResult,
  type Ctx,
  type EdgeId,
  type GameState,
  type PlayerId,
  type Resource,
  type ResourceCount,
  type VertexId,
} from "./types";

class Rejected extends Error {}
function fail(message: string): never {
  throw new Rejected(message);
}

const MAX_LOG = 40;

function log(s: GameState, now: number, text: string) {
  s.log.push({ at: now, text });
  if (s.log.length > MAX_LOG) s.log.splice(0, s.log.length - MAX_LOG);
}

const nick = (s: GameState, id: PlayerId) => s.players.find((p) => p.id === id)?.nickname ?? "?";
const currentId = (s: GameState) => s.players[s.current].id;
const handTotal = (h: ResourceCount) => RESOURCES.reduce((sum, r) => sum + h[r], 0);
const hasAll = (h: ResourceCount, cost: ResourceCount) => RESOURCES.every((r) => h[r] >= cost[r]);

function pay(h: ResourceCount, cost: ResourceCount) {
  for (const r of RESOURCES) h[r] -= cost[r];
}
function gain(h: ResourceCount, add: ResourceCount) {
  for (const r of RESOURCES) h[r] += add[r];
}

function isResourceCount(x: unknown): x is ResourceCount {
  if (!x || typeof x !== "object") return false;
  const rec = x as Record<string, unknown>;
  return RESOURCES.every((r) => Number.isInteger(rec[r]) && (rec[r] as number) >= 0);
}

function onlyResources(x: ResourceCount): ResourceCount {
  return Object.fromEntries(RESOURCES.map((r) => [r, x[r]])) as ResourceCount;
}

function setupOrder(n: number): number[] {
  const forward = [...Array(n).keys()];
  return [...forward, ...forward.reverse()];
}

export function score(state: GameState, playerId: PlayerId): number {
  let points = 0;
  for (const b of Object.values(state.buildings)) {
    if (b.owner === playerId) points += b.kind === "platform" ? 2 : 1;
  }
  return points;
}

export function createGame(players: { id: PlayerId; nickname: string; bot?: boolean }[], ctx: Ctx): GameState {
  const board = generateBoard(ctx.rng);
  const order = shuffle(players, ctx.rng);
  const s: GameState = {
    board,
    bugTile: board.tiles.find((t) => t.kind === "legacy")!.id,
    players: order.map((p) => ({ id: p.id, nickname: p.nickname, disconnected: false, ...(p.bot ? { bot: true } : {}) })),
    current: 0,
    phase: { kind: "setup", step: 0, sub: "service", lastService: null },
    turnDeadline: ctx.now + TURN_MS,
    lastRoll: null,
    buildings: {},
    roads: {},
    hands: Object.fromEntries(order.map((p) => [p.id, emptyHand()])),
    trade: null,
    log: [],
  };
  log(s, ctx.now, `게임 시작. 턴 순서: ${s.players.map((p) => p.nickname).join(" → ")}`);
  return s;
}

// ---------- placement rules ----------

function distanceOk(s: GameState, v: VertexId) {
  return isVertex(v) && !s.buildings[v] && vertexNeighbors(v).every((n) => !s.buildings[n]);
}

function roadConnects(s: GameState, owner: PlayerId, e: EdgeId) {
  return edgeEndpoints(e).some((v) => {
    const b = s.buildings[v];
    if (b) return b.owner === owner;
    return vertexEdges(v).some((x) => x !== e && s.roads[x] === owner);
  });
}

const touchesOwnRoad = (s: GameState, owner: PlayerId, v: VertexId) =>
  vertexEdges(v).some((e) => s.roads[e] === owner);

function countOwned(s: GameState, owner: PlayerId, kind: "service" | "platform" | "road") {
  if (kind === "road") return Object.values(s.roads).filter((o) => o === owner).length;
  return Object.values(s.buildings).filter((b) => b.owner === owner && b.kind === kind).length;
}

function checkWin(s: GameState, who: PlayerId, now: number) {
  if (score(s, who) >= WIN_POINTS) {
    s.phase = { kind: "finished", winner: who };
    s.trade = null;
    log(s, now, `🚀 ${nick(s, who)} v1.0 릴리즈!`);
  }
}

// ---------- shared steps (used by actions and by auto-resolution) ----------

function placeSetupService(s: GameState, who: PlayerId, v: VertexId, now: number) {
  if (s.phase.kind !== "setup" || s.phase.sub !== "service") fail("지금은 서비스를 놓을 차례가 아닙니다.");
  if (!distanceOk(s, v)) fail("다른 건설물과 이웃한 자리에는 놓을 수 없습니다.");
  s.buildings[v] = { owner: who, kind: "service" };
  const secondRound = s.phase.step >= s.players.length;
  s.phase = { ...s.phase, sub: "road", lastService: v };
  if (secondRound) {
    const tiles = new Map(s.board.tiles.map((t) => [t.id, t]));
    for (const t of vertexTiles(v)) {
      const res = TILE_RESOURCE[tiles.get(t)!.kind];
      if (res) s.hands[who][res] += 1;
    }
  }
  log(s, now, `${nick(s, who)} 서비스 배치`);
}

function placeSetupRoad(s: GameState, who: PlayerId, e: EdgeId, now: number) {
  if (s.phase.kind !== "setup" || s.phase.sub !== "road") fail("지금은 API 연결을 놓을 차례가 아닙니다.");
  if (!isEdge(e) || s.roads[e]) fail("놓을 수 없는 자리입니다.");
  if (!edgeEndpoints(e).includes(s.phase.lastService!)) fail("방금 놓은 서비스에 이어서 놓아야 합니다.");
  s.roads[e] = who;
  log(s, now, `${nick(s, who)} API 연결 배치`);
  const order = setupOrder(s.players.length);
  const step = s.phase.step + 1;
  s.turnDeadline = now + TURN_MS;
  if (step >= order.length) {
    s.current = 0;
    s.phase = { kind: "roll" };
    log(s, now, `초기 배치 끝. ${nick(s, currentId(s))} 차례`);
  } else {
    s.current = order[step];
    s.phase = { kind: "setup", step, sub: "service", lastService: null };
  }
}

function produce(s: GameState, sum: number) {
  for (const t of s.board.tiles) {
    if (t.number !== sum || t.id === s.bugTile) continue;
    const res = TILE_RESOURCE[t.kind];
    if (!res) continue;
    for (const v of tileCorners(t.id)) {
      const b = s.buildings[v];
      if (b) s.hands[b.owner][res] += b.kind === "platform" ? 2 : 1;
    }
  }
}

function discard(s: GameState, who: PlayerId, resources: ResourceCount, now: number) {
  if (s.phase.kind !== "discard") fail("지금은 카드를 버릴 때가 아닙니다.");
  const need = s.phase.pending[who];
  if (need === undefined) fail("버릴 카드가 없습니다.");
  if (!isResourceCount(resources) || handTotal(resources) !== need) fail(`정확히 ${need}장을 버려야 합니다.`);
  if (!hasAll(s.hands[who], resources)) fail("가지고 있지 않은 자원입니다.");
  pay(s.hands[who], resources);
  const pending = { ...s.phase.pending };
  delete pending[who];
  log(s, now, `${nick(s, who)} 카드 ${need}장 버림`);
  s.phase = Object.keys(pending).length ? { kind: "discard", pending } : { kind: "move-bug" };
}

function randomCards(h: ResourceCount, k: number, rng: () => number): ResourceCount {
  const cards = RESOURCES.flatMap((r) => Array<Resource>(h[r]).fill(r));
  const out = emptyHand();
  for (const r of shuffle(cards, rng).slice(0, k)) out[r] += 1;
  return out;
}

function stealFrom(s: GameState, who: PlayerId, target: PlayerId, rng: () => number, now: number) {
  const card = randomCards(s.hands[target], 1, rng);
  pay(s.hands[target], card);
  gain(s.hands[who], card);
  s.phase = { kind: "main" };
  log(s, now, `${nick(s, who)} → ${nick(s, target)}에게서 자원 1장 가져옴`);
}

function moveBug(s: GameState, who: PlayerId, tile: string, rng: () => number, now: number) {
  if (s.phase.kind !== "move-bug") fail("지금은 버그를 옮길 때가 아닙니다.");
  if (!s.board.tiles.some((t) => t.id === tile)) fail("없는 타일입니다.");
  if (tile === s.bugTile) fail("버그는 다른 타일로 옮겨야 합니다.");
  s.bugTile = tile;
  log(s, now, `🐛 ${nick(s, who)} 버그 이동`);
  const candidates = [
    ...new Set(
      tileCorners(tile)
        .map((v) => s.buildings[v]?.owner)
        .filter((o): o is PlayerId => !!o && o !== who && handTotal(s.hands[o]) > 0),
    ),
  ].sort();
  if (candidates.length === 0) s.phase = { kind: "main" };
  else if (candidates.length === 1) stealFrom(s, who, candidates[0], rng, now);
  else s.phase = { kind: "steal", candidates };
}

function endTurn(s: GameState, now: number) {
  s.trade = null;
  s.current = (s.current + 1) % s.players.length;
  s.phase = { kind: "roll" };
  s.turnDeadline = now + TURN_MS;
  log(s, now, `${nick(s, currentId(s))} 차례`);
}

// ---------- actions ----------

function requireCurrent(s: GameState, who: PlayerId) {
  if (currentId(s) !== who) fail("내 차례가 아닙니다.");
}
function requireMain(s: GameState, who: PlayerId) {
  requireCurrent(s, who);
  if (s.phase.kind !== "main") fail("지금은 할 수 없는 행동입니다.");
}

function apply(s: GameState, who: PlayerId, a: Action, { rng, now }: Ctx) {
  switch (a.type) {
    case "place-setup-service":
      requireCurrent(s, who);
      return placeSetupService(s, who, a.vertex, now);
    case "place-setup-road":
      requireCurrent(s, who);
      return placeSetupRoad(s, who, a.edge, now);
    case "roll": {
      requireCurrent(s, who);
      if (s.phase.kind !== "roll") fail("이미 주사위를 굴렸습니다.");
      const d1 = Math.floor(rng() * 6) + 1;
      const d2 = Math.floor(rng() * 6) + 1;
      s.lastRoll = [d1, d2];
      const sum = d1 + d2;
      log(s, now, `🎲 ${nick(s, who)} ${d1}+${d2}=${sum}`);
      if (sum === 7) {
        log(s, now, "🚨 장애 발생!");
        const pending: Record<PlayerId, number> = {};
        for (const p of s.players) {
          const n = handTotal(s.hands[p.id]);
          if (n >= 8) pending[p.id] = Math.floor(n / 2);
        }
        s.phase = Object.keys(pending).length ? { kind: "discard", pending } : { kind: "move-bug" };
      } else {
        produce(s, sum);
        s.phase = { kind: "main" };
      }
      return;
    }
    case "discard":
      return discard(s, who, a.resources, now);
    case "move-bug":
      requireCurrent(s, who);
      return moveBug(s, who, a.tile, rng, now);
    case "steal":
      requireCurrent(s, who);
      if (s.phase.kind !== "steal" || !s.phase.candidates.includes(a.target)) fail("가져올 수 없는 대상입니다.");
      return stealFrom(s, who, a.target, rng, now);
    case "build-road": {
      requireMain(s, who);
      if (!isEdge(a.edge) || s.roads[a.edge]) fail("지을 수 없는 자리입니다.");
      if (!roadConnects(s, who, a.edge)) fail("내 API 연결이나 건설물에 이어서 지어야 합니다.");
      if (countOwned(s, who, "road") >= LIMITS.road) fail("API 연결을 더 지을 수 없습니다.");
      if (!hasAll(s.hands[who], COSTS.road)) fail("자원이 모자랍니다.");
      pay(s.hands[who], COSTS.road);
      s.roads[a.edge] = who;
      log(s, now, `🔗 ${nick(s, who)} API 연결 건설`);
      return;
    }
    case "build-service": {
      requireMain(s, who);
      if (!distanceOk(s, a.vertex)) fail("다른 건설물과 이웃한 자리에는 지을 수 없습니다.");
      if (!touchesOwnRoad(s, who, a.vertex)) fail("내 API 연결이 닿은 자리에만 지을 수 있습니다.");
      if (countOwned(s, who, "service") >= LIMITS.service) fail("서비스를 더 지을 수 없습니다.");
      if (!hasAll(s.hands[who], COSTS.service)) fail("자원이 모자랍니다.");
      pay(s.hands[who], COSTS.service);
      s.buildings[a.vertex] = { owner: who, kind: "service" };
      log(s, now, `📦 ${nick(s, who)} 서비스 건설`);
      return checkWin(s, who, now);
    }
    case "build-platform": {
      requireMain(s, who);
      const b = s.buildings[a.vertex];
      if (!b || b.owner !== who || b.kind !== "service") fail("내 서비스만 플랫폼으로 올릴 수 있습니다.");
      if (countOwned(s, who, "platform") >= LIMITS.platform) fail("플랫폼을 더 지을 수 없습니다.");
      if (!hasAll(s.hands[who], COSTS.platform)) fail("자원이 모자랍니다.");
      pay(s.hands[who], COSTS.platform);
      s.buildings[a.vertex] = { owner: who, kind: "platform" };
      log(s, now, `🏢 ${nick(s, who)} 플랫폼 업그레이드`);
      return checkWin(s, who, now);
    }
    case "outsource": {
      requireMain(s, who);
      if (!RESOURCES.includes(a.give) || !RESOURCES.includes(a.get) || a.give === a.get) fail("잘못된 교환입니다.");
      if (s.hands[who][a.give] < 4) fail("같은 자원 4장이 필요합니다.");
      s.hands[who][a.give] -= 4;
      s.hands[who][a.get] += 1;
      log(s, now, `${nick(s, who)} 외주로 교환`);
      return;
    }
    case "offer-trade": {
      requireMain(s, who);
      if (!isResourceCount(a.give) || !isResourceCount(a.want)) fail("잘못된 제안입니다.");
      if (handTotal(a.give) === 0 || handTotal(a.want) === 0) fail("주는 자원과 받는 자원을 모두 정해야 합니다.");
      if (!hasAll(s.hands[who], a.give)) fail("가지고 있지 않은 자원입니다.");
      // Store only the resource counts; the client's object may carry extra keys that would land in public state.
      s.trade = { give: onlyResources(a.give), want: onlyResources(a.want), responses: {} };
      log(s, now, `🤝 ${nick(s, who)} 교역 제안`);
      return;
    }
    case "respond-trade": {
      if (!s.trade || s.phase.kind !== "main") fail("진행 중인 교역 제안이 없습니다.");
      if (who === currentId(s) || !s.hands[who]) fail("응답할 수 없습니다.");
      if (a.accept && !hasAll(s.hands[who], s.trade.want)) fail("요청한 자원이 모자랍니다.");
      s.trade.responses[who] = a.accept ? "accept" : "reject";
      return;
    }
    case "confirm-trade": {
      requireMain(s, who);
      const t = s.trade;
      if (!t || t.responses[a.with] !== "accept") fail("수락한 사람과만 교역할 수 있습니다.");
      if (!hasAll(s.hands[who], t.give) || !hasAll(s.hands[a.with], t.want)) fail("자원이 모자랍니다.");
      pay(s.hands[who], t.give);
      gain(s.hands[a.with], t.give);
      pay(s.hands[a.with], t.want);
      gain(s.hands[who], t.want);
      s.trade = null;
      log(s, now, `🤝 ${nick(s, who)} ↔ ${nick(s, a.with)} 교역 성사`);
      return;
    }
    case "cancel-trade":
      requireMain(s, who);
      s.trade = null;
      return;
    case "end-turn":
      requireMain(s, who);
      return endTurn(s, now);
    default:
      fail("알 수 없는 행동입니다.");
  }
}

export function applyAction(state: GameState, playerId: PlayerId, action: Action, ctx: Ctx): ActionResult {
  if (state.phase.kind === "finished") return { ok: false, error: "게임이 끝났습니다." };
  const s = structuredClone(state);
  try {
    apply(s, playerId, action, ctx);
    return { ok: true, state: s };
  } catch (e) {
    if (e instanceof Rejected) return { ok: false, error: e.message };
    throw e;
  }
}

// ---------- time & connection ----------

function randomDiscard(s: GameState, who: PlayerId, ctx: Ctx) {
  if (s.phase.kind !== "discard") return;
  const need = s.phase.pending[who];
  if (need === undefined) return;
  discard(s, who, randomCards(s.hands[who], need, ctx.rng), ctx.now);
}

/** Resolve whatever the current player still owes, the way the spec prescribes, and pass the turn. */
function autoFinishTurn(s: GameState, ctx: Ctx) {
  const who = currentId(s);
  if (s.phase.kind === "setup") {
    if (s.phase.sub === "service") {
      placeSetupService(s, who, pick(ALL_VERTICES.filter((v) => distanceOk(s, v)), ctx.rng), ctx.now);
    }
    const last = (s.phase as { lastService: VertexId }).lastService;
    placeSetupRoad(s, who, pick(vertexEdges(last).filter((e) => !s.roads[e]), ctx.rng), ctx.now);
    return;
  }
  if (s.phase.kind === "discard") {
    for (const id of Object.keys(s.phase.pending)) randomDiscard(s, id, ctx);
  }
  if (s.phase.kind === "move-bug") {
    moveBug(s, who, pick(s.board.tiles.filter((t) => t.id !== s.bugTile), ctx.rng).id, ctx.rng, ctx.now);
  }
  if (s.phase.kind === "steal") {
    stealFrom(s, who, pick(s.phase.candidates, ctx.rng), ctx.rng, ctx.now);
  }
  endTurn(s, ctx.now);
}

export function advanceTime(state: GameState, disconnected: ReadonlySet<PlayerId>, ctx: Ctx): GameState {
  if (state.phase.kind === "finished") return state;
  const s = structuredClone(state);

  for (const p of s.players) {
    const now = disconnected.has(p.id);
    if (now !== p.disconnected) log(s, ctx.now, now ? `⚠️ ${p.nickname} 접속 끊김` : `✅ ${p.nickname} 복귀`);
    p.disconnected = now;
  }
  if (s.players.every((p) => p.disconnected)) return s;

  if (s.trade) {
    for (const p of s.players) {
      if (p.disconnected && p.id !== currentId(s) && !s.trade.responses[p.id]) s.trade.responses[p.id] = "reject";
    }
  }
  if (s.phase.kind === "discard") {
    for (const p of s.players) if (p.disconnected) randomDiscard(s, p.id, ctx);
  }

  for (let guard = 0; guard < s.players.length * 2 + 2; guard++) {
    if (s.phase.kind === "finished") break;
    const cur = s.players[s.current];
    if (!cur.disconnected && ctx.now <= s.turnDeadline) break;
    log(s, ctx.now, cur.disconnected ? `${cur.nickname} 턴 건너뜀 (끊김)` : `⏱ ${cur.nickname} 시간 초과`);
    autoFinishTurn(s, ctx);
  }
  return s;
}

// ---------- legal targets (for highlighting on the board) ----------

const probeCtx: Ctx = { rng: () => 0, now: 0 };
const accepts = (state: GameState, who: PlayerId, action: Action) => applyAction(state, who, action, probeCtx).ok;

/** Vertices where `who` may place right now. Uses the same rules the server applies. */
export function legalVertices(state: GameState, who: PlayerId, kind: "service" | "platform"): VertexId[] {
  const type =
    kind === "platform" ? "build-platform" : state.phase.kind === "setup" ? "place-setup-service" : "build-service";
  return ALL_VERTICES.filter((vertex) => accepts(state, who, { type, vertex }));
}

/** Edges where `who` may place an API connection right now. */
export function legalEdges(state: GameState, who: PlayerId): EdgeId[] {
  const type = state.phase.kind === "setup" ? "place-setup-road" : "build-road";
  return ALL_EDGES.filter((edge) => accepts(state, who, { type, edge }));
}
