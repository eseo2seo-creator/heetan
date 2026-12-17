import { edgeEndpoints, vertexTiles } from "./board";
import { applyAction, legalEdges, legalVertices, score } from "./engine";
import { pick } from "./rng";
import {
  COSTS,
  RESOURCES,
  TILE_RESOURCE,
  TURN_MS,
  emptyHand,
  type Action,
  type Ctx,
  type GameState,
  type PlayerId,
  type Resource,
  type ResourceCount,
  type TileId,
  type VertexId,
} from "./types";

/** A computer player waits this long into its turn, so people can follow what happened. */
export const BOT_THINK_MS = 1500;

const MAX_STEPS = 40;
const total = (h: ResourceCount) => RESOURCES.reduce((n, r) => n + h[r], 0);
const has = (h: ResourceCount, cost: ResourceCount) => RESOURCES.every((r) => h[r] >= cost[r]);
/** How often a number comes up on two dice, out of 36. */
const pips = (n: number | null) => (n === null ? 0 : 6 - Math.abs(7 - n));

function tileMap(s: GameState) {
  return new Map(s.board.tiles.map((t) => [t.id, t]));
}

/** Expected production of a corner, with a small bonus for resource variety. */
function vertexValue(s: GameState, v: VertexId): number {
  const tiles = tileMap(s);
  const seen = new Set<Resource>();
  let value = 0;
  for (const id of vertexTiles(v)) {
    const t = tiles.get(id)!;
    const res = TILE_RESOURCE[t.kind];
    if (!res || id === s.bugTile) continue;
    value += pips(t.number);
    seen.add(res);
  }
  return value + seen.size * 0.5;
}

function best<T>(items: readonly T[], value: (x: T) => number, rng: () => number): T | undefined {
  if (items.length === 0) return undefined;
  const top = Math.max(...items.map(value));
  return pick(
    items.filter((x) => value(x) === top),
    rng,
  );
}

function tryAct(s: GameState, who: PlayerId, action: Action, ctx: Ctx): GameState | null {
  const res = applyAction(s, who, action, ctx);
  return res.ok ? res.state : null;
}

/** What the bot is missing for the next thing it wants to build. */
function wanted(s: GameState, who: PlayerId): ResourceCount {
  const h = s.hands[who];
  const goal = legalVertices(withPlenty(s, who), who, "platform").length > 0 && h.test + h.coffee >= 3 ? COSTS.platform : COSTS.service;
  const need = emptyHand();
  for (const r of RESOURCES) need[r] = Math.max(0, goal[r] - h[r]);
  return need;
}

/** Same state, but `who` can afford anything. Used to ask "where could I build?". */
function withPlenty(s: GameState, who: PlayerId): GameState {
  return { ...s, hands: { ...s.hands, [who]: { code: 99, server: 99, spec: 99, coffee: 99, test: 99 } } };
}

function chooseBugTile(s: GameState, who: PlayerId): TileId[] {
  const leader = (id: PlayerId) => score(s, id);
  const value = (tile: TileId) => {
    const t = tileMap(s).get(tile)!;
    let v = 0;
    for (const [vertex, b] of Object.entries(s.buildings)) {
      if (!vertexTiles(vertex).includes(tile)) continue;
      if (b.owner === who) return -100; // never block myself
      v += (b.kind === "platform" ? 2 : 1) * (1 + leader(b.owner));
    }
    return v * 10 + pips(t.number);
  };
  const options = s.board.tiles.filter((t) => t.id !== s.bugTile).map((t) => t.id);
  const top = Math.max(...options.map(value));
  return options.filter((t) => value(t) === top);
}

/** One main-phase decision: build, outsource, or end the turn. Returns null when done. */
function mainStep(s: GameState, who: PlayerId, ctx: Ctx, roadsThisTurn: number): { next: GameState; road?: boolean } | null {
  const h = s.hands[who];
  if (has(h, COSTS.platform)) {
    const v = best(legalVertices(s, who, "platform"), (x) => vertexValue(s, x), ctx.rng);
    const next = v && tryAct(s, who, { type: "build-platform", vertex: v }, ctx);
    if (next) return { next };
  }
  if (has(h, COSTS.service)) {
    const v = best(legalVertices(s, who, "service"), (x) => vertexValue(s, x), ctx.rng);
    const next = v && tryAct(s, who, { type: "build-service", vertex: v }, ctx);
    if (next) return { next };
  }
  // Extend toward a new service spot only when there is nowhere to build one yet.
  if (has(h, COSTS.road) && roadsThisTurn < 2 && legalVertices(withPlenty(s, who), who, "service").length === 0) {
    const edgeValue = (e: string) => Math.max(...edgeEndpoints(e).map((v) => (s.buildings[v] ? 0 : vertexValue(s, v))));
    const e = best(legalEdges(s, who), edgeValue, ctx.rng);
    const next = e && tryAct(s, who, { type: "build-road", edge: e }, ctx);
    if (next) return { next, road: true };
  }
  const need = wanted(s, who);
  const missing = RESOURCES.filter((r) => need[r] > 0);
  const spare = RESOURCES.filter((r) => h[r] - (COSTS.service[r] + COSTS.platform[r]) >= 4 || (h[r] >= 4 && need[r] === 0));
  if (missing.length && spare.length) {
    const next = tryAct(s, who, { type: "outsource", give: spare[0], get: missing[0] }, ctx);
    if (next) return { next };
  }
  return null;
}

