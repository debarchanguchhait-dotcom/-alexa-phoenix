/**
 * ALEXA Phoenix OAuth connection manager.
 * Tokens are encrypted at rest with AES-GCM. OAuth credentials and the
 * encryption key must be configured as Cloudflare Worker secrets.
 */
const PROVIDERS = {
  google: {
    clientId: "GOOGLE_CLIENT_ID", clientSecret: "GOOGLE_CLIENT_SECRET",
    auth: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scopes: [
      "openid",
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/calendar.events.readonly"
    ],
    extra: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" }
  },
  notion: {
    clientId: "NOTION_CLIENT_ID", clientSecret: "NOTION_CLIENT_SECRET",
    auth: "https://api.notion.com/v1/oauth/authorize",
    token: "https://api.notion.com/v1/oauth/token",
    scopes: [],
    extra: { owner: "user" }
  },
  todoist: {
    clientId: "TODOIST_CLIENT_ID", clientSecret: "TODOIST_CLIENT_SECRET",
    auth: "https://app.todoist.com/oauth/authorize",
    token: "https://api.todoist.com/oauth/access_token",
    scopes: ["data:read"],
    extra: {}
  }
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  }});
}
function b64url(bytes) {
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function randomState() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return b64url(bytes);
}
async function encryptionKey(env) {
  const raw = env.OAUTH_ENCRYPTION_KEY;
  if (!raw) throw new Error("OAUTH_ENCRYPTION_KEY is not configured.");
  let bytes;
  try {
    const normalized = raw.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
    bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  } catch { throw new Error("OAUTH_ENCRYPTION_KEY must be a base64-encoded 32-byte key."); }
  if (bytes.length !== 32) throw new Error("OAUTH_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function encrypt(env, value) {
  const key = await encryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(value));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  return b64url(new Uint8Array([...iv, ...new Uint8Array(cipher)]));
}

