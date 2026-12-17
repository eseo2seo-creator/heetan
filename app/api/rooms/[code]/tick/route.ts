import { advanceTime } from "@/lib/game/engine";
import { getRoom, handle, mutateGame, requireMember, requireUser, touchPresence } from "@/lib/server/rooms";

/** Heartbeat from each open client. Also applies turn timeouts and disconnect skips. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[code]/tick">) => {
  const { code } = await ctx.params;
  const userId = await requireUser(req);
  const room = await getRoom(code);
  await requireMember(room.id, userId);
  await touchPresence(room.id, [userId]);
  if (room.status !== "playing") return;

  await mutateGame(code, (state, ctx, disconnected) => {
    disconnected.delete(userId);
    const next = advanceTime(state, disconnected, ctx);
    return JSON.stringify(next) === JSON.stringify(state) ? state : next;
  });
});
