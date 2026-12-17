/** What a failed token check means, judged from the error Supabase Auth returned. */
export type AuthFailure = "server-key" | "token";

type AuthErrorLike = { status?: number; code?: string; message?: string } | null | undefined;

/**
 * A wrong or truncated SUPABASE_SECRET_KEY makes Auth reject every request with
 * `401 Invalid API key`, no matter which token is sent. A bad token instead comes back as
 * `403 bad_jwt` (or similar). Telling them apart keeps a server misconfiguration from
 * looking like the player's sign-in is broken.
 */
export function classifyAuthError(error: AuthErrorLike): AuthFailure {
  if (error?.status === 401 && /api key/i.test(error.message ?? "")) return "server-key";
  return "token";
}
