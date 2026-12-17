import { describe, expect, it } from "vitest";
import { classifyAuthError } from "./auth-error";

// Shapes recorded from Supabase Auth getUser() against the real project.
describe("classifyAuthError", () => {
  it("서버 키가 틀리면 server-key로 본다", () => {
    expect(classifyAuthError({ status: 401, message: "Invalid API key" })).toBe("server-key");
  });

  it("토큰이 틀리면 token으로 본다", () => {
    expect(classifyAuthError({ status: 403, code: "bad_jwt", message: "invalid JWT: unable to parse or verify signature" })).toBe(
      "token",
    );
  });

  it("오류 내용이 없어도 token으로 본다", () => {
    expect(classifyAuthError(null)).toBe("token");
  });
});
