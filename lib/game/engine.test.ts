import { describe, expect, it } from "vitest";
import { tileCorners, vertexEdges, vertexNeighbors, vertexTiles, edgeEndpoints, ALL_VERTICES } from "./board";
import { advanceTime, applyAction, createGame, score } from "./engine";
import { seededRng } from "./rng";
import {
  TILE_RESOURCE,
  emptyHand,
  hand,
  type Action,
  type EdgeId,
  type GameState,
  type PlayerId,
  type ResourceCount,
  type VertexId,
} from "./types";

const PLAYERS = [
  { id: "p1", nickname: "alice" },
  { id: "p2", nickname: "bob" },
  { id: "p3", nickname: "carol" },
  { id: "p4", nickname: "dave" },
];

function newGame(n = 3, seed = 1, now = 0) {
  return createGame(PLAYERS.slice(0, n), { rng: seededRng(seed), now });
}

/** Rng whose first two draws produce the given dice faces. */
function diceRng(d1: number, d2: number) {
  const seq = [(d1 - 1) / 6 + 0.01, (d2 - 1) / 6 + 0.01];
  let i = 0;
  const rest = seededRng(99);
  return () => (i < seq.length ? seq[i++] : rest());
}

function act(s: GameState, who: PlayerId, action: Action, rng = seededRng(7), now = 1000) {
  const res = applyAction(s, who, action, { rng, now });
  if (!res.ok) throw new Error(`${action.type} rejected: ${res.error}`);
  return res.state;
}

function reject(s: GameState, who: PlayerId, action: Action) {
  return applyAction(s, who, action, { rng: seededRng(7), now: 1000 });
}

/** Game after setup, cleared to an empty board in the main phase of seat 0. */
function midGame(n = 3): GameState {
  const s = newGame(n);
  s.buildings = {};
  s.roads = {};
  s.phase = { kind: "main" };
  s.current = 0;
  s.turnDeadline = 90_000;
  s.trade = null;
  for (const p of s.players) s.hands[p.id] = emptyHand();
  return s;
}

const total = (h: ResourceCount) => Object.values(h).reduce((a, b) => a + b, 0);

function edgeBetween(a: VertexId, b: VertexId): EdgeId {
  const e = vertexEdges(a).find((x) => edgeEndpoints(x).includes(b));
  if (!e) throw new Error("not adjacent");
  return e;
}

function freeSetupVertex(s: GameState): VertexId {
  return ALL_VERTICES.find((v) => !s.buildings[v] && vertexNeighbors(v).every((n) => !s.buildings[n]))!;
}

function playSetupStep(s: GameState): GameState {
  const who = s.players[s.current].id;
  const v = freeSetupVertex(s);
  s = act(s, who, { type: "place-setup-service", vertex: v });
  const e = vertexEdges(v).find((x) => !s.roads[x])!;
  return act(s, who, { type: "place-setup-road", edge: e });
}

const tileWithNumber = (s: GameState, n: number) => s.board.tiles.find((t) => t.number === n)!;

describe("게임 시작", () => {
  it("게임 시작 시 버그는 레거시 시스템 위에 있다", () => {
    const s = newGame();
    const legacy = s.board.tiles.find((t) => t.kind === "legacy")!;
    expect(s.bugTile).toBe(legacy.id);
  });

  it("턴 순서는 판마다 무작위로 정해진다", () => {
    const orders = new Set([1, 2, 3, 4, 5, 6].map((seed) => newGame(4, seed).players.map((p) => p.id).join()));
    expect(orders.size).toBeGreaterThan(1);
  });

  it("시작하면 첫 플레이어의 초기 배치 차례가 90초 제한으로 열린다", () => {
    const s = newGame(3, 1, 5000);
    expect(s.phase).toEqual({ kind: "setup", step: 0, sub: "service", lastService: null });
    expect(s.current).toBe(0);
    expect(s.turnDeadline).toBe(95_000);
  });
});

