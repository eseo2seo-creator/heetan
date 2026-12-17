import type { Resource, TileKind } from "@/lib/game/types";

export const RESOURCE_LABEL: Record<Resource, { name: string; emoji: string }> = {
  code: { name: "코드", emoji: "💻" },
  server: { name: "서버", emoji: "🖥️" },
  spec: { name: "스펙", emoji: "📋" },
  coffee: { name: "커피", emoji: "☕" },
  test: { name: "테스트", emoji: "🧪" },
};

export const TILE_LABEL: Record<TileKind, { name: string; emoji: string }> = {
  devroom: { name: "개발실", emoji: "💻" },
  datacenter: { name: "데이터센터", emoji: "🖥️" },
  meetingroom: { name: "회의실", emoji: "📋" },
  cafe: { name: "카페", emoji: "☕" },
  qalab: { name: "QA랩", emoji: "🧪" },
  legacy: { name: "레거시 시스템", emoji: "🏚️" },
};

export const playerColor = (seat: number) => `var(--player-${(seat % 4) + 1})`;
