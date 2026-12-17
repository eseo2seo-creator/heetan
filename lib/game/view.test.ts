import { describe, expect, it } from "vitest";
import { createGame } from "./engine";
import { seededRng } from "./rng";
import { hand } from "./types";
import { joinState, splitState } from "./view";

describe("splitState", () => {
  const game = () => {
    const s = createGame(
      [
        { id: "p1", nickname: "alice" },
        { id: "p2", nickname: "bob" },
        { id: "p3", nickname: "carol" },
      ],
      { rng: seededRng(1), now: 0 },
    );
    s.hands.p1 = hand({ code: 2, test: 1 });
    s.hands.p2 = hand({ coffee: 4 });
    return s;
  };

  it("공개 상태에는 손패 내용 없이 각자의 장수만 담긴다", () => {
    const { publicState } = splitState(game());
    expect(publicState).not.toHaveProperty("hands");
    expect(publicState.handCounts).toEqual({ p1: 3, p2: 4, p3: 0 });
    expect(JSON.stringify(publicState)).not.toMatch(/"coffee":4/);
  });

  it("공개 상태와 손패를 다시 합치면 원래 상태가 된다", () => {
    const s = game();
    const { publicState, hands } = splitState(s);
    expect(joinState(publicState, hands)).toEqual(s);
  });
});