describe("초기 배치", () => {
  it("순서대로 한 번, 역순으로 한 번 진행되고 끝나면 첫 플레이어가 주사위를 굴린다", () => {
    let s = newGame(3);
    const seen: PlayerId[] = [];
    for (let i = 0; i < 6; i++) {
      seen.push(s.players[s.current].id);
      s = playSetupStep(s);
    }
    const [a, b, c] = s.players.map((p) => p.id);
    expect(seen).toEqual([a, b, c, c, b, a]);
    expect(s.phase).toEqual({ kind: "roll" });
    expect(s.players[s.current].id).toBe(a);
  });

  it("두 번째 서비스에 이웃한 타일의 자원만 받는다", () => {
    let s = newGame(3);
    for (let i = 0; i < 3; i++) s = playSetupStep(s);
    const c = s.players[s.current].id;
    expect(total(s.hands[c])).toBe(0);
    const v = freeSetupVertex(s);
    const expected = emptyHand();
    for (const t of vertexTiles(v)) {
      const res = TILE_RESOURCE[s.board.tiles.find((x) => x.id === t)!.kind];
      if (res) expected[res] += 1;
    }
    s = act(s, c, { type: "place-setup-service", vertex: v });
    expect(s.hands[c]).toEqual(expected);
  });

  it("초기 배치의 API 연결은 방금 놓은 서비스에 붙어야 한다", () => {
    let s = newGame(3);
    const a = s.players[0].id;
    const v = freeSetupVertex(s);
    s = act(s, a, { type: "place-setup-service", vertex: v });
    const far = vertexEdges(ALL_VERTICES.find((x) => x !== v && !vertexNeighbors(v).includes(x))!)[0];
    expect(reject(s, a, { type: "place-setup-road", edge: far }).ok).toBe(false);
  });

  it("초기 배치에서도 다른 서비스와 이웃한 꼭짓점에는 놓을 수 없다", () => {
    let s = newGame(3);
    s = playSetupStep(s);
    const placed = Object.keys(s.buildings)[0];
    const b = s.players[s.current].id;
    expect(reject(s, b, { type: "place-setup-service", vertex: vertexNeighbors(placed)[0] }).ok).toBe(false);
  });
});

describe("주사위와 생산", () => {
  it("합에 해당하는 타일에 이웃한 서비스는 1장, 플랫폼은 2장을 받는다", () => {
    const s = midGame();
    const [a, b] = s.players.map((p) => p.id);
    const tile = tileWithNumber(s, 2);
    const corners = tileCorners(tile.id);
    s.buildings[corners[0]] = { owner: a, kind: "service" };
    s.buildings[corners[3]] = { owner: b, kind: "platform" };
    s.phase = { kind: "roll" };
    const res = TILE_RESOURCE[tile.kind]!;
    const next = act(s, a, { type: "roll" }, diceRng(1, 1));
    expect(next.lastRoll).toEqual([1, 1]);
    expect(next.hands[a]).toEqual(hand({ [res]: 1 }));
    expect(next.hands[b]).toEqual(hand({ [res]: 2 }));
    expect(next.phase).toEqual({ kind: "main" });
  });

  it("버그가 놓인 타일은 생산하지 않는다", () => {
    const s = midGame();
    const [a] = s.players.map((p) => p.id);
    const tile = tileWithNumber(s, 12);
    s.buildings[tileCorners(tile.id)[0]] = { owner: a, kind: "service" };
    s.bugTile = tile.id;
    s.phase = { kind: "roll" };
    const next = act(s, a, { type: "roll" }, diceRng(6, 6));
    expect(total(next.hands[a])).toBe(0);
  });
});

