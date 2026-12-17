import { createGame } from "@/lib/game/engine";
import { commitGame, getRoom, handle, HttpError, newCtx, requireMember, requireUser, touchPresence } from "@/lib/server/rooms";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[code]/start">) => {
  const { code } = await ctx.params;
  const userId = await requireUser(req);
  const room = await getRoom(code);
  const players = await requireMember(room.id, userId);
  if (room.host_id !== userId) throw new HttpError(403, "방을 만든 사람만 시작할 수 있습니다.");
  if (room.status !== "lobby") throw new HttpError(409, "이미 시작한 방입니다.");
  if (players.length < 3) throw new HttpError(409, "3명 이상 모여야 시작할 수 있습니다. 빈자리는 컴퓨터로 채울 수 있습니다.");

  const state = createGame(
    players.map((p) => ({ id: p.user_id, nickname: p.nickname, bot: p.is_bot })),
    newCtx(),
  );
  // Everyone in the lobby counts as connected at the start.
  await touchPresence(
    room.id,
    players.filter((p) => !p.is_bot).map((p) => p.user_id),
  );
  await commitGame(room, state);
});