async function decrypt(env, value) {
  const key = await encryptionKey(env);
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}
export async function getGoogleAccessToken(env) {
  await ensureTables(env.DB);
  const row = await env.DB.prepare("SELECT encrypted_tokens FROM oauth_connections WHERE provider = ?").bind("google").first();
  if (!row) throw new Error("Google is not connected. Connect Google from the Command Center first.");
  const tokens = await decrypt(env, row.encrypted_tokens);
  if (tokens.expires_at && Date.now() < tokens.expires_at - 60000) return tokens.access_token;
  if (!tokens.refresh_token) {
    if (tokens.access_token && (!tokens.expires_at || Date.now() < tokens.expires_at)) return tokens.access_token;
    throw new Error("Google authorization expired. Reconnect Google from the Command Center.");
  }
  const config = await providerConfig(env, "google");
  const response = await fetch(config.token, { method:"POST", headers:{"content-type":"application/x-www-form-urlencoded"}, body:new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,refresh_token:tokens.refresh_token,grant_type:"refresh_token"}) });
  const refreshed = await response.json().catch(() => ({}));
  if (!response.ok || refreshed.error) throw new Error("Google token refresh failed: " + String(refreshed.error_description || refreshed.error || response.status).slice(0,180));
  const updated = {...tokens,...refreshed,refresh_token:tokens.refresh_token,expires_at:Date.now()+Number(refreshed.expires_in||3600)*1000};
  await env.DB.prepare("UPDATE oauth_connections SET encrypted_tokens = ?, connected_at = ? WHERE provider = ?").bind(await encrypt(env,updated),Date.now(),"google").run();
  return updated.access_token;
}
async function ensureTables(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS oauth_states (state TEXT PRIMARY KEY, provider TEXT NOT NULL, created_at INTEGER NOT NULL)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS oauth_connections (provider TEXT PRIMARY KEY, encrypted_tokens TEXT NOT NULL, scopes TEXT, connected_at INTEGER NOT NULL, account_label TEXT)").run();
}
async function providerConfig(env, name) {
  const p = PROVIDERS[name];
  if (!p) throw new Error("Unsupported OAuth provider.");
  const clientId = env[p.clientId], clientSecret = env[p.clientSecret];
  if (!clientId || !clientSecret) throw new Error(p.clientId + " and " + p.clientSecret + " must be configured as Worker secrets.");
  return { ...p, clientId, clientSecret };
}
export async function startOAuth(request, env, provider) {
  const p = await providerConfig(env, provider);
  await ensureTables(env.DB);
  const state = randomState();
  await env.DB.prepare("INSERT INTO oauth_states (state, provider, created_at) VALUES (?, ?, ?)").bind(state, provider, Date.now()).run();
  const redirectUri = new URL("/oauth/" + provider + "/callback", request.url).toString();
  const url = new URL(p.auth);
  url.searchParams.set("client_id", p.clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  if (provider === "notion") url.searchParams.set("owner", "user");
  if (provider === "todoist") url.searchParams.set("scope", p.scopes.join(","));
  if (provider === "google") {
    url.searchParams.set("scope", p.scopes.join(" "));
    for (const [k,v] of Object.entries(p.extra)) url.searchParams.set(k,v);
  }
  return Response.redirect(url.toString(), 302);
}
export async function finishOAuth(request, env, provider) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  if (url.searchParams.has("error")) return new Response("OAuth was not authorised. You can close this page.", { status: 400 });
  if (!state || !code) return new Response("Missing OAuth state or authorisation code.", { status: 400 });
  await ensureTables(env.DB);
  const row = await env.DB.prepare("SELECT provider, created_at FROM oauth_states WHERE state = ?").bind(state).first();
  await env.DB.prepare("DELETE FROM oauth_states WHERE state = ?").bind(state).run();
  if (!row || row.provider !== provider || Date.now() - row.created_at > 10 * 60 * 1000) {
    return new Response("OAuth state is invalid or expired. Start the connection again.", { status: 400 });
  }
  const p = await providerConfig(env, provider);
  const redirectUri = new URL("/oauth/" + provider + "/callback", request.url).toString();
  const form = new URLSearchParams({ code, redirect_uri: redirectUri });
  let headers = { "content-type": "application/x-www-form-urlencoded" };
  let tokenBody;
  if (provider === "notion") {
    headers = { "content-type": "application/json", authorization: "Basic " + btoa(p.clientId + ":" + p.clientSecret) };
    tokenBody = JSON.stringify({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
  } else if (provider === "google") {
    form.set("client_id", p.clientId); form.set("client_secret", p.clientSecret); form.set("grant_type", "authorization_code");
    tokenBody = form;
  } else {
    form.set("client_id", p.clientId); form.set("client_secret", p.clientSecret);
    tokenBody = form;
  }
  const response = await fetch(p.token, { method: "POST", headers, body: tokenBody });
  const tokens = await response.json().catch(() => ({}));
  if (!response.ok || tokens.error) {
    return new Response("OAuth token exchange failed: " + String(tokens.error_description || tokens.error || response.status).slice(0, 180), { status: 502 });
  }
  if (tokens.expires_in) tokens.expires_at = Date.now() + Number(tokens.expires_in) * 1000;\n  const encrypted = await encrypt(env, tokens);
  const label = provider === "notion" ? (tokens.workspace_name || tokens.owner?.user?.name || "") :
    provider === "todoist" ? (tokens.user_name || "") : "";
  await env.DB.prepare("INSERT INTO oauth_connections (provider, encrypted_tokens, scopes, connected_at, account_label) VALUES (?, ?, ?, ?, ?) ON CONFLICT(provider) DO UPDATE SET encrypted_tokens=excluded.encrypted_tokens, scopes=excluded.scopes, connected_at=excluded.connected_at, account_label=excluded.account_label")
    .bind(provider, encrypted, tokens.scope || p.scopes.join(" "), Date.now(), label).run();
  return Response.redirect(new URL("/app?connected=" + encodeURIComponent(provider), request.url).toString(), 302);
}
export async function oauthStatus(env) {
  await ensureTables(env.DB);
  const rows = await env.DB.prepare("SELECT provider, scopes, connected_at, account_label FROM oauth_connections ORDER BY provider").all();
  return { providers: Object.keys(PROVIDERS).map(provider => {
    const row = (rows.results || []).find(x => x.provider === provider);
    return { provider, connected: Boolean(row), scopes: row?.scopes || null, connected_at: row?.connected_at || null, account_label: row?.account_label || null };
  })};
}
export async function disconnectOAuth(env, provider) {
  if (!PROVIDERS[provider]) return json({ error: "Unsupported OAuth provider." }, 400);
  await ensureTables(env.DB);
  await env.DB.prepare("DELETE FROM oauth_connections WHERE provider = ?").bind(provider).run();
  return json({ provider, connected: false, message: "Stored credentials deleted. You can also revoke this app in the provider's account settings." });
}