describe("건설", () => {
  function withRoadTo(s: GameState, owner: PlayerId) {
    // service at x, road x-y, road y-z: z is a legal service spot for owner.
    const x = ALL_VERTICES[0];
    const y = vertexNeighbors(x)[0];
    const z = vertexNeighbors(y).find((v) => v !== x && !vertexNeighbors(x).includes(v))!;
    s.buildings[x] = { owner, kind: "service" };
    s.roads[edgeBetween(x, y)] = owner;
    s.roads[edgeBetween(y, z)] = owner;
    return { x, y, z };
  }

  it("비용이 모자라면 건설이 거부된다", () => {
    const s = midGame();
    const a = s.players[0].id;
    const { z } = withRoadTo(s, a);
    s.hands[a] = hand({ code: 1, server: 1, spec: 1 });
    expect(reject(s, a, { type: "build-service", vertex: z }).ok).toBe(false);
  });

  it("맞는 건설은 비용이 빠지고 점수에 반영된다", () => {
    let s = midGame();
    const a = s.players[0].id;
    const { x, z } = withRoadTo(s, a);
    s.hands[a] = hand({ code: 1, server: 1, spec: 1, coffee: 3, test: 3 });
    expect(score(s, a)).toBe(1);
    s = act(s, a, { type: "build-service", vertex: z });
    expect(s.hands[a]).toEqual(hand({ coffee: 2, test: 3 }));
    expect(score(s, a)).toBe(2);
    s = act(s, a, { type: "build-platform", vertex: x });
    expect(s.hands[a]).toEqual(emptyHand());
    expect(s.buildings[x]).toEqual({ owner: a, kind: "platform" });
    expect(score(s, a)).toBe(3);
  });

  it("서비스는 다른 건설물과 이웃한 꼭짓점에 지을 수 없다", () => {
    const s = midGame();
    const a = s.players[0].id;
    const { y } = withRoadTo(s, a);
    s.hands[a] = hand({ code: 1, server: 1, spec: 1, coffee: 1 });
    expect(reject(s, a, { type: "build-service", vertex: y }).ok).toBe(false);
  });

  it("서비스는 자기 API 연결이 닿은 꼭짓점에만 지을 수 있다", () => {
    const s = midGame();
    const a = s.players[0].id;
    withRoadTo(s, a);
    s.hands[a] = hand({ code: 1, server: 1, spec: 1, coffee: 1 });
    const lonely = ALL_VERTICES.find(
      (v) => !s.buildings[v] && vertexNeighbors(v).every((n) => !s.buildings[n]) && vertexEdges(v).every((e) => !s.roads[e]),
    )!;
    expect(reject(s, a, { type: "build-service", vertex: lonely }).ok).toBe(false);
  });

  it("API 연결은 자기 연결이나 건설물에 이어서만 지을 수 있다", () => {
    let s = midGame();
    const [a, b] = s.players.map((p) => p.id);
    const { z } = withRoadTo(s, a);
    s.hands[a] = hand({ code: 2, server: 2 });
    const extend = vertexEdges(z).find((e) => !s.roads[e])!;
    const unrelated = vertexEdges(
      ALL_VERTICES.find((v) => vertexEdges(v).every((e) => !s.roads[e]) && !s.buildings[v] && vertexNeighbors(v).every((n) => vertexEdges(n).every((e) => !s.roads[e])))!,
    )[0];
    expect(reject(s, a, { type: "build-road", edge: unrelated }).ok).toBe(false);
    s = act(s, a, { type: "build-road", edge: extend });
    expect(s.roads[extend]).toBe(a);
    expect(s.hands[a]).toEqual(hand({ code: 1, server: 1 }));
    void b;
  });

  it("한 사람당 최대 수량을 넘는 건설은 거부된다", () => {
    const s = midGame();
    const a = s.players[0].id;
    const { z } = withRoadTo(s, a);
    // 5 services already on the board for a (spread out, not near z).
    const spots = ALL_VERTICES.filter((v) => v !== z && !vertexNeighbors(z).includes(v));
    let placed = 1;
    for (const v of spots) {
      if (placed >= 5) break;
      if (s.buildings[v] || vertexNeighbors(v).some((n) => s.buildings[n])) continue;
      s.buildings[v] = { owner: a, kind: "service" };
      placed++;
    }
    s.hands[a] = hand({ code: 1, server: 1, spec: 1, coffee: 1 });
    const res = reject(s, a, { type: "build-service", vertex: z });
    expect(res.ok).toBe(false);
  });

  it("자기 턴이 아닌 플레이어의 행동은 거부된다", () => {
    const s = midGame();
    const b = s.players[1].id;
    s.hands[b] = hand({ code: 4 });
    expect(reject(s, b, { type: "outsource", give: "code", get: "test" }).ok).toBe(false);
    expect(reject(s, b, { type: "end-turn" }).ok).toBe(false);
  });
});