/** Play the current bot's turn as far as it can go right now. */
function playTurn(s: GameState, ctx: Ctx): GameState {
  const who = s.players[s.current].id;
  let roads = 0;
  for (let i = 0; i < MAX_STEPS; i++) {
    const phase = s.phase;
    let next: GameState | null = null;
    if (phase.kind === "finished" || s.players[s.current].id !== who) return s;
    if (phase.kind === "setup") {
      if (phase.sub === "service") {
        const v = best(legalVertices(s, who, "service"), (x) => vertexValue(s, x), ctx.rng);
        next = v ? tryAct(s, who, { type: "place-setup-service", vertex: v }, ctx) : null;
      } else {
        const edges = legalEdges(s, who);
        const edgeValue = (e: string) => Math.max(...edgeEndpoints(e).map((v) => (s.buildings[v] ? 0 : vertexValue(s, v))));
        const e = best(edges, edgeValue, ctx.rng);
        next = e ? tryAct(s, who, { type: "place-setup-road", edge: e }, ctx) : null;
      }
      if (!next) return s;
      s = next;
      // The road ends this setup turn; the next seat (even another bot) waits its own think time.
      if (phase.sub === "road") return s;
      continue;
    } else if (phase.kind === "roll") {
      next = tryAct(s, who, { type: "roll" }, ctx);
    } else if (phase.kind === "discard") {
      return s; // waiting for people to discard
    } else if (phase.kind === "move-bug") {
      const tile = pick(chooseBugTile(s, who), ctx.rng);
      next = tryAct(s, who, { type: "move-bug", tile }, ctx);
    } else if (phase.kind === "steal") {
      const target = best(phase.candidates, (id) => score(s, id) * 100 + total(s.hands[id]), ctx.rng)!;
      next = tryAct(s, who, { type: "steal", target }, ctx);
    } else if (phase.kind === "main") {
      if (s.trade) next = tryAct(s, who, { type: "cancel-trade" }, ctx);
      else {
        const step = mainStep(s, who, ctx, roads);
        if (step?.road) roads++;
        next = step ? step.next : tryAct(s, who, { type: "end-turn" }, ctx);
      }
    }
    if (!next) return s;
    s = next;
  }
  return s;
}

/** Discard the cards the bot needs least: from its largest piles first. */
function botDiscard(h: ResourceCount, need: number): ResourceCount {
  const left = { ...h };
  const out = emptyHand();
  for (let i = 0; i < need; i++) {
    const r = RESOURCES.reduce((a, b) => (left[b] > left[a] ? b : a));
    left[r]--;
    out[r]++;
  }
  return out;
}

/** Accept when the offer covers something the bot is missing and it gives up no more than it gets. */
function acceptsTrade(s: GameState, who: PlayerId): boolean {
  const t = s.trade!;
  if (!has(s.hands[who], t.want)) return false;
  const need = wanted(s, who);
  const helps = RESOURCES.some((r) => t.give[r] > 0 && need[r] > 0);
  const costsNeeded = RESOURCES.some((r) => t.want[r] > 0 && need[r] > 0);
  return helps && !costsNeeded && total(t.give) >= total(t.want);
}

/**
 * Let every computer player do what it can right now: discard on an incident, answer a trade offer,
 * and play its own turn once BOT_THINK_MS has passed since the turn began.
 * Returns the same object when nothing changed.
 */
export function runBots(state: GameState, ctx: Ctx): GameState {
  if (state.phase.kind === "finished" || !state.players.some((p) => p.bot)) return state;
  let s = state;

  if (s.phase.kind === "discard") {
    for (const p of s.players) {
      const need = s.phase.kind === "discard" ? s.phase.pending[p.id] : undefined;
      if (!p.bot || need === undefined) continue;
      s = tryAct(s, p.id, { type: "discard", resources: botDiscard(s.hands[p.id], need) }, ctx) ?? s;
    }
  }

  if (s.trade && s.phase.kind === "main") {
    const currentId = s.players[s.current].id;
    for (const p of s.players) {
      if (!p.bot || p.id === currentId || s.trade?.responses[p.id]) continue;
      s = tryAct(s, p.id, { type: "respond-trade", accept: acceptsTrade(s, p.id) }, ctx) ?? s;
    }
  }

  const current = s.players[s.current];
  const turnStart = s.turnDeadline - TURN_MS;
  if (current.bot && ctx.now - turnStart >= BOT_THINK_MS) s = playTurn(s, ctx);
  return s;
}
