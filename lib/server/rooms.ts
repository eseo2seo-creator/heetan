import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cryptoRng } from "@/lib/game/rng";
import { DISCONNECT_MS, type Ctx, type GameState, type PlayerId, type ResourceCount } from "@/lib/game/types";
import { joinState, splitState, type PublicState } from "@/lib/game/view";
import { classifyAuthError } from "@/lib/server/auth-error";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

let adminClient: SupabaseClient | null = null;

/** Server-only client with the secret key. Bypasses RLS; never import from client code. */
export function admin(): SupabaseClient {
  if (!adminClient) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY;
    if (!url || !key) throw new HttpError(500, "서버 설정이 비어 있습니다.");
    adminClient = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return adminClient;
}

export function newCtx(): Ctx {
  return { rng: cryptoRng, now: Date.now() };
}

export async function requireUser(req: Request): Promise<string> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new HttpError(401, "로그인 정보가 없습니다.");
  const { data, error } = await admin().auth.getUser(token);
  if (error || !data.user) {
    // Log the reason (never the token) so a deployment's logs say what went wrong.
    const reason = { status: error?.status, code: error?.code, message: error?.message };
    if (classifyAuthError(error) === "server-key") {
      console.error("[auth] Supabase rejected SUPABASE_SECRET_KEY; check the server environment variable", reason);
      throw new HttpError(500, "서버 설정에 문제가 있어 로그인을 확인하지 못했습니다. 방을 만든 사람에게 알려 주세요.");
    }
    console.warn("[auth] token rejected", reason);
    throw new HttpError(401, "로그인 정보가 올바르지 않습니다.");
  }
  return data.user.id;
}

/** Wrap a route handler: maps HttpError to a JSON error response. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<unknown>) {
  return async (...args: A) => {
    try {
      return Response.json((await fn(...args)) ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: "서버 오류가 발생했습니다." }, { status: 500 });
    }
  };
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new HttpError(400, "요청 형식이 올바르지 않습니다.");
}

export function parseNickname(raw: unknown): string {
  const nickname = typeof raw === "string" ? raw.trim() : "";
  if (nickname.length < 1 || nickname.length > 12) throw new HttpError(400, "닉네임은 1–12자로 입력해 주세요.");
  return nickname;
}

export function parseCode(raw: string): string {
  const code = raw.toLowerCase().replace(/^#/, "");
  if (!/^[0-9a-f]{6}$/.test(code)) throw new HttpError(404, "방을 찾을 수 없습니다.");
  return code;
}

export type RoomRow = {
  id: string;
  code: string;
  host_id: string;
  status: "lobby" | "playing" | "finished";
  version: number;
  state: PublicState | null;
};

export type PlayerRow = { user_id: string; nickname: string; joined_at: string; is_bot: boolean };

export async function getRoom(code: string): Promise<RoomRow> {
  const { data, error } = await admin()
    .from("rooms")
    .select("id, code, host_id, status, version, state")
    .eq("code", parseCode(code))
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "방을 찾을 수 없습니다.");
  return data as RoomRow;
}

export async function getPlayers(roomId: string): Promise<PlayerRow[]> {
  const { data, error } = await admin()
    .from("room_players")
    .select("user_id, nickname, joined_at, is_bot")
    .eq("room_id", roomId)
    .order("joined_at");
  if (error) throw error;
  return data as PlayerRow[];
}

export async function touchPresence(roomId: string, userIds: string[], at = new Date()) {
  const { error } = await admin()
    .from("room_presence")
    .upsert(userIds.map((user_id) => ({ room_id: roomId, user_id, last_seen: at.toISOString() })));
  if (error) throw error;
}

async function disconnectedPlayers(roomId: string, ids: PlayerId[], now: number): Promise<Set<PlayerId>> {
  const { data, error } = await admin()
    .from("room_presence")
    .select("user_id, last_seen")
    .eq("room_id", roomId);
  if (error) throw error;
  const seen = new Map((data ?? []).map((r) => [r.user_id as string, Date.parse(r.last_seen as string)]));
  return new Set(ids.filter((id) => now - (seen.get(id) ?? 0) > DISCONNECT_MS));
}

async function loadGame(room: RoomRow): Promise<GameState> {
  if (!room.state) throw new HttpError(409, "아직 시작하지 않은 방입니다.");
  const { data, error } = await admin().from("room_hands").select("user_id, resources").eq("room_id", room.id);
  if (error) throw error;
  const hands = Object.fromEntries((data ?? []).map((r) => [r.user_id as string, r.resources as ResourceCount]));
  return joinState(room.state, hands);
}

export async function commitGame(room: RoomRow, state: GameState) {
  const { publicState, hands } = splitState(state);
  const status = state.phase.kind === "finished" ? "finished" : "playing";
  const { error } = await admin().rpc("commit_game", {
    p_room: room.id,
    p_expected_version: room.version,
    p_status: status,
    p_state: publicState,
    p_hands: hands,
  });
  if (error) {
    if (error.message.includes("version_conflict")) throw new HttpError(409, "version_conflict");
    if (error.message.includes("players_changed")) throw new HttpError(409, "참여자가 바뀌었습니다. 다시 시작해 주세요.");
    throw error;
  }
}

/**
 * Load the room's game, let `fn` produce the next state, and commit it with a version check.
 * Retries on a concurrent write. `fn` returning the same object means "nothing to save".
 */
