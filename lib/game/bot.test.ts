import { describe, expect, it } from "vitest";
import { BOT_THINK_MS, runBots } from "./bot";
import { advanceTime, applyAction, createGame, score } from "./engine";
import { seededRng } from "./rng";
import { TURN_MS, WIN_POINTS, emptyHand, hand, type GameState } from "./types";

const PEOPLE = [
  { id: "h1", nickname: "사람" },
  { id: "b1", nickname: "인턴봇", bot: true },
  { id: "b2", nickname: "주니어봇", bot: true },
];

/** Let time pass in think-sized steps, letting bots act, until `until` holds or we give up. */
function run(s: GameState, rng: () => number, until: (s: GameState) => boolean, maxSteps = 5000) {
  let now = s.turnDeadline - TURN_MS;
  for (let i = 0; i < maxSteps && !until(s); i++) {
    now += BOT_THINK_MS;
    s = runBots(advanceTime(s, new Set(), { rng, now }), { rng, now });
  }
  return s;
}

describe("컴퓨터 플레이어", () => {
  it("생각할 시간이 지나기 전에는 자기 턴을 진행하지 않는다", () => {
    const rng = seededRng(1);
    const s = createGame(PEOPLE, { rng, now: 0 });
    const botFirst = { ...s, current: s.players.findIndex((p) => p.bot) };
    const early = runBots(botFirst, { rng, now: BOT_THINK_MS - 1 });
    expect(early).toBe(botFirst);
  });

  it("초기 배치에서 서비스와 이어진 API 연결을 놓고 차례를 넘긴다", () => {
    const rng = seededRng(2);
    let s = createGame(PEOPLE, { rng, now: 0 });
    s = { ...s, current: s.players.findIndex((p) => p.bot) };
    const bot = s.players[s.current].id;
    s = runBots(s, { rng, now: BOT_THINK_MS });
    expect(Object.values(s.buildings).filter((b) => b.owner === bot)).toHaveLength(1);
    expect(Object.values(s.roads).filter((o) => o === bot)).toHaveLength(1);
    expect(s.players[s.current].id).not.toBe(bot);
  });

  it("사람이 아무것도 하지 않아도 봇들끼리 게임을 끝까지 진행한다", () => {
    for (const seed of [3, 4, 5]) {
      const rng = seededRng(seed);
      const s = run(createGame(PEOPLE, { rng, now: 0 }), rng, (x) => x.phase.kind === "finished", 20000);
      expect(s.phase.kind).toBe("finished");
      if (s.phase.kind === "finished") expect(score(s, s.phase.winner)).toBeGreaterThanOrEqual(WIN_POINTS);
    }
  });

  it("장애 발생 때 봇은 정해진 장수만큼 바로 버린다", () => {
    const rng = seededRng(6);
    let s = createGame(PEOPLE, { rng, now: 0 });
    s = { ...s, current: 0, phase: { kind: "discard", pending: { b1: 4 } } };
    s.hands = { ...s.hands, b1: hand({ code: 5, test: 3 }) };
    s = runBots(s, { rng, now: 1 });
    expect(Object.values(s.hands.b1).reduce((a, b) => a + b, 0)).toBe(4);
    expect(s.phase.kind).toBe("move-bug");
  });

  it("사람의 교역 제안에 봇이 바로 응답한다", () => {
    const rng = seededRng(7);
    let s = createGame(PEOPLE, { rng, now: 0 });
    s = { ...s, current: s.players.findIndex((p) => p.id === "h1"), phase: { kind: "main" }, buildings: {}, roads: {} };
    s.hands = { h1: hand({ spec: 1 }), b1: hand({ code: 1 }), b2: emptyHand() };
    const offered = applyAction(s, "h1", { type: "offer-trade", give: hand({ spec: 1 }), want: hand({ code: 1 }) }, { rng, now: 1 });
    if (!offered.ok) throw new Error(offered.error);
    const answered = runBots(offered.state, { rng, now: 2 });
    expect(answered.trade?.responses.b1).toBeDefined();
    expect(answered.trade?.responses.b2).toBe("reject"); // cannot pay
  });
});
