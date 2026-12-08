// Vercel Function entry: adapts Node req/res to the fetch-style app handler.
// vercel.json rewrites every path here with __path set.
import { handle } from "../lib/app.js";
import { withDb } from "../lib/db.js";

export default async function handler(req, res) {
  try {
    const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost";
    const proto = req.headers["x-forwarded-proto"] || "https";
    const incoming = new URL(req.url, `${proto}://${host}`);
    const realPath = incoming.searchParams.get("__path") || incoming.pathname;
    incoming.searchParams.delete("__path");
    const url = `${proto}://${host}${realPath}${incoming.search}`;
    let body;
    if (req.method !== "GET" && req.method !== "HEAD") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      body = Buffer.concat(chunks);
      if (!body.length) body = undefined;
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers))
      if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
    const request = new Request(url, { method: req.method, headers, body });
    const response = await withDb(db => handle(request, db));
    res.statusCode = response.status;
    response.headers.forEach((v, k) => res.setHeader(k, v));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: false, error: String((e && e.message) || e) }));
  }
}
