import { describe, expect, it } from "vitest";
import { generateBoard, tileNeighbors } from "./board";
import { seededRng } from "./rng";

describe("generateBoard", () => {
  it("보드는 타일 19개를 종류별 수량대로 만든다", () => {
    const board = generateBoard(seededRng(1));
    const counts: Record<string, number> = {};
    for (const t of board.tiles) counts[t.kind] = (counts[t.kind] ?? 0) + 1;
    expect(board.tiles).toHaveLength(19);
    expect(counts).toEqual({ devroom: 4, datacenter: 3, meetingroom: 4, cafe: 4, qalab: 3, legacy: 1 });
  });

  it("레거시 시스템을 뺀 18개 타일에 숫자 토큰이 하나씩 붙는다", () => {
    const board = generateBoard(seededRng(2));
    const legacy = board.tiles.filter((t) => t.kind === "legacy");
    expect(legacy.map((t) => t.number)).toEqual([null]);
    const numbers = board.tiles
      .filter((t) => t.kind !== "legacy")
      .map((t) => t.number)
      .sort((a, b) => a! - b!);
    expect(numbers).toEqual([2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12]);
  });

  it("6과 8은 서로 이웃한 타일에 놓이지 않는다", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const board = generateBoard(seededRng(seed));
      const byId = new Map(board.tiles.map((t) => [t.id, t]));
      for (const t of board.tiles) {
        if (t.number !== 6 && t.number !== 8) continue;
        for (const n of tileNeighbors(t.id)) {
          const num = byId.get(n)!.number;
          expect(num === 6 || num === 8, `seed ${seed}: ${t.id}(${t.number}) next to ${n}(${num})`).toBe(false);
        }
      }
    }
  });

  it("판마다 타일과 숫자 배치가 달라진다", () => {
    const layout = (seed: number) =>
      generateBoard(seededRng(seed))
        .tiles.map((t) => `${t.kind}${t.number}`)
        .join();
    expect(new Set([1, 2, 3, 4, 5].map(layout)).size).toBeGreaterThan(1);
  });
});
