import { RESOURCES, type GameState, type PlayerId, type ResourceCount } from "./types";

/** What every player in the room may see. Hand contents are stored separately and read only by their owner. */
export type PublicState = Omit<GameState, "hands"> & { handCounts: Record<PlayerId, number> };

export function splitState(state: GameState): { publicState: PublicState; hands: Record<PlayerId, ResourceCount> } {
  const { hands, ...rest } = state;
  const handCounts = Object.fromEntries(
    Object.entries(hands).map(([id, h]) => [id, RESOURCES.reduce((n, r) => n + h[r], 0)]),
  );
  return { publicState: { ...rest, handCounts }, hands };
}

export function joinState(publicState: PublicState, hands: Record<PlayerId, ResourceCount>): GameState {
  const { handCounts, ...rest } = publicState;
  void handCounts;
  return { ...rest, hands };
}
