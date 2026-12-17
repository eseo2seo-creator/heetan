"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!client) {
    client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
  }
  return client;
}

let pending: Promise<string> | null = null;

/**
 * Returns the current player's id, signing in anonymously the first time.
 * The session is kept in this browser, so returning with the same browser keeps the same seat.
 */
export function ensureSession(): Promise<string> {
  if (!pending) {
    pending = (async () => {
      const { data } = await supabase().auth.getSession();
      if (data.session) return data.session.user.id;
      const { data: signed, error } = await supabase().auth.signInAnonymously();
      if (error || !signed.user) throw error ?? new Error("anonymous sign-in failed");
      return signed.user.id;
    })();
    pending.catch(() => (pending = null));
  }
  return pending;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T = { ok: true }>(path: string, body: unknown = {}): Promise<T> {
  await ensureSession();
  const { data } = await supabase().auth.getSession();
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${data.session?.access_token ?? ""}` },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json.error ?? "요청에 실패했습니다.");
  return json as T;
}

const NICK_KEY = "dugongdu:nickname";
export const savedNickname = () => (typeof window === "undefined" ? "" : (localStorage.getItem(NICK_KEY) ?? ""));
export const saveNickname = (n: string) => localStorage.setItem(NICK_KEY, n);
