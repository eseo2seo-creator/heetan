import {
  admin,
  getPlayers,
  getRoom,
  handle,
  HttpError,
  parseNickname,
  readJson,
  requireUser,
  touchPresence,
} from "@/lib/server/rooms";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[code]/join">) => {
  const { code } = await ctx.params;
  const userId = await requireUser(req);
  const room = await getRoom(code);
  const players = await getPlayers(room.id);

  // Returning to a seat you already hold (same browser) always works.
  if (players.some((p) => p.user_id === userId)) {
    await touchPresence(room.id, [userId]);
    return { code: room.code };
  }

  const nickname = parseNickname((await readJson(req)).nickname);
  if (room.status !== "lobby") throw new HttpError(409, "이미 시작한 방이라 들어갈 수 없습니다.");
  if (players.length >= 4) throw new HttpError(409, "방이 가득 찼습니다. (최대 4명)");
  if (players.some((p) => p.nickname === nickname)) throw new HttpError(409, "이 방에서 이미 쓰는 닉네임입니다.");

  const { error } = await admin().from("room_players").insert({ room_id: room.id, user_id: userId, nickname });
  if (error) {
    if (error.code === "23505") throw new HttpError(409, "이 방에서 이미 쓰는 닉네임입니다.");
    // A concurrent join or start won the room lock first (see guard_room_join).
    if (error.message.includes("room_full")) throw new HttpError(409, "방이 가득 찼습니다. (최대 4명)");
    if (error.message.includes("room_started")) throw new HttpError(409, "이미 시작한 방이라 들어갈 수 없습니다.");
    throw error;
  }
  await touchPresence(room.id, [userId]);
  return { code: room.code };
});