export async function mutateGame(
  code: string,
  fn: (state: GameState, ctx: Ctx, disconnected: Set<PlayerId>, room: RoomRow) => GameState,
) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const room = await getRoom(code);
    if (room.status === "lobby") throw new HttpError(409, "아직 시작하지 않은 방입니다.");
    const state = await loadGame(room);
    const ctx = newCtx();
    // Computer players have no browser and no heartbeat; they are never "disconnected".
    const disconnected = await disconnectedPlayers(
      room.id,
      state.players.filter((p) => !p.bot).map((p) => p.id),
      ctx.now,
    );
    const next = fn(state, ctx, disconnected, room);
    if (next === state) return;
    try {
      await commitGame(room, next);
      return;
    } catch (e) {
      if (e instanceof HttpError && e.message === "version_conflict") continue;
      throw e;
    }
  }
  throw new HttpError(409, "다른 행동과 겹쳤습니다. 다시 시도해 주세요.");
}

export async function requireMember(roomId: string, userId: string) {
  const players = await getPlayers(roomId);
  if (!players.some((p) => p.user_id === userId && !p.is_bot)) throw new HttpError(403, "이 방의 참여자가 아닙니다.");
  return players;
}

/** Bot names, in the order empty seats are filled. */
export const BOT_NAMES = ["🤖 인턴봇", "🤖 주니어봇", "🤖 시니어봇"] as const;

/**
 * The auth user behind bot slot `slot` (1–3), created on first use and reused across rooms.
 * Bots never sign in: the account exists so a bot can hold a seat and a hidden hand like a person.
 */
export async function botAccount(slot: number): Promise<string> {
  const { data, error } = await admin().from("bot_accounts").select("user_id").eq("slot", slot).maybeSingle();
  if (error) throw error;
  if (data) return data.user_id as string;

  const { data: created, error: createError } = await admin().auth.admin.createUser({
    email: `bot-${slot}-${crypto.randomUUID()}@bots.dugongdu.invalid`,
    email_confirm: true,
    app_metadata: { bot: true, slot },
  });
  if (createError || !created.user) throw createError ?? new Error("bot user not created");
  const { error: insertError } = await admin()
    .from("bot_accounts")
    .upsert({ slot, user_id: created.user.id }, { onConflict: "slot", ignoreDuplicates: true });
  if (insertError) throw insertError;
  // Another request may have filled the slot first; use whichever account won and drop ours.
  const { data: winner, error: readError } = await admin().from("bot_accounts").select("user_id").eq("slot", slot).single();
  if (readError) throw readError;
  if (winner.user_id !== created.user.id) await admin().auth.admin.deleteUser(created.user.id);
  return winner.user_id as string;
}
