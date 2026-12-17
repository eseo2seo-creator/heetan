import { runBots } from "@/lib/game/bot";
import { advanceTime, applyAction } from "@/lib/game/engine";
import type { Action } from "@/lib/game/types";
import { getRoom, handle, HttpError, mutateGame, readJson, requireMember, requireUser, touchPresence } from "@/lib/server/rooms";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[code]/action">) => {
  const { code } = await ctx.params;
  const userId = await requireUser(req);
  const body = await readJson(req);
  if (typeof body.type !== "string") throw new HttpError(400, "행동 형식이 올바르지 않습니다.");
  const room = await getRoom(code);
  await requireMember(room.id, userId);
  await touchPresence(room.id, [userId]);

  await mutateGame(code, (state, ctx, disconnected) => {
    disconnected.delete(userId);
    const res = applyAction(advanceTime(state, disconnected, ctx), userId, body as Action, ctx);
    if (!res.ok) throw new HttpError(400, res.error);
    // Computer players answer right away (e.g. a trade offer); their own turns still wait the think time.
    return runBots(res.state, ctx);
  });
});