describe("장애 발생", () => {
  it("합이 7이면 아무도 생산하지 않고 8장 이상 가진 사람만 절반(내림)을 버려야 한다", () => {
    const s = midGame();
    const [a, b, c] = s.players.map((p) => p.id);
    s.hands[a] = hand({ code: 9 });
    s.hands[b] = hand({ server: 7 });
    s.hands[c] = hand({ spec: 8 });
    s.phase = { kind: "roll" };
    const next = act(s, a, { type: "roll" }, diceRng(3, 4));
    expect(next.phase).toEqual({ kind: "discard", pending: { [a]: 4, [c]: 4 } });
  });

  it("버릴 장수가 맞지 않거나 없는 자원을 버리면 거부된다", () => {
    const s = midGame();
    const a = s.players[0].id;
    s.hands[a] = hand({ code: 9 });
    s.phase = { kind: "discard", pending: { [a]: 4 } };
    expect(reject(s, a, { type: "discard", resources: hand({ code: 3 }) }).ok).toBe(false);
    expect(reject(s, a, { type: "discard", resources: hand({ test: 4 }) }).ok).toBe(false);
    const next = act(s, a, { type: "discard", resources: hand({ code: 4 }) });
    expect(next.hands[a]).toEqual(hand({ code: 5 }));
    expect(next.phase).toEqual({ kind: "move-bug" });
  });

  it("버그는 다른 타일로 옮겨야 하고, 고른 대상에게서 자원 1장이 넘어온다", () => {
    let s = midGame();
    const [a, b, c] = s.players.map((p) => p.id);
    const target = s.board.tiles.find((t) => t.id !== s.bugTile)!;
    const corners = tileCorners(target.id);
    s.buildings[corners[0]] = { owner: b, kind: "service" };
    s.buildings[corners[3]] = { owner: c, kind: "service" };
    s.hands[b] = hand({ coffee: 2 });
    s.hands[c] = hand({ test: 1 });
    s.phase = { kind: "move-bug" };
    expect(reject(s, a, { type: "move-bug", tile: s.bugTile }).ok).toBe(false);
    s = act(s, a, { type: "move-bug", tile: target.id });
    expect(s.bugTile).toBe(target.id);
    expect(s.phase).toEqual({ kind: "steal", candidates: [b, c].sort() });
    s = act(s, a, { type: "steal", target: b });
    expect(s.hands[a]).toEqual(hand({ coffee: 1 }));
    expect(s.hands[b]).toEqual(hand({ coffee: 1 }));
    expect(s.phase).toEqual({ kind: "main" });
  });
});

describe("교역", () => {
  it("외주는 같은 자원 4장을 원하는 자원 1장으로 바꾼다", () => {
    let s = midGame();
    const a = s.players[0].id;
    s.hands[a] = hand({ code: 5 });
    expect(reject(s, a, { type: "outsource", give: "server", get: "test" }).ok).toBe(false);
    s = act(s, a, { type: "outsource", give: "code", get: "test" });
    expect(s.hands[a]).toEqual(hand({ code: 1, test: 1 }));
  });

  it("플레이어 간 교역은 확정된 두 사람의 손패만 바꾼다", () => {
    let s = midGame();
    const [a, b, c] = s.players.map((p) => p.id);
    s.hands[a] = hand({ code: 2 });
    s.hands[b] = hand({ test: 1 });
    s.hands[c] = hand({ test: 3 });
    s = act(s, a, { type: "offer-trade", give: hand({ code: 2 }), want: hand({ test: 1 }) });
    s = act(s, b, { type: "respond-trade", accept: true });
    s = act(s, c, { type: "respond-trade", accept: true });
    s = act(s, a, { type: "confirm-trade", with: b });
    expect(s.hands[a]).toEqual(hand({ test: 1 }));
    expect(s.hands[b]).toEqual(hand({ code: 2 }));
    expect(s.hands[c]).toEqual(hand({ test: 3 }));
    expect(s.trade).toBeNull();
  });

  it("교역 제안에는 자원 수량만 저장된다", () => {
    let s = midGame();
    const [a] = s.players.map((p) => p.id);
    s.hands[a] = hand({ code: 1 });
    const extra = { secret: "x".repeat(1000) };
    s = act(s, a, {
      type: "offer-trade",
      give: { ...hand({ code: 1 }), ...extra } as ResourceCount,
      want: { ...hand({ test: 1 }), ...extra } as ResourceCount,
    });
    expect(s.trade?.give).toEqual(hand({ code: 1 }));
    expect(s.trade?.want).toEqual(hand({ test: 1 }));
  });

  it("수락하지 않은 사람과는 교역을 확정할 수 없다", () => {
    let s = midGame();
    const [a, b] = s.players.map((p) => p.id);
    s.hands[a] = hand({ code: 1 });
    s.hands[b] = hand({ test: 1 });
    s = act(s, a, { type: "offer-trade", give: hand({ code: 1 }), want: hand({ test: 1 }) });
    s = act(s, b, { type: "respond-trade", accept: false });
    expect(reject(s, a, { type: "confirm-trade", with: b }).ok).toBe(false);
  });
});

