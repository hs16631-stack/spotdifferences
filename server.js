// 老師的計謀（大家來找碴）：多人即時版伺服器（只用 Node 內建模組，不需要安裝套件）
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const QRCode = require("./vendor/QRCode"), QRErrorCorrectLevel = require("./vendor/QRCode/QRErrorCorrectLevel");
const PORT = process.env.PORT || 3000, PIN = process.env.HOST_PIN || crypto.randomBytes(4).toString("hex");
if (!process.env.HOST_PIN) console.log("未設定 HOST_PIN，本次隨機主持人密碼：" + PIN);
const H = v => crypto.createHash("sha256").update(String(v)).digest();
const SEC = { "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'" };

// 大螢幕的 QR code：由伺服器依照目前網址產生 SVG，不依賴外部 CDN
const qrCache = new Map();
function qrSvg(text) {
  if (qrCache.has(text)) return qrCache.get(text);
  const q = new QRCode(-1, QRErrorCorrectLevel.M); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 4; let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#120a1c"/></svg>`;
  if (qrCache.size < 20) qrCache.set(text, svg); return svg;
}
const hits = new Map(), fails = new Map(); // 每個 IP 的請求量與密碼錯誤次數
setInterval(() => { hits.clear(); }, 60e3); setInterval(() => { fails.clear(); }, 600e3);
const SPEED = parseFloat(process.env.SPEED || "1"); // 測試用：數字越小，計時越快
const DUR = { memorize: 30, title: 2, find: 60 };
const NEXT = { memorize: "title", title: "find", find: "ended" };
const DL = { 1: [{x:985,y:42,r:44},{x:222,y:365,r:72},{x:1375,y:38,r:44},{x:1485,y:445,r:66},{x:1195,y:490,r:44},{x:140,y:604,r:38},{x:803,y:790,r:38},{x:1525,y:840,r:40},{x:421,y:370,r:32},{x:1134,y:80,r:44}], 2: [{x:770,y:765,r:80},{x:950,y:260,r:58},{x:1533,y:250,r:24},{x:125,y:131,r:34},{x:1432,y:318,r:58},{x:1148,y:465,r:92},{x:1228,y:630,r:30},{x:256,y:425,r:40},{x:658,y:122,r:36},{x:1360,y:93,r:26}] };
const DIFFS = () => DL[S.level] || DL[1];
const S = { phase: "idle", round: 0, startedAt: Date.now(), top: [], level: 1 };
const P = new Map();
const page = fs.readFileSync(path.join(__dirname, "public", "index.html"));
const IMG = { a1: fs.readFileSync(path.join(__dirname, "assets", "a1.jpg")), b1: fs.readFileSync(path.join(__dirname, "assets", "b1.jpg")), a2: fs.readFileSync(path.join(__dirname, "assets", "a2.jpg")), b2: fs.readFileSync(path.join(__dirname, "assets", "b2.jpg")), t: fs.readFileSync(path.join(__dirname, "assets", "title.jpg")) };
const AWARD = fs.readFileSync(path.join(__dirname, "assets", "award.mp3"));

