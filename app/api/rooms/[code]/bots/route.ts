import {
  admin,
  BOT_NAMES,
  botAccount,
  getRoom,
  handle,
  HttpError,
  readJson,
  requireMember,
  requireUser,
} from "@/lib/server/rooms";

/**
 * Host-only, lobby-only: `{}` adds a computer player to an empty seat, `{ remove: userId }` takes one out.
 * Capacity and status are enforced again by the room_players join trigger under concurrent requests.
 */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[code]/bots">) => {
  const { code } = await ctx.params;
  const userId = await requireUser(req);
  const body = await readJson(req);
  const room = await getRoom(code);
  const players = await requireMember(room.id, userId);
  if (room.host_id !== userId) throw new HttpError(403, "방을 만든 사람만 컴퓨터를 넣거나 뺄 수 있습니다.");
  if (room.status !== "lobby") throw new HttpError(409, "이미 시작한 방입니다.");

  if (typeof body.remove === "string") {
    if (!players.some((p) => p.user_id === body.remove && p.is_bot)) throw new HttpError(404, "그런 컴퓨터 플레이어가 없습니다.");
    const { error } = await admin().from("room_players").delete().eq("room_id", room.id).eq("user_id", body.remove);
    if (error) throw error;
    return;
  }

  if (players.length >= 4) throw new HttpError(409, "방이 가득 찼습니다. (최대 4명)");
  const taken = new Set(players.map((p) => p.nickname));
  for (let slot = 1; slot <= BOT_NAMES.length; slot++) {
    const nickname = BOT_NAMES[slot - 1];
    if (taken.has(nickname)) continue;
    const botId = await botAccount(slot);
    if (players.some((p) => p.user_id === botId)) continue;
    const { error } = await admin().from("room_players").insert({ room_id: room.id, user_id: botId, nickname, is_bot: true });
    if (error) {
      if (error.code === "23505") continue; // a concurrent add took this bot or name
      if (error.message.includes("room_full")) throw new HttpError(409, "방이 가득 찼습니다. (최대 4명)");
      if (error.message.includes("room_started")) throw new HttpError(409, "이미 시작한 방입니다.");
      throw error;
    }
    return;
  }
  throw new HttpError(409, "더 넣을 수 있는 컴퓨터 플레이어가 없습니다.");
});
