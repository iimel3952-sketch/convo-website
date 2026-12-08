// Persistence for Convo on Vercel: SQLite (node:sqlite) whose database file
// is stored in a PRIVATE Vercel Blob store (BLOB_READ_WRITE_TOKEN /
// BLOB_STORE_ID injected by Vercel, never in code). Mutating requests write
// the DB back to Blob before responding. Same proven pattern as the
// Palmy Flask Collectibles Vercel site. Local dev falls back to a file.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BLOB_PATH = "convo/convo-db.sqlite";
const hasBlob = () => !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT,email TEXT UNIQUE,password_hash TEXT,display_name TEXT NOT NULL,github_id TEXT UNIQUE,github_login TEXT,created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS sessions(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,token_hash TEXT UNIQUE NOT NULL,expires_at TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS github_pending(id TEXT PRIMARY KEY,device_code TEXT NOT NULL,expires_at INTEGER NOT NULL,created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS servers(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,owner_id INTEGER NOT NULL,invite_code TEXT UNIQUE NOT NULL,created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS server_members(server_id INTEGER NOT NULL,user_id INTEGER NOT NULL,role TEXT NOT NULL DEFAULT 'member',joined_at TEXT NOT NULL DEFAULT (datetime('now')),PRIMARY KEY(server_id,user_id));
CREATE TABLE IF NOT EXISTS channels(id INTEGER PRIMARY KEY AUTOINCREMENT,server_id INTEGER NOT NULL,name TEXT NOT NULL,kind TEXT NOT NULL DEFAULT 'text',created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,channel_id INTEGER NOT NULL,user_id INTEGER NOT NULL,body TEXT NOT NULL,pinned INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS reactions(message_id INTEGER NOT NULL,user_id INTEGER NOT NULL,emoji TEXT NOT NULL,PRIMARY KEY(message_id,user_id,emoji));
CREATE TABLE IF NOT EXISTS friends(user_id INTEGER NOT NULL,friend_id INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL DEFAULT (datetime('now')),PRIMARY KEY(user_id,friend_id));
CREATE TABLE IF NOT EXISTS dms(id INTEGER PRIMARY KEY AUTOINCREMENT,from_id INTEGER NOT NULL,to_id INTEGER NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS data_logs(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',source TEXT NOT NULL DEFAULT 'manual',tags TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT (datetime('now')));
`;

function cleanRow(r) {
  if (!r) return null;
  const o = {};
  for (const [k, v] of Object.entries(r)) o[k] = typeof v === "bigint" ? Number(v) : v;
  return o;
}

let queue = Promise.resolve();
export function withDb(fn) {
  const run = async () => {
    const tmp = path.join(os.tmpdir(), `convo-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`);
    let localFile = null;
    if (hasBlob()) {
      const { get } = await import("@vercel/blob");
      const result = await get(BLOB_PATH, { access: "private", useCache: false }).catch(() => null);
      if (result && result.stream) {
        const buf = Buffer.from(await new Response(result.stream).arrayBuffer());
        if (buf.length) fs.writeFileSync(tmp, buf);
      }
    } else {
      localFile = process.env.CONVO_DB_FILE || path.join(os.tmpdir(), "convo-db.sqlite");
      if (fs.existsSync(localFile)) fs.copyFileSync(localFile, tmp);
    }
    const db = new DatabaseSync(tmp);
    const state = { dirty: false };
    const api = {
      get: (sql, ...a) => cleanRow(db.prepare(sql).get(...a.map(v => v === undefined ? null : v))),
      all: (sql, ...a) => db.prepare(sql).all(...a.map(v => v === undefined ? null : v)).map(cleanRow),
      run: (sql, ...a) => {
        const r = db.prepare(sql).run(...a.map(v => v === undefined ? null : v));
        if (Number(r.changes) > 0) state.dirty = true;
        return { changes: Number(r.changes), lastId: Number(r.lastInsertRowid) };
      },
    };
    try {
      const before = db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='users'").get().n;
      db.exec(SCHEMA);
      if (!before) state.dirty = true;
      const out = await fn(api);
      db.close();
      if (state.dirty) {
        const bytes = fs.readFileSync(tmp);
        if (hasBlob()) {
          const { put } = await import("@vercel/blob");
          await put(BLOB_PATH, bytes, { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/octet-stream", cacheControlMaxAge: 0 });
        } else fs.copyFileSync(tmp, localFile);
      }
      return out;
    } catch (e) {
      try { db.close(); } catch {}
      throw e;
    } finally {
      try { fs.unlinkSync(tmp); } catch {}
      try { fs.unlinkSync(tmp + "-journal"); } catch {}
    }
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

export const storageMode = () => hasBlob() ? "private Vercel Blob (SQLite file)" : "local file (dev only)";
