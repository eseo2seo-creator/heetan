// Post-release check: number of games that ended with a v1.0 release (a winner reached 10 points).
// Pass criterion: at least 1 such game within 14 days after release.
//
// Reads public.rooms with the server secret key (RLS would hide rooms the caller is not in).
// Usage: bun --env-file=.env.local docs/specs/dugongdu-first-playthrough/check-finished-games.ts <release-date>
//   <release-date>: ISO date of the production release, e.g. 2026-12-20. Only games finished
//   from that moment through 14 days later are counted, so test games played before release are excluded.
// Prints the count and PASS or FAIL. Exits 1 on FAIL.
import { createClient } from "@supabase/supabase-js";

const PERIOD_DAYS = 14;
const TARGET = 1;

const release = process.argv[2];
if (!release || Number.isNaN(Date.parse(release))) {
  console.error("Usage: check-finished-games.ts <release-date (ISO, e.g. 2026-12-20)>");
  process.exit(2);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set (e.g. --env-file=.env.local).");
  process.exit(2);
}

const from = new Date(release);
const until = new Date(from.getTime() + PERIOD_DAYS * 24 * 60 * 60 * 1000);
const sb = createClient(url, key, { auth: { persistSession: false } });
const { count, error } = await sb
  .from("rooms")
  .select("id", { count: "exact", head: true })
  .eq("status", "finished")
  .gte("updated_at", from.toISOString())
  .lt("updated_at", until.toISOString());
if (error) {
  console.error(error.message);
  process.exit(2);
}

const finished = count ?? 0;
const pass = finished >= TARGET;
console.log(`Finished games (v1.0 release) ${from.toISOString()} – ${until.toISOString()}: ${finished}`);
console.log(`${pass ? "PASS" : "FAIL"} (target: ≥ ${TARGET} within ${PERIOD_DAYS} days)`);
process.exit(pass ? 0 : 1);