describe("시간 제한", () => {
  it("90초가 지나면 턴이 다음 사람에게 넘어가고 새 90초가 시작된다", () => {
    const s = midGame();
    const next = advanceTime(s, new Set(), { rng: seededRng(3), now: 90_001 });
    expect(next.current).toBe(1);
    expect(next.phase).toEqual({ kind: "roll" });
    expect(next.turnDeadline).toBe(180_001);
  });

  it("시간 안에는 아무 일도 일어나지 않는다", () => {
    const s = midGame();
    const next = advanceTime(s, new Set(), { rng: seededRng(3), now: 89_999 });
    expect(next.current).toBe(0);
    expect(next.phase).toEqual({ kind: "main" });
  });

  it("시간이 지나면 버릴 카드는 무작위로 버려지고 버그도 무작위로 옮겨진다", () => {
    const s = midGame();
    const [a, b] = s.players.map((p) => p.id);
    const startBug = s.bugTile;
    s.hands[b] = hand({ code: 5, test: 5 });
    s.phase = { kind: "discard", pending: { [b]: 5 } };
    const next = advanceTime(s, new Set(), { rng: seededRng(3), now: 90_001 });
    expect(total(next.hands[b])).toBe(5);
    expect(next.bugTile).not.toBe(startBug);
    expect(next.players[next.current].id).not.toBe(a);
  });

  it("초기 배치 차례가 시간을 넘기면 서비스와 이어진 API 연결이 무작위로 놓인다", () => {
    const s = newGame(3);
    const a = s.players[0].id;
    const next = advanceTime(s, new Set(), { rng: seededRng(3), now: s.turnDeadline + 1 });
    const mine = Object.entries(next.buildings).filter(([, bld]) => bld.owner === a);
    expect(mine).toHaveLength(1);
    const roads = Object.entries(next.roads).filter(([, o]) => o === a);
    expect(roads).toHaveLength(1);
    expect(edgeEndpoints(roads[0][0] as EdgeId)).toContain(mine[0][0]);
    expect(next.current).toBe(1);
  });
});

