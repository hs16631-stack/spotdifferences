// 大家來找碴：多人即時版伺服器（只用 Node 內建模組，不需要安裝套件）
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const PORT = process.env.PORT || 3000, PIN = process.env.HOST_PIN || crypto.randomBytes(4).toString("hex");
if (!process.env.HOST_PIN) console.log("未設定 HOST_PIN，本次隨機主持人密碼：" + PIN);
const H = v => crypto.createHash("sha256").update(String(v)).digest();
const SEC = { "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'" };
const hits = new Map(), fails = new Map(); // 每個 IP 的請求量與密碼錯誤次數
setInterval(() => { hits.clear(); }, 60e3); setInterval(() => { fails.clear(); }, 600e3);
const SPEED = parseFloat(process.env.SPEED || "1"); // 測試用：數字越小，計時越快
const DUR = { memorize: 30, title: 2, find: 60 };
const NEXT = { memorize: "title", title: "find", find: "result" };
const DIFFS = [{x:770,y:114,r:48},{x:980,y:92,r:52},{x:1330,y:790,r:75},{x:430,y:870,r:150},{x:435,y:472,r:46},{x:957,y:737,r:45},{x:266,y:811,r:42},{x:690,y:590,r:42},{x:610,y:56,r:42},{x:372,y:560,r:40}];
const S = { phase: "idle", round: 0, startedAt: Date.now(), top: [] };
const P = new Map();
const page = fs.readFileSync(path.join(__dirname, "public", "index.html"));
const IMG = { a: fs.readFileSync(path.join(__dirname, "assets", "a.jpg")), b: fs.readFileSync(path.join(__dirname, "assets", "b.jpg")) };

function ranking() {
  return [...P.values()].filter(p => p.round === S.round)
    .sort((a, b) => b.score - a.score || a.last - b.last);
}
function setPhase(ph) {
  S.phase = ph; S.startedAt = Date.now();
  if (ph === "result") S.top = ranking().filter(p => p.score > 0).slice(0, 3).map(p => ({ name: p.name, score: p.score }));
}
setInterval(() => {
  const d = DUR[S.phase];
  if (d && Date.now() - S.startedAt >= d * 1000 * SPEED) setPhase(NEXT[S.phase]);
}, 200);
setInterval(() => { // 閒置 6 小時未出現的玩家自動清除
  const t = Date.now() - 6 * 3600e3; for (const [k, p] of P) if (p.seen < t) P.delete(k);
}, 600e3);

const send = (res, code, body) => { res.writeHead(code, { ...SEC, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(body)); };
const readBody = req => new Promise(r => { let d = ""; req.on("data", c => { d += c; if (d.length > 1e4) req.destroy(); }); req.on("end", () => { try { r(JSON.parse(d || "{}")); } catch (e) { r({}); } }); });
const circ = i => ({ x: DIFFS[i].x, y: DIFFS[i].y, r: DIFFS[i].r });

http.createServer(async (req, res) => {
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress).split(",")[0].trim();
  const n = (hits.get(ip) || 0) + 1; hits.set(ip, n);
  if (n > 4000) { res.writeHead(429); return res.end("Too many requests"); }
  const u = new URL(req.url, "http://x"), p = u.pathname.replace(/\/+$/, "") || "/";
  if (p === "/api/state") {
    const me = P.get(u.searchParams.get("id")), now = Date.now();
    if (me) me.seen = now;
    const out = { now, phase: S.phase, round: S.round, startedAt: S.startedAt, pinRequired: true,
      players: [...P.values()].filter(x => now - x.seen < 300000).map(x => x.name),
      me: me ? { name: me.name, score: me.score, found: me.found, circles: me.found.map(circ), rank: S.phase === "result" ? ranking().indexOf(me) + 1 : null } : null };
    if (S.phase === "result") { out.top = S.top; out.answers = DIFFS; }
    if (u.searchParams.get("host")) out.ranking = ranking().map(x => ({ name: x.name, score: x.score }));
    return send(res, 200, out);
  }
  if (p === "/api/join" && req.method === "POST") {
    const b = await readBody(req), name = String(b.name || "").trim().slice(0, 12), id = String(b.id || "").slice(0, 40);
    if (!name || !id) return send(res, 400, { ok: false });
    let q = P.get(id);
    if (!q && P.size >= 300) return send(res, 429, { ok: false });
    if (!q) { q = { id, name, round: S.round, score: 0, found: [], last: 1e12, lockUntil: 0, seen: Date.now() }; P.set(id, q); }
    q.name = name; q.seen = Date.now();
    return send(res, 200, { ok: true });
  }
  if (p === "/api/tap" && req.method === "POST") {
    const b = await readBody(req), q = P.get(b.id), x = +b.x, y = +b.y;
    if (S.phase !== "find") return send(res, 200, { ok: false, reason: "phase" });
    if (!q || !isFinite(x) || !isFinite(y)) return send(res, 200, { ok: false, reason: "nojoin" });
    if (Date.now() < q.lockUntil) return send(res, 200, { ok: false, reason: "lock" });
    const i = DIFFS.findIndex((d, j) => !q.found.includes(j) && Math.hypot(d.x - x, d.y - y) <= d.r);
    if (i < 0) { q.lockUntil = Date.now() + 2000; return send(res, 200, { ok: true, hit: false }); }
    q.found.push(i); q.score = q.found.length; q.last = Date.now() - S.startedAt;
    return send(res, 200, { ok: true, hit: true, score: q.score });
  }
  if (p.startsWith("/api/host/") && req.method === "POST") {
    if ((fails.get(ip) || 0) >= 10) return send(res, 429, { ok: false });
    if (!crypto.timingSafeEqual(H(req.headers["x-pin"] || ""), H(PIN))) { fails.set(ip, (fails.get(ip) || 0) + 1); return send(res, 401, { auth: true }); }
    const a = p.slice(10);
    if (a === "start" && !DUR[S.phase]) {
      S.round++; for (const q of P.values()) { q.round = S.round; q.score = 0; q.found = []; q.last = 1e12; q.lockUntil = 0; }
      S.top = []; setPhase("memorize");
    } else if (a === "skip" && DUR[S.phase]) setPhase(NEXT[S.phase]);
    else if (a === "reset") { S.top = []; setPhase("idle"); }
    return send(res, 200, { ok: true });
  }
  if (p === "/img/a.jpg" || p === "/img/b.jpg") {
    const k = p === "/img/a.jpg" ? "a" : "b";
    if (k === "b" && !["title", "find", "result"].includes(S.phase)) { res.writeHead(403); return res.end(); }
    res.writeHead(200, { ...SEC, "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" }); return res.end(IMG[k]);
  }
  if (p === "/" || p === "/screen" || p === "/host") { res.writeHead(200, { ...SEC, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" }); return res.end(page); }
  res.writeHead(404); res.end("Not found");
}).listen(PORT, () => console.log("Listening on " + PORT));
