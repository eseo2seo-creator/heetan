import { admin, handle, HttpError, parseNickname, readJson, requireUser, touchPresence } from "@/lib/server/rooms";

function newCode() {
  const buf = new Uint8Array(3);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const POST = handle(async (req: Request) => {
  const userId = await requireUser(req);
  const nickname = parseNickname((await readJson(req)).nickname);
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    const { data: room, error } = await admin()
      .from("rooms")
      .insert({ code, host_id: userId })
      .select("id, code")
      .single();
    if (error) {
      if (error.code === "23505") continue; // code collision
      throw error;
    }
    try {
      const { error: joinError } = await admin().from("room_players").insert({ room_id: room.id, user_id: userId, nickname });
      if (joinError) throw joinError;
      await touchPresence(room.id, [userId]);
    } catch (e) {
      // Don't leave a room nobody can enter. Players and presence cascade with it.
      const { error: cleanupError } = await admin().from("rooms").delete().eq("id", room.id);
      if (cleanupError) console.error(cleanupError);
      throw e;
    }
    return { code: room.code };
  }
  throw new HttpError(500, "방 코드를 만들지 못했습니다. 다시 시도해 주세요.");
});
