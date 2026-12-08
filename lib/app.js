// Convo — Discord-style chat + data logging, real frontend + backend for Vercel.
// Email sign-in/sign-up, GitHub sign-in/sign-up (device flow, public client ID,
// no client secret), servers/channels/messages/reactions/pins/invites/roles,
// friends + DMs, and a per-user data-log dashboard with search/filter.
import crypto from "node:crypto";
import { storageMode } from "./db.js";
import { PAGE } from "./page.js";

const GH_CLIENT_ID = () => process.env.GITHUB_CLIENT_ID || "Ov23liAOygsM4whCm9zn";
const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...extra } });
const err = (msg, status = 400) => json({ ok: false, error: msg }, status);

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pw, salt, 64).toString("hex");
  return salt + ":" + hash;
}
function verifyPassword(pw, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, hash] = stored.split(":");
  const got = crypto.scryptSync(pw, salt, 64);
  const want = Buffer.from(hash, "hex");
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
const tokenHash = t => crypto.createHash("sha256").update(t).digest("hex");

function sessionCookie(req) {
  const c = req.headers.get("cookie") || "";
  const m = c.match(/(?:^|;\s*)convo_session=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}
function currentUser(db, req) {
  const t = sessionCookie(req);
  if (!t) return null;
  return db.get(
    `SELECT u.id,u.email,u.display_name,u.github_login FROM sessions s JOIN users u ON u.id=s.user_id
     WHERE s.token_hash=? AND s.expires_at > datetime('now')`, tokenHash(t));
}
function startSession(db, userId) {
  const token = crypto.randomBytes(32).toString("hex");
  db.run("INSERT INTO sessions(user_id,token_hash,expires_at) VALUES(?,?,datetime('now','+30 days'))", userId, tokenHash(token));
  return { "Set-Cookie": `convo_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${30 * 86400}` };
}
const publicUser = u => u && ({ id: u.id, email: u.email, displayName: u.display_name, githubLogin: u.github_login || null });

async function body(req) {
  try { return await req.json(); } catch { return {}; }
}
const clean = (v, max = 2000) => String(v ?? "").trim().slice(0, max);

function memberOf(db, serverId, userId) {
  return db.get("SELECT role FROM server_members WHERE server_id=? AND user_id=?", serverId, userId);
}

export async function handle(req, db) {
  const url = new URL(req.url);
  const path = url.pathname;
  const method = req.method;

  if (path === "/" && method === "GET")
    return new Response(PAGE, { headers: { "Content-Type": "text/html; charset=utf-8" } });

  if (path === "/api/health")
    return json({ ok: true, app: "convo", storage: storageMode(),
      githubSignIn: !!GH_CLIENT_ID(),
      discordAgentIntake: !!process.env.CONVO_LOG_INTAKE_TOKEN });

  if (path === "/api/auth/config")
    return json({ ok: true, email: true, github: !!GH_CLIENT_ID(), githubClientId: GH_CLIENT_ID() });

  // ---- email auth ----
  if (path === "/api/auth/signup" && method === "POST") {
    const b = await body(req);
    const email = clean(b.email, 200).toLowerCase();
    const password = String(b.password || "");
    const name = clean(b.name, 60) || email.split("@")[0];
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err("Enter a valid email address.");
    if (password.length < 8) return err("Password must be at least 8 characters.");
    if (db.get("SELECT id FROM users WHERE email=?", email))
      return err("That email already has an account. Sign in instead.", 409);
    const r = db.run("INSERT INTO users(email,password_hash,display_name) VALUES(?,?,?)", email, hashPassword(password), name);
    const user = db.get("SELECT * FROM users WHERE id=?", r.lastId);
    return json({ ok: true, user: publicUser(user) }, 201, startSession(db, user.id));
  }
  if (path === "/api/auth/login" && method === "POST") {
    const b = await body(req);
    const email = clean(b.email, 200).toLowerCase();
    const user = db.get("SELECT * FROM users WHERE email=?", email);
    if (!user || !verifyPassword(String(b.password || ""), user.password_hash))
      return err("Email or password is wrong.", 401);
    return json({ ok: true, user: publicUser(user) }, 200, startSession(db, user.id));
  }
  if (path === "/api/auth/logout" && method === "POST") {
    const t = sessionCookie(req);
    if (t) db.run("DELETE FROM sessions WHERE token_hash=?", tokenHash(t));
    return json({ ok: true }, 200, { "Set-Cookie": "convo_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0" });
  }

  // ---- GitHub device-flow auth (no client secret) ----
  if (path === "/api/auth/github/start" && method === "POST") {
    const r = await fetch("https://github.com/login/device/code", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ client_id: GH_CLIENT_ID(), scope: "read:user user:email" }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.device_code) return err("GitHub sign-in could not start. Try again.", 502);
    const pendingId = crypto.randomBytes(16).toString("hex");
    db.run("INSERT INTO github_pending(id,device_code,expires_at) VALUES(?,?,?)",
      pendingId, d.device_code, Math.floor(Date.now() / 1000) + (d.expires_in || 900));
    return json({ ok: true, pendingId, userCode: d.user_code,
      verificationUri: d.verification_uri, interval: d.interval || 5, expiresIn: d.expires_in || 900 });
  }
  if (path === "/api/auth/github/poll" && method === "POST") {
    const b = await body(req);
    const pending = db.get("SELECT * FROM github_pending WHERE id=?", clean(b.pendingId, 64));
    if (!pending) return err("GitHub sign-in expired. Start again.", 410);
    if (pending.expires_at < Date.now() / 1000) {
      db.run("DELETE FROM github_pending WHERE id=?", pending.id);
      return err("GitHub sign-in expired. Start again.", 410);
    }
    const r = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ client_id: GH_CLIENT_ID(), device_code: pending.device_code,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code" }),
    });
    const d = await r.json().catch(() => ({}));
    if (d.error === "authorization_pending" || d.error === "slow_down")
      return json({ ok: true, pending: true, slowDown: d.error === "slow_down" });
    if (!d.access_token) {
      db.run("DELETE FROM github_pending WHERE id=?", pending.id);
      return err("GitHub sign-in was not completed.", 401);
    }
    const gh = { Authorization: "Bearer " + d.access_token, Accept: "application/vnd.github+json", "User-Agent": "convo-website" };
    const profile = await (await fetch("https://api.github.com/user", { headers: gh })).json().catch(() => null);
    if (!profile || !profile.id) return err("Could not read your GitHub profile.", 502);
    let email = profile.email || null;
    if (!email) {
      const emails = await (await fetch("https://api.github.com/user/emails", { headers: gh })).json().catch(() => []);
      const pick = Array.isArray(emails) && (emails.find(e => e.primary && e.verified) || emails.find(e => e.verified));
      email = pick ? pick.email : null;
    }
    db.run("DELETE FROM github_pending WHERE id=?", pending.id);
    let user = db.get("SELECT * FROM users WHERE github_id=?", String(profile.id));
    if (!user && email) user = db.get("SELECT * FROM users WHERE email=?", email.toLowerCase());
    if (user) {
      db.run("UPDATE users SET github_id=?,github_login=? WHERE id=?", String(profile.id), profile.login, user.id);
      user = db.get("SELECT * FROM users WHERE id=?", user.id);
    } else {
      const r2 = db.run("INSERT INTO users(email,password_hash,display_name,github_id,github_login) VALUES(?,NULL,?,?,?)",
        email ? email.toLowerCase() : null, profile.name || profile.login, String(profile.id), profile.login);
      user = db.get("SELECT * FROM users WHERE id=?", r2.lastId);
    }
    return json({ ok: true, user: publicUser(user) }, 200, startSession(db, user.id));
  }

  // ---- data-log intake for the Discord WhatsApp agent (fail-closed) ----
  if (path === "/api/logs/intake" && method === "POST") {
    const expected = process.env.CONVO_LOG_INTAKE_TOKEN;
    if (!expected) return err("Discord agent logging is not connected yet.", 503);
    const got = req.headers.get("x-convo-log-token") || "";
    if (got.length !== expected.length ||
        !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected)))
      return err("Bad intake token.", 401);
    const b = await body(req);
    const owner = db.get("SELECT id FROM users WHERE email=?", clean(b.email, 200).toLowerCase());
    if (!owner) return err("No Convo account for that email.", 404);
    const r = db.run("INSERT INTO data_logs(user_id,title,body,source,tags) VALUES(?,?,?,?,?)",
      owner.id, clean(b.title, 200) || "Discord agent log", clean(b.body, 8000),
      clean(b.source, 60) || "discord-agent", clean(b.tags, 200));
    return json({ ok: true, id: r.lastId }, 201);
  }

  // ---- everything below needs sign-in ----
  const me = currentUser(db, req);
  if (path === "/api/me") return me ? json({ ok: true, user: publicUser(me) }) : err("Not signed in.", 401);
  if (!me) return err("Sign in first.", 401);

  if (path === "/api/state" && method === "GET") {
    const servers = db.all(
      `SELECT s.id,s.name,s.owner_id,s.invite_code,m.role FROM servers s
       JOIN server_members m ON m.server_id=s.id WHERE m.user_id=? ORDER BY s.id`, me.id);
    for (const s of servers)
      s.channels = db.all("SELECT id,name,kind FROM channels WHERE server_id=? ORDER BY id", s.id);
    const friends = db.all(
      `SELECT u.id,u.display_name,u.email,f.status,'outgoing' AS direction FROM friends f JOIN users u ON u.id=f.friend_id WHERE f.user_id=?
       UNION ALL
       SELECT u.id,u.display_name,u.email,f.status,'incoming' AS direction FROM friends f JOIN users u ON u.id=f.user_id WHERE f.friend_id=?`,
      me.id, me.id);
    return json({ ok: true, user: publicUser(me), servers, friends });
  }

  if (path === "/api/servers" && method === "POST") {
    const b = await body(req);
    const name = clean(b.name, 80);
    if (!name) return err("Give the server a name.");
    const code = crypto.randomBytes(4).toString("hex");
    const r = db.run("INSERT INTO servers(name,owner_id,invite_code) VALUES(?,?,?)", name, me.id, code);
    db.run("INSERT INTO server_members(server_id,user_id,role) VALUES(?,?,'owner')", r.lastId, me.id);
    db.run("INSERT INTO channels(server_id,name,kind) VALUES(?,'general','text')", r.lastId);
    db.run("INSERT INTO channels(server_id,name,kind) VALUES(?,'announcements','text')", r.lastId);
    return json({ ok: true, id: r.lastId, inviteCode: code }, 201);
  }
  if (path === "/api/servers/join" && method === "POST") {
    const b = await body(req);
    const server = db.get("SELECT * FROM servers WHERE invite_code=?", clean(b.code, 40).toLowerCase());
    if (!server) return err("That invite code was not found.", 404);
    db.run("INSERT OR IGNORE INTO server_members(server_id,user_id,role) VALUES(?,?,'member')", server.id, me.id);
    return json({ ok: true, id: server.id, name: server.name });
  }
  if (path === "/api/channels" && method === "POST") {
    const b = await body(req);
    const serverId = Number(b.serverId);
    const name = clean(b.name, 60).toLowerCase().replace(/\s+/g, "-");
    if (!name) return err("Give the channel a name.");
    if (!memberOf(db, serverId, me.id)) return err("You are not in that server.", 403);
    const r = db.run("INSERT INTO channels(server_id,name,kind) VALUES(?,?,?)",
      serverId, name, b.kind === "voice" ? "voice" : "text");
    return json({ ok: true, id: r.lastId }, 201);
  }

  let m;
  if ((m = path.match(/^\/api\/channels\/(\d+)\/messages$/))) {
    const channel = db.get("SELECT * FROM channels WHERE id=?", Number(m[1]));
    if (!channel) return err("Channel not found.", 404);
    if (!memberOf(db, channel.server_id, me.id)) return err("You are not in that server.", 403);
    if (method === "GET") {
      const messages = db.all(
        `SELECT msg.id,msg.body,msg.pinned,msg.created_at,u.id AS user_id,u.display_name
         FROM messages msg JOIN users u ON u.id=msg.user_id
         WHERE msg.channel_id=? ORDER BY msg.id DESC LIMIT 100`, channel.id).reverse();
      for (const msg of messages)
        msg.reactions = db.all(
          "SELECT emoji,count(*) AS n FROM reactions WHERE message_id=? GROUP BY emoji", msg.id);
      return json({ ok: true, channel: { id: channel.id, name: channel.name, kind: channel.kind }, messages });
    }
    if (method === "POST") {
      const b = await body(req);
      const text = clean(b.body, 4000);
      if (!text) return err("Write a message first.");
      const r = db.run("INSERT INTO messages(channel_id,user_id,body) VALUES(?,?,?)", channel.id, me.id, text);
      return json({ ok: true, id: r.lastId }, 201);
    }
  }
  if ((m = path.match(/^\/api\/messages\/(\d+)\/(react|pin)$/)) && method === "POST") {
    const msg = db.get(
      `SELECT msg.*,c.server_id FROM messages msg JOIN channels c ON c.id=msg.channel_id WHERE msg.id=?`, Number(m[1]));
    if (!msg) return err("Message not found.", 404);
    if (!memberOf(db, msg.server_id, me.id)) return err("You are not in that server.", 403);
    if (m[2] === "pin") {
      db.run("UPDATE messages SET pinned=? WHERE id=?", msg.pinned ? 0 : 1, msg.id);
      return json({ ok: true, pinned: !msg.pinned });
    }
    const b = await body(req);
    const emoji = clean(b.emoji, 8) || "👍";
    const existing = db.get("SELECT 1 AS x FROM reactions WHERE message_id=? AND user_id=? AND emoji=?", msg.id, me.id, emoji);
    if (existing) db.run("DELETE FROM reactions WHERE message_id=? AND user_id=? AND emoji=?", msg.id, me.id, emoji);
    else db.run("INSERT INTO reactions(message_id,user_id,emoji) VALUES(?,?,?)", msg.id, me.id, emoji);
    return json({ ok: true });
  }
  if ((m = path.match(/^\/api\/servers\/(\d+)\/members$/)) && method === "GET") {
    if (!memberOf(db, Number(m[1]), me.id)) return err("You are not in that server.", 403);
    const members = db.all(
      `SELECT u.id,u.display_name,u.email,m.role FROM server_members m JOIN users u ON u.id=m.user_id
       WHERE m.server_id=? ORDER BY m.joined_at`, Number(m[1]));
    return json({ ok: true, members });
  }

  if (path === "/api/users/search" && method === "GET") {
    const q = "%" + clean(url.searchParams.get("q"), 80) + "%";
    const users = db.all(
      "SELECT id,display_name,email,github_login FROM users WHERE id<>? AND (display_name LIKE ? OR email LIKE ? OR github_login LIKE ?) LIMIT 20",
      me.id, q, q, q);
    return json({ ok: true, users });
  }
  if (path === "/api/friends" && method === "POST") {
    const b = await body(req);
    const other = Number(b.userId);
    if (!other || other === me.id) return err("Pick another user.");
    if (!db.get("SELECT id FROM users WHERE id=?", other)) return err("User not found.", 404);
    const incoming = db.get("SELECT status FROM friends WHERE user_id=? AND friend_id=?", other, me.id);
    if (incoming) {
      db.run("UPDATE friends SET status='accepted' WHERE user_id=? AND friend_id=?", other, me.id);
      db.run("INSERT OR REPLACE INTO friends(user_id,friend_id,status) VALUES(?,?,'accepted')", me.id, other);
      return json({ ok: true, status: "accepted" });
    }
    db.run("INSERT OR IGNORE INTO friends(user_id,friend_id,status) VALUES(?,?,'pending')", me.id, other);
    return json({ ok: true, status: "pending" }, 201);
  }
  if ((m = path.match(/^\/api\/dms\/(\d+)$/))) {
    const other = Number(m[1]);
    if (method === "GET") {
      const dms = db.all(
        `SELECT d.id,d.body,d.created_at,d.from_id,u.display_name FROM dms d JOIN users u ON u.id=d.from_id
         WHERE (d.from_id=? AND d.to_id=?) OR (d.from_id=? AND d.to_id=?) ORDER BY d.id DESC LIMIT 100`,
        me.id, other, other, me.id).reverse();
      return json({ ok: true, dms });
    }
    if (method === "POST") {
      const b = await body(req);
      const text = clean(b.body, 4000);
      if (!text) return err("Write a message first.");
      if (!db.get("SELECT id FROM users WHERE id=?", other)) return err("User not found.", 404);
      const r = db.run("INSERT INTO dms(from_id,to_id,body) VALUES(?,?,?)", me.id, other, text);
      return json({ ok: true, id: r.lastId }, 201);
    }
  }

  // ---- data logs (per-user) ----
  if (path === "/api/logs" && method === "GET") {
    const q = clean(url.searchParams.get("q"), 200);
    const source = clean(url.searchParams.get("source"), 60);
    let sql = "SELECT id,title,body,source,tags,created_at FROM data_logs WHERE user_id=?";
    const args = [me.id];
    if (q) { sql += " AND (title LIKE ? OR body LIKE ? OR tags LIKE ?)"; args.push("%" + q + "%", "%" + q + "%", "%" + q + "%"); }
    if (source) { sql += " AND source=?"; args.push(source); }
    sql += " ORDER BY id DESC LIMIT 200";
    return json({ ok: true, logs: db.all(sql, ...args) });
  }
  if (path === "/api/logs" && method === "POST") {
    const b = await body(req);
    const title = clean(b.title, 200);
    if (!title) return err("Give the log a title.");
    const r = db.run("INSERT INTO data_logs(user_id,title,body,source,tags) VALUES(?,?,?,?,?)",
      me.id, title, clean(b.body, 8000), clean(b.source, 60) || "manual", clean(b.tags, 200));
    return json({ ok: true, id: r.lastId }, 201);
  }
  if ((m = path.match(/^\/api\/logs\/(\d+)$/)) && method === "DELETE") {
    const r = db.run("DELETE FROM data_logs WHERE id=? AND user_id=?", Number(m[1]), me.id);
    if (!r.changes) return err("Log not found.", 404);
    return json({ ok: true });
  }

  return err("Not found.", 404);
}
