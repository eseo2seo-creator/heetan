import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import Home from "@/app/page";

test("홈 화면은 닉네임 입력, 새 방 만들기, 방 코드 입장을 보여준다", () => {
  render(<Home />);

  expect(screen.getByRole("heading", { level: 1, name: "DUGONGDU" })).toBeInTheDocument();
  expect(screen.getByLabelText("닉네임")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "새 방 만들기" })).toBeInTheDocument();
  expect(screen.getByLabelText("방 코드")).toBeInTheDocument();
});