describe("접속 끊김", () => {
  it("끊긴 플레이어의 턴은 바로 건너뛰고 끊김으로 표시된다", () => {
    const s = midGame();
    const [a, b, c] = s.players.map((p) => p.id);
    s.phase = { kind: "roll" };
    const next = advanceTime(s, new Set([a, b]), { rng: seededRng(3), now: 1000 });
    expect(next.players[next.current].id).toBe(c);
    expect(next.players.find((p) => p.id === a)!.disconnected).toBe(true);
    expect(next.players.find((p) => p.id === b)!.disconnected).toBe(true);
  });

  it("끊긴 플레이어가 받은 교역 제안은 거절로 처리된다", () => {
    let s = midGame();
    const [a, b] = s.players.map((p) => p.id);
    s.hands[a] = hand({ code: 1 });
    s = act(s, a, { type: "offer-trade", give: hand({ code: 1 }), want: hand({ test: 1 }) });
    const next = advanceTime(s, new Set([b]), { rng: seededRng(3), now: 1000 });
    expect(next.trade!.responses[b]).toBe("reject");
  });

  it("다시 연결되면 끊김 표시가 사라지고 손패와 건설물은 그대로다", () => {
    const s = midGame();
    const b = s.players[1].id;
    s.hands[b] = hand({ coffee: 3 });
    s.buildings[ALL_VERTICES[0]] = { owner: b, kind: "service" };
    const away = advanceTime(s, new Set([b]), { rng: seededRng(3), now: 1000 });
    const back = advanceTime(away, new Set(), { rng: seededRng(3), now: 2000 });
    expect(back.players.find((p) => p.id === b)!.disconnected).toBe(false);
    expect(back.hands[b]).toEqual(hand({ coffee: 3 }));
    expect(back.buildings[ALL_VERTICES[0]]).toEqual({ owner: b, kind: "service" });
  });

  it("모두 끊기면 턴을 넘기지 않는다", () => {
    const s = midGame();
    s.phase = { kind: "roll" };
    const next = advanceTime(s, new Set(s.players.map((p) => p.id)), { rng: seededRng(3), now: 1000 });
    expect(next.current).toBe(0);
  });
});

describe("v1.0 릴리즈", () => {
  it("10점이 되는 순간 게임이 끝나고 더는 행동할 수 없다", () => {
    let s = midGame();
    const a = s.players[0].id;
    const x = ALL_VERTICES[0];
    const y = vertexNeighbors(x)[0];
    const z = vertexNeighbors(y).find((v) => v !== x && !vertexNeighbors(x).includes(v))!;
    s.buildings[x] = { owner: a, kind: "service" };
    s.roads[edgeBetween(x, y)] = a;
    s.roads[edgeBetween(y, z)] = a;
    // 4 platforms elsewhere: 1 + 8 = 9 points.
    let platforms = 0;
    for (const v of ALL_VERTICES) {
      if (platforms === 4) break;
      if (v === z || s.buildings[v] || vertexNeighbors(v).some((n) => s.buildings[n] || n === z)) continue;
      s.buildings[v] = { owner: a, kind: "platform" };
      platforms++;
    }
    expect(score(s, a)).toBe(9);
    s.hands[a] = hand({ code: 1, server: 1, spec: 1, coffee: 1, test: 4 });
    s = act(s, a, { type: "build-service", vertex: z });
    expect(score(s, a)).toBe(10);
    expect(s.phase).toEqual({ kind: "finished", winner: a });
    expect(reject(s, a, { type: "outsource", give: "test", get: "code" }).ok).toBe(false);
    expect(advanceTime(s, new Set(), { rng: seededRng(3), now: 10_000_000 }).phase.kind).toBe("finished");
  });
});

describe("지을 수 있는 자리", () => {
  it("강조되는 자리는 서버가 받아들이는 자리와 정확히 같다", async () => {
    const { legalEdges, legalVertices } = await import("./engine");
    let s = newGame(3, 4);
    for (let i = 0; i < 6; i++) {
      const who = s.players[s.current].id;
      const accepted = ALL_VERTICES.filter((v) => applyAction(s, who, { type: "place-setup-service", vertex: v }, { rng: seededRng(1), now: 1 }).ok);
      expect(legalVertices(s, who, "service").sort()).toEqual(accepted.sort());
      s = playSetupStep(s);
    }
    const a = s.players[s.current].id;
    s.phase = { kind: "main" };
    s.hands[a] = hand({ code: 9, server: 9, spec: 9, coffee: 9, test: 9 });
    const roadsOk = Object.keys(Object.fromEntries(
      ALL_VERTICES.flatMap((v) => vertexEdges(v)).map((e) => [e, 1]),
    )).filter((e) => applyAction(s, a, { type: "build-road", edge: e as EdgeId }, { rng: seededRng(1), now: 1 }).ok);
    expect(legalEdges(s, a).sort()).toEqual(roadsOk.sort());
    const platformsOk = ALL_VERTICES.filter((v) => applyAction(s, a, { type: "build-platform", vertex: v }, { rng: seededRng(1), now: 1 }).ok);
    expect(legalVertices(s, a, "platform").sort()).toEqual(platformsOk.sort());
  });
});
