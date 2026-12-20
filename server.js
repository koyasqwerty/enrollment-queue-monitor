// Enrollment Queue server: no dependencies, Node 18+.
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const PORT = process.env.PORT || 3000;
const PIN = String(process.env.STAFF_PIN || "1234");
const DATA = process.env.DATA_FILE || path.join(__dirname, "state.json");
const MAX = 999, LINES = ["enc", "adv", "dean", "chair", "subj"];
if (!process.env.STAFF_PIN) console.warn("WARNING: STAFF_PIN not set, using 1234. Set STAFF_PIN before going live.");

let state = { day: 1, serving: {}, hist: {}, notes: {}, urgent: {}, chat: [] };
try { state = JSON.parse(fs.readFileSync(DATA, "utf8")); } catch (e) {}
let chatId = 0;
function fix() {
  state.day = state.day || 1; state.serving = state.serving || {}; state.hist = state.hist || {};
  state.notes = state.notes || {}; state.urgent = state.urgent || {}; state.chat = state.chat || [];
  chatId = state.chat.reduce((m, x) => Math.max(m, x.id || 0), 0);
}
fix();
// Public view of the state (never includes the staff chat)
const pub = () => ({ day: state.day, serving: state.serving, hist: state.hist, notes: state.notes, urgent: state.urgent });

// Optional free online storage so numbers survive restarts: Upstash Redis (REST)
const UR = (process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/$/, ""), UT = process.env.UPSTASH_REDIS_REST_TOKEN || "";
async function remoteLoad() {
  if (!UR) return;
  try {
    const r = await fetch(UR + "/get/queue_state", { headers: { Authorization: "Bearer " + UT } });
    const j = await r.json();
    if (j.result) { state = JSON.parse(j.result); fix(); console.log("Loaded saved state from Upstash"); }
  } catch (e) { console.warn("Could not load from Upstash:", e.message); }
}
function remoteSave() {
  if (!UR) return;
  fetch(UR, { method: "POST", headers: { Authorization: "Bearer " + UT }, body: JSON.stringify(["SET", "queue_state", JSON.stringify(state)]) }).catch(() => {});
}
let saveTimer = null;
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { fs.writeFile(DATA, JSON.stringify(state), () => {}); remoteSave(); }, 300); }

const clients = new Set();
function broadcast() { const m = "data: " + JSON.stringify(pub()) + "\n\n"; for (const r of clients) r.write(m); }
setInterval(() => { for (const r of clients) r.write(": ping\n\n"); }, 25000);

function pinOk(p) {
  const a = crypto.createHash("sha256").update(String(p || "")).digest();
  const b = crypto.createHash("sha256").update(PIN).digest();
  return crypto.timingSafeEqual(a, b);
}
function json(res, code, obj) { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); }
function body(req) {
  return new Promise(ok => { let s = ""; req.on("data", c => { s += c; if (s.length > 2000) req.destroy(); });
    req.on("end", () => { try { ok(JSON.parse(s || "{}")); } catch (e) { ok({}); } }); });
}
const files = { "/": ["index.html", "text/html; charset=utf-8"], "/logo.jpg": ["logo.jpg", "image/jpeg"], "/notify.mp3": ["notify.mp3", "audio/mpeg"] };

const server = http.createServer(async (req, res) => {
  const url = req.url.split("?")[0];
  if (req.method === "GET" && files[url]) {
    const [f, type] = files[url];
    return fs.readFile(path.join(__dirname, "public", f), (e, d) => {
      if (e) return json(res, 404, { error: "not found" });
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" }); res.end(d);
    });
  }
  if (req.method === "GET" && url === "/healthz") return json(res, 200, { ok: true });
  if (req.method === "GET" && url === "/api/state") return json(res, 200, pub());
  if (req.method === "GET" && url === "/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write("retry: 2000\n\ndata: " + JSON.stringify(pub()) + "\n\n");
    clients.add(res); req.on("close", () => clients.delete(res)); return;
  }
  if (req.method === "POST" && url.startsWith("/api/")) {
    const b = await body(req);
    if (!pinOk(b.pin)) { await new Promise(r => setTimeout(r, 600)); return json(res, 401, { error: "wrong pin" }); }
    if (url === "/api/login") return json(res, 200, { ok: true });
    if (url === "/api/day") {
      const d = parseInt(b.day, 10); if (!(d >= 1 && d <= 5)) return json(res, 400, { error: "bad day" });
      state.day = d; save(); broadcast(); return json(res, 200, pub());
    }
    if (url === "/api/set") {
      const n = parseInt(b.n, 10), d = parseInt(b.day, 10);
      if (!LINES.includes(b.line) || !(n >= 0 && n <= MAX) || !(d >= 1 && d <= 5)) return json(res, 400, { error: "bad input" });
      const k = "d" + d + "-" + b.line, prev = state.serving[k] || 0, h = state.hist[k] || [];
      if (n === 0) state.hist[k] = [];
      else if (n > prev) { if (prev > 0) state.hist[k] = [prev, ...h.filter(x => x !== prev)].slice(0, 5); }
      else if (n < prev && h[0] === n) state.hist[k] = h.slice(1);
      state.serving[k] = n; save(); broadcast(); return json(res, 200, pub());
    }
    if (url === "/api/hist") {
      const d = parseInt(b.day, 10);
      const list = Array.isArray(b.hist) ? b.hist.map(x => parseInt(x, 10)) : null;
      if (!LINES.includes(b.line) || !(d >= 1 && d <= 5) || !list || list.length > 5 || list.some(x => !(x >= 1 && x <= MAX))) return json(res, 400, { error: "bad input" });
      state.hist["d" + d + "-" + b.line] = list; save(); broadcast(); return json(res, 200, pub());
    }
    if (url === "/api/note") {
      if (!LINES.includes(b.line)) return json(res, 400, { error: "bad input" });
      state.notes[b.line] = String(b.text || "").trim().slice(0, 200); state.urgent[b.line] = !!b.urgent && !!state.notes[b.line]; save(); broadcast(); return json(res, 200, pub());
    }
    if (url === "/api/chat") {
      const text = String(b.text || "").trim().slice(0, 300), name = String(b.name || "").trim().slice(0, 20);
      if (text) {
        if (!name) return json(res, 400, { error: "name needed" });
        state.chat.push({ id: ++chatId, name, text, t: Date.now() });
        if (state.chat.length > 100) state.chat = state.chat.slice(-100);
        save();
      }
      return json(res, 200, { chat: state.chat });
    }
  }
  json(res, 404, { error: "not found" });
});
remoteLoad().then(() => server.listen(PORT, () => console.log("Enrollment queue running on port " + PORT)));
