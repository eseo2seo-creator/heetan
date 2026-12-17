import { describe, expect, it } from "vitest";
import { clockOffset } from "./clock";

describe("clockOffset", () => {
  it("기기 시계가 서버보다 10초 빠르면 -10초를 돌려준다", () => {
    // Device sent at 20_000 and got the reply at 20_200; the server read 10_100 in between.
    expect(clockOffset(20_000, 20_200, 10_100)).toBe(-10_000);
  });

  it("기기 시계가 서버보다 느리면 양수를 돌려준다", () => {
    expect(clockOffset(1_000, 1_100, 4_050)).toBe(3_000);
  });

  it("시계가 맞으면 0이다", () => {
    expect(clockOffset(5_000, 5_400, 5_200)).toBe(0);
  });
});
