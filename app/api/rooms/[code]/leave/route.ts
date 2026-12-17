import { admin, getRoom, handle, HttpError, requireMember, requireUser } from "@/lib/server/rooms";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/rooms/[code]/leave">) => {
  const { code } = await ctx.params;
  const userId = await requireUser(req);
  const room = await getRoom(code);
  if (room.status !== "lobby") throw new HttpError(409, "게임이 시작된 뒤에는 나갈 수 없습니다.");
  const players = await requireMember(room.id, userId);
  const rest = players.filter((p) => p.user_id !== userId);

  if (rest.length === 0) {
    const { error } = await admin().from("rooms").delete().eq("id", room.id);
    if (error) throw error;
    return;
  }
  const { error } = await admin().from("room_players").delete().eq("room_id", room.id).eq("user_id", userId);
  if (error) throw error;
  if (room.host_id === userId) {
    // Start rights pass to whoever joined earliest among those left.
    const { error: hostError } = await admin().from("rooms").update({ host_id: rest[0].user_id }).eq("id", room.id);
    if (hostError) throw hostError;
  }
});
