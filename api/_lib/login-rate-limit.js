/**
 * Limite les tentatives de connexion (anti brute-force) : compteur par clé
 * (IP + e-mail) stocké dans app_settings (accès service role uniquement).
 * Fenêtre glissante simple : MAX essais par WINDOW_MS, puis blocage jusqu'à expiration.
 */
const MAX_ATTEMPTS = 6;
const WINDOW_MS = 15 * 60 * 1000;

function clientIp(req) {
  const fwd = String((req.headers && req.headers["x-forwarded-for"]) || "");
  const first = fwd.split(",")[0].trim();
  return first || String((req.socket && req.socket.remoteAddress) || "unknown");
}

function rateKey(scope, req, identifier) {
  return `rl:${scope}:${clientIp(req)}:${String(identifier || "").toLowerCase().slice(0, 120)}`;
}

/** Retourne { allowed, retryAfterSec }. Fail-closed si la base est indisponible. */
async function checkAndRecordAttempt(supabase, key) {
  const now = Date.now();
  const { data, error } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  if (error) throw error;
  let state = { count: 0, first: now };
  if (data?.value) {
    try {
      state = JSON.parse(data.value);
    } catch {
      state = { count: 0, first: now };
    }
  }
  if (now - state.first > WINDOW_MS) state = { count: 0, first: now };
  if (state.count >= MAX_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.ceil((state.first + WINDOW_MS - now) / 1000) };
  }
  state.count += 1;
  const { error: upErr } = await supabase.from("app_settings").upsert(
    { key, value: JSON.stringify(state), updated_at: new Date().toISOString() },
    { onConflict: "key" },
  );
  if (upErr) throw upErr;
  return { allowed: true, retryAfterSec: 0 };
}

async function clearAttempts(supabase, key) {
  await supabase.from("app_settings").delete().eq("key", key);
}

module.exports = { MAX_ATTEMPTS, WINDOW_MS, rateKey, checkAndRecordAttempt, clearAttempts };
