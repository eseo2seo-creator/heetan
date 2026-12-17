/**
 * Server clock minus device clock, in ms, from one request round trip.
 * Assumes the server read its clock halfway between sending and receiving.
 */
export function clockOffset(sentAt: number, receivedAt: number, serverNow: number): number {
  return Math.round(serverNow - (sentAt + receivedAt) / 2);
}

/** Small drifts are noise from network jitter; only react to a meaningful change. */
export const OFFSET_TOLERANCE_MS = 500;