const tot = q => (q.scores[1] || 0) + (q.scores[2] || 0);
function ranking() { return [...P.values()].filter(p => p.round === S.round).sort((a, b) => tot(b) - tot(a) || a.last - b.last); }
const rankOf = (q, l) => 1 + new Set(l.filter(x => tot(x) > tot(q)).map(tot)).size; // 同分並列，名次依「不同分數」遞增：1,1,2,3,3...
function groups() { // 前三個「分數層級」全部列出
  const l = ranking().filter(p => tot(p) > 0), out = [];
  l.forEach(p => { const r = rankOf(p, l); if (r > 3) return; let g = out.find(x => x.rank === r); if (!g) { g = { rank: r, score: tot(p), names: [] }; out.push(g); } g.names.push(p.name); });
  return out.sort((a, b) => a.rank - b.rank);
}
function setPhase(ph) {
  S.phase = ph; S.startedAt = Date.now();
  if (ph === "result") S.top = groups();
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
const circ = i => ({ x: DIFFS()[i].x, y: DIFFS()[i].y, r: DIFFS()[i].r });

http.createServer(async (req, res) => {
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress).split(",")[0].trim();
  const n = (hits.get(ip) || 0) + 1; hits.set(ip, n);
  if (n > 4000) { res.writeHead(429); return res.end("Too many requests"); }
  const u = new URL(req.url, "http://x"), p = u.pathname.replace(/\/+$/, "") || "/";
  if (p === "/api/state") {
    const me = P.get(u.searchParams.get("id")), now = Date.now();
    if (me) me.seen = now;
    const out = { now, phase: S.phase, round: S.round, level: S.level, startedAt: S.startedAt, pinRequired: true,
      players: [...P.values()].filter(x => now - x.seen < 300000).map(x => x.name),
      me: me ? { name: me.name, score: me.score, total: tot(me), found: me.found, circles: me.found.map(circ), rank: S.phase === "result" ? rankOf(me, ranking()) : null } : null };
    if (S.phase === "result" || S.phase === "ended") out.answers = DIFFS();
    if (S.phase === "result") out.top = S.top;
    if (u.searchParams.get("host")) { const rl = ranking(); out.ranking = rl.map(x => ({ name: x.name, score: tot(x), lv: x.score, rank: rankOf(x, rl) })); }
    return send(res, 200, out);
  }
  if (p === "/api/join" && req.method === "POST") {
    const b = await readBody(req), name = String(b.name || "").trim().slice(0, 12), id = String(b.id || "").slice(0, 40);
    if (!name || !id) return send(res, 400, { ok: false });
    let q = P.get(id);
    if (!q && P.size >= 300) return send(res, 429, { ok: false });
    if (!q) { q = { id, name, round: S.round, score: 0, scores: {}, found: [], last: 1e12, lockUntil: 0, seen: Date.now() }; P.set(id, q); }
    q.name = name; q.seen = Date.now();
    return send(res, 200, { ok: true });
  }
  if (p === "/api/tap" && req.method === "POST") {
    const b = await readBody(req), q = P.get(b.id), x = +b.x, y = +b.y;
    if (S.phase !== "find") return send(res, 200, { ok: false, reason: "phase" });
    if (!q || !isFinite(x) || !isFinite(y)) return send(res, 200, { ok: false, reason: "nojoin" });
    if (Date.now() < q.lockUntil) return send(res, 200, { ok: false, reason: "lock" });
    const i = DIFFS().findIndex((d, j) => !q.found.includes(j) && Math.hypot(d.x - x, d.y - y) <= d.r);
    if (i < 0) { q.lockUntil = Date.now() + 2000; return send(res, 200, { ok: true, hit: false }); }
    q.found.push(i); q.score = q.found.length; q.scores[S.level] = q.score; q.last = Date.now() - S.startedAt;
    return send(res, 200, { ok: true, hit: true, score: q.score });
  }
  if (p.startsWith("/api/host/") && req.method === "POST") {
    const hb = await readBody(req);
    if ((fails.get(ip) || 0) >= 10) return send(res, 429, { ok: false });
    if (!crypto.timingSafeEqual(H(req.headers["x-pin"] || ""), H(PIN))) { fails.set(ip, (fails.get(ip) || 0) + 1); return send(res, 401, { auth: true }); }
    const a = p.slice(10);
    if (a === "start" && !DUR[S.phase]) {
      S.level = hb.level === 2 ? 2 : 1;
      S.round++; for (const q of P.values()) { q.round = S.round; if (S.level === 1) q.scores = {}; q.scores[S.level] = 0; q.score = 0; q.found = []; q.last = 1e12; q.lockUntil = 0; }
      S.top = []; setPhase("memorize");
    } else if (a === "skip" && DUR[S.phase]) setPhase(NEXT[S.phase]);
    else if (a === "award" && S.phase === "ended" && S.level === 2) setPhase("result");
    else if (a === "reset") { S.top = []; setPhase("idle"); }
    return send(res, 200, { ok: true });
  }
  if (p === "/qr.svg") {
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
    if (!/^[A-Za-z0-9.\-:\[\]]{1,255}$/.test(host)) { res.writeHead(400); return res.end(); }
    const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim() === "https" ? "https" : "http";
    res.writeHead(200, { ...SEC, "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=3600" });
    return res.end(qrSvg(`${proto}://${host}/`));
  }
  if (p === "/audio/award.mp3") { res.writeHead(200, { ...SEC, "Content-Type": "audio/mpeg", "Content-Length": AWARD.length, "Cache-Control": "public, max-age=86400" }); return res.end(AWARD); }
  const im = /^\/img\/([ab])([12])\.jpg$/.exec(p);
  if (im || p === "/img/title.jpg") {
    const k = p === "/img/title.jpg" ? "t" : im[1] + im[2];
    if (im && im[1] === "b" && (!["title", "find", "ended", "result"].includes(S.phase) || +im[2] !== S.level)) { res.writeHead(403); return res.end(); }
    res.writeHead(200, { ...SEC, "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" }); return res.end(IMG[k]);
  }
  if (p === "/" || p === "/screen" || p === "/host") { res.writeHead(200, { ...SEC, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" }); return res.end(page); }
  res.writeHead(404); res.end("Not found");
}).listen(PORT, () => console.log("Listening on " + PORT));
