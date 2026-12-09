/* global qrcode, mqtt */
/* الدخيل — لعبة رسم جماعية: الكل يعرف الكلمة إلا واحد.
   بدون سيرفر وبدون تسجيل دخول: جوال المنسّق (اللي أنشأ الغرفة) هو اللي يشغّل القواعد،
   والأجهزة تتراسل عبر وسيط MQTT عام. شاشة العرض (?tv=1) تتفرج فقط. */
import { CATS } from "./words.js?v=1";

const qs = new URLSearchParams(location.search);
const BROKER = qs.get("broker") || "wss://broker.emqx.io:8084/mqtt";
const COLORS = ["#e03131", "#1971c2", "#2f9e44", "#f08c00", "#9c36b5", "#0c8599", "#d6336c", "#5f3dc4", "#8d5a3b", "#343a40"];
const MAXP = 10, MINP = 3;
const $app = document.getElementById("app"), $toast = document.getElementById("toast"), $net = document.getElementById("net");

const ls = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* تجاهل */ } },
};
const rid = () => Math.random().toString(36).slice(2, 8);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ar = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
const rnd = () => { try { return crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296; } catch { return Math.random(); } };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

let me = ls.get("dk:id");
if (!me) { me = rid() + rid(); ls.set("dk:id", me); }
const room = (qs.get("r") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
const isTV = qs.get("tv") === "1";
const hostKey = `dk:host:${room}`;
const isHost = Boolean(room) && ls.get(hostKey) != null; // هذا الجهاز يشغّل القواعد
const tvKey = `dk:tv:${room}`;
let tvMode = isTV || (isHost && ls.get(tvKey) === 1); // هذا الجهاز شاشة عرض فقط
const T = `dakheel1/${room}`;
const base = location.origin + location.pathname;
const joinUrl = () => `${base}?r=${room}`;
const tvUrl = () => `${base}?r=${room}&tv=1`;

let mq = null, online = false;
let V = null;          // الحالة العامة اللي يشوفها الكل
let P = null;          // بطاقتي السرية {r, word, out}
let S = null, H = null; // حالة المنسّق (على جهازه فقط)
let LIVE = null;       // الخط اللي ينرسم الحين عند لاعب ثاني
let cur = null, drawing = false, sentN = -1, sentPts = null, dirty = false;
let turnT = Date.now(), lastHb = Date.now(), turnTimer = null;
let V_prevRound = "";
let ui = { show: false, peek: false, modal: null, armed: null, waited: false };

// ── أدوات ───────────────────────────────────────────────────────────────
function toast(t) { $toast.textContent = t; $toast.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove("on"), 2200); }
function qrSvg(text) {
  try { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ scalable: true, margin: 1 }); }
  catch { return `<div style="color:#000;padding:1em;direction:ltr;word-break:break-all">${esc(text)}</div>`; }
}
const player = (id) => V?.players.find((p) => p.id === id);
const nameOf = (id) => esc(player(id)?.name || "لاعب");
const colorOf = (id) => COLORS[(player(id)?.c ?? 9) % COLORS.length];
const dot = (id) => `<i class="dot" style="background:${colorOf(id)}"></i>`;
const seated = () => Boolean(player(me));
const inRound = () => Boolean(V?.rd?.order.includes(me));
const curId = () => V.rd.order[V.rd.turn];
const myTurn = () => V?.phase === "draw" && inRound() && curId() === me && sentN !== V.rd.n;
const amOrg = () => !tvMode && V?.host === me;
const myCard = () => (P && V?.rd && P.r === V.rd.id ? P : null);

// ── الشبكة ──────────────────────────────────────────────────────────────
function pub(topic, obj, retain, qos = 1) { if (mq?.connected) mq.publish(topic, JSON.stringify(obj), { qos, retain: Boolean(retain) }); }
function send(a) { a.by = me; if (isHost) handle(a); else pub(`${T}/a`, a); }
function connect() {
  mq = mqtt.connect(BROKER, { clientId: "dk_" + rid() + rid(), keepalive: 30, reconnectPeriod: 1500, connectTimeout: 10000, clean: true });
  mq.on("connect", () => {
    online = true;
    mq.subscribe(`${T}/l`, { qos: 0 });
    if (isHost) { mq.subscribe(`${T}/a`, { qos: 1 }); pubAll(); }
    else {
      mq.subscribe([`${T}/s`, `${T}/hb`], { qos: 1 });
      if (!tvMode) mq.subscribe(`${T}/p/${me}`, { qos: 1 });
      pub(`${T}/a`, { t: "hello", id: me });
    }
    netUI();
  });
  mq.on("close", () => { online = false; netUI(); });
  mq.on("message", (topic, buf) => {
    let m; try { m = JSON.parse(buf.toString()); } catch { return; }
    if (!m || typeof m !== "object") return;
    const k = topic.slice(T.length + 1);
    if (k === "l") { if (m.p !== me && V?.rd && m.n === V.rd.n && Array.isArray(m.pts)) { LIVE = m; paint(); } return; }
    if (isHost) { if (k === "a") handle(m); return; }
    lastHb = Date.now();
    if (k === "s") onState(m);
    else if (k === `p/${me}`) { P = m; render(); }
    netUI();
  });
}
function netUI() {
  const hostGone = !isHost && V && Date.now() - lastHb > 14000;
  $net.textContent = !online ? "ما فيه اتصال… نحاول" : hostGone ? "جوال المنسّق مو متصل — اللعبة واقفة لين يرجع" : "";
  $net.className = !online || hostGone ? "on" : "";
}
function onState(m) {
  if (!m.players || !m.phase) return;
  const changed = !V || V.phase !== m.phase || V.rd?.id !== m.rd?.id || V.rd?.n !== m.rd?.n;
  V = m;
  if (changed) {
    turnT = Date.now(); LIVE = null; sentPts = null; ui.armed = null;
    if (m.phase !== "vote" || V_prevRound !== m.rd?.id + m.phase) ui.vote = null;
    V_prevRound = m.rd?.id + m.phase;
    if (drawing) { drawing = false; cur = null; }
    if (m.phase !== "reveal") ui.show = false;
    if (m.phase !== "draw") ui.peek = false;
  }
  render();
}

// ── المنسّق: القواعد ─────────────────────────────────────────────────────
function emit() {
  S.v = (S.v || 0) + 1;
  ls.set(hostKey, { S, H });
  pub(`${T}/s`, S, true);
  onState(JSON.parse(JSON.stringify(S)));
  clearTimeout(turnTimer);
  if (S.phase === "draw" && S.set.timer > 0) {
    const n = S.rd.n, id = S.rd.order[S.rd.turn];
    turnTimer = setTimeout(() => handle({ t: "stroke", id, n, pts: [] }), S.set.timer * 1000 + 1200);
  }
}
function sendPrivs() {
  if (!S.rd) return;
  for (const id of S.rd.order) {
    const card = { r: S.rd.id, out: id === H.out, word: id === H.out ? null : H.word };
    if (id === me) P = card; else pub(`${T}/p/${id}`, card, true);
  }
}
function pubAll() { if (!S) return; pub(`${T}/s`, S, true); sendPrivs(); }
// اختيار الدخيل: عشوائي كل جولة، ما يتكرر نفس الشخص مرتين ورا بعض،
// واللي طلع دخيل أقل له فرصة أكبر — بدون ترتيب ثابت ينحزر.
function pickOutsider(ids, last, cnt) {
  const cand = ids.length > 1 ? ids.filter((id) => id !== last) : ids;
  const max = Math.max(...cand.map((id) => cnt[id] || 0));
  const w = cand.map((id) => max - (cnt[id] || 0) + 1);
  let r = rnd() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < cand.length; i++) { r -= w[i]; if (r < 0) return cand[i]; }
  return cand[cand.length - 1];
}
function newRound() {
  const pool = CATS.filter((c) => !S.set.cats.length || S.set.cats.includes(c.id));
  const used = new Set(H.used || []);
  let cand = pool.flatMap((c) => c.words.filter((w) => !used.has(w)).map((w) => [c, w]));
  if (!cand.length) { H.used = []; cand = pool.flatMap((c) => c.words.map((w) => [c, w])); }
  const [c, w] = pick(cand);
  H.used = [...(H.used || []), w]; H.word = w; H.cat = c.id; H.votes = {};
  const ids = S.players.map((p) => p.id);
  H.out = pickOutsider(ids, H.out, (H.cnt = H.cnt || {}));
  H.cnt[H.out] = (H.cnt[H.out] || 0) + 1;
  let order = shuffle(ids);
  if (order[0] === H.out) order = [...order.slice(1), order[0]]; // الدخيل ما يبدأ الرسمة
  S.rd = { id: rid(), order, n: 0, turn: 0, lap: 0, laps: S.set.laps, strokes: [], cat: S.set.hide ? "فئة مخفية" : c.name, icon: S.set.hide ? "❓" : c.icon, hid: Boolean(S.set.hide), ready: [], voted: [] };
  S.phase = "reveal";
  sendPrivs(); emit();
}
function tally() {
  const cnt = {};
  Object.values(H.votes).forEach((t) => { cnt[t] = (cnt[t] || 0) + 1; });
  const max = Math.max(0, ...Object.values(cnt));
  const top = Object.keys(cnt).filter((k) => cnt[k] === max);
  const caught = top.length === 1 && top[0] === H.out;
  Object.assign(S.rd, { out: H.out, votes: { ...H.votes }, caught });
  if (caught) {
    const cat = CATS.find((c) => c.id === H.cat);
    S.rd.opts = shuffle([H.word, ...shuffle(cat.words.filter((w) => w !== H.word)).slice(0, 7)]);
    S.phase = "guess";
  } else finish(null);
}
function finish(guess) {
  const rd = S.rd, gains = {};
  const rc = CATS.find((c) => c.id === H.cat);
  if (rd.hid && rc) rd.real = `${rc.icon} ${rc.name}`; // الفئة المخفية تنكشف مع النتيجة
  rd.word = H.word; rd.guess = guess; rd.guessOk = guess === H.word;
  if (!rd.caught) gains[H.out] = 2;
  else if (rd.guessOk) gains[H.out] = 1;
  else rd.order.forEach((id) => { if (id !== H.out) gains[id] = 1; });
  rd.gains = gains;
  S.players.forEach((p) => { p.score += gains[p.id] || 0; });
  S.phase = "result";
}
function advance(rd) {
  if (rd.turn >= rd.order.length) { rd.turn = 0; rd.lap++; }
  if (rd.lap >= rd.laps) { S.phase = "vote"; rd.voted = []; H.votes = {}; }
}
function removePlayer(id, ban) {
  const rd = S.rd;
  S.players = S.players.filter((p) => p.id !== id);
  if (ban) S.out = [...(S.out || []), id];
  if (S.host === id) S.host = S.players[0]?.id || null; // المنسّق طلع: اللي بعده يصير المنسّق
    if (!rd || !rd.order.includes(id) || ["lobby", "result"].includes(S.phase)) return;
  if (id === H.out || rd.order.length - 1 < MINP) { S.phase = "lobby"; S.rd = null; return; } // الجولة ما تكمل بدونه
  const i = rd.order.indexOf(id);
  rd.order.splice(i, 1); rd.n++;
  rd.ready = rd.ready.filter((x) => x !== id); rd.voted = rd.voted.filter((x) => x !== id); delete H.votes[id];
  for (const k of Object.keys(H.votes)) if (H.votes[k] === id) { delete H.votes[k]; rd.voted = rd.voted.filter((x) => x !== k); }
  if (S.phase === "draw") { if (i < rd.turn) rd.turn--; advance(rd); }
  else if (S.phase === "vote" && rd.voted.length >= rd.order.length) tally();
}
function handle(a) {
  if (!a || typeof a.t !== "string") return;
  const rd = S.rd, org = Boolean(S.host) && a.by === S.host; // أوامر المنسّق ما تنقبل إلا منه
  switch (a.t) {
    case "hello": pubAll(); return;
    case "join": {
      const name = String(a.name || "").trim().slice(0, 14);
      if (!name || typeof a.id !== "string" || (S.out || []).includes(a.id)) return;
      const p = S.players.find((x) => x.id === a.id);
      if (p) p.name = name;
      else {
        if (S.players.length >= MAXP) return;
        const usedC = new Set(S.players.map((x) => x.c));
        let c = 0; while (usedC.has(c)) c++;
        S.players.push({ id: a.id, name, c, score: 0 });
      }
      if (!S.players.some((x) => x.id === S.host)) S.host = a.id;
      break;
    }
    case "set": {
      if (!org || S.phase !== "lobby" || !a.set) return;
      const { laps, timer, cats } = a.set;
      if ([2, 3].includes(laps)) S.set.laps = laps;
      if ([0, 20, 40, 60].includes(timer)) S.set.timer = timer;
      if (typeof a.set.hide === "boolean") S.set.hide = a.set.hide;
      if (Array.isArray(cats)) S.set.cats = cats.filter((c) => CATS.some((x) => x.id === c));
      break;
    }
    case "kick": if (!org || a.id === S.host || !S.players.some((p) => p.id === a.id)) return; removePlayer(a.id, true); break;
    case "leave": if (a.id !== a.by || !S.players.some((p) => p.id === a.id)) return; removePlayer(a.id, false); break;
    case "start": case "again": if (!org || S.players.length < MINP || !["lobby", "result"].includes(S.phase)) return; newRound(); return;
    case "lobby": if (!org) return; S.phase = "lobby"; S.rd = null; break;
    case "reset": if (!org) return; S.players.forEach((p) => { p.score = 0; }); break;
    case "ready": if (S.phase !== "reveal" || !rd.order.includes(a.id) || rd.ready.includes(a.id)) return; rd.ready.push(a.id); break;
    case "go": if (!org || S.phase !== "reveal") return; S.phase = "draw"; break;
    case "stroke": {
      if (S.phase !== "draw" || a.n !== rd.n || a.id !== rd.order[rd.turn] || !Array.isArray(a.pts)) return;
      const pts = a.pts.slice(0, 600).map((v) => Math.max(0, Math.min(1000, Math.round(Number(v) || 0))));
      rd.strokes.push({ p: a.id, pts }); rd.n++; rd.turn++;
      advance(rd);
      break;
    }
    case "skip": if (!org || S.phase !== "draw") return; handle({ t: "stroke", id: rd.order[rd.turn], n: rd.n, pts: [] }); return;
    case "more": if (!org || S.phase !== "vote") return; rd.laps++; rd.turn = 0; rd.voted = []; H.votes = {}; S.phase = "draw"; break;
    case "vote": {
      if (S.phase !== "vote" || !rd.order.includes(a.id) || !rd.order.includes(a.to) || a.id === a.to || rd.voted.includes(a.id)) return;
      H.votes[a.id] = a.to; rd.voted.push(a.id);
      if (rd.voted.length >= rd.order.length) tally();
      break;
    }
    case "endvote": if (!org || S.phase !== "vote") return; tally(); break;
    case "guess": if (S.phase !== "guess" || a.id !== H.out || !rd.opts.includes(a.w)) return; finish(a.w); break;
    default: return;
  }
  emit();
}

// ── الرسم ───────────────────────────────────────────────────────────────
function paint() {
  const cv = document.getElementById("cv");
  if (!cv || !V?.rd) return;
  const w = cv.clientWidth; if (!w) return;
  const px = Math.round(w * Math.min(window.devicePixelRatio || 1, 2));
  if (cv.width !== px) cv.width = cv.height = px;
  const g = cv.getContext("2d"), k = px / 1000;
  g.fillStyle = "#fbf6ea"; g.fillRect(0, 0, px, px);
  g.lineCap = g.lineJoin = "round"; g.lineWidth = 11 * k;
  const one = (pts, col) => {
    if (!pts || pts.length < 2) return;
    g.strokeStyle = col; g.beginPath(); g.moveTo(pts[0] * k, pts[1] * k);
    if (pts.length === 2) g.lineTo(pts[0] * k + 0.1, pts[1] * k);
    for (let i = 2; i < pts.length - 2; i += 2) g.quadraticCurveTo(pts[i] * k, pts[i + 1] * k, ((pts[i] + pts[i + 2]) / 2) * k, ((pts[i + 1] + pts[i + 3]) / 2) * k);
    if (pts.length >= 4) g.lineTo(pts[pts.length - 2] * k, pts[pts.length - 1] * k);
    g.stroke();
  };
  V.rd.strokes.forEach((s) => one(s.pts, colorOf(s.p)));
  if (cur) one(cur, colorOf(me));
  else if (sentPts && sentN === V.rd.n) one(sentPts, colorOf(me));
  else if (LIVE && LIVE.n === V.rd.n) one(LIVE.pts, colorOf(LIVE.p));
}
function pt(e, cv) {
  const r = cv.getBoundingClientRect();
  const f = (v) => Math.max(0, Math.min(1000, Math.round(v * 1000)));
  return [f((e.clientX - r.left) / r.width), f((e.clientY - r.top) / r.height)];
}
let step = 5, lastLive = 0;
document.addEventListener("pointerdown", (e) => {
  if (e.target.id !== "cv" || !myTurn() || drawing) return;
  e.preventDefault(); drawing = true; step = 5; cur = pt(e, e.target);
  try { e.target.setPointerCapture(e.pointerId); } catch { /* تجاهل */ }
  paint();
});
document.addEventListener("pointermove", (e) => {
  if (!drawing || !cur) return;
  const cv = document.getElementById("cv"); if (!cv) return;
  const [x, y] = pt(e, cv), n = cur.length;
  if (Math.hypot(x - cur[n - 2], y - cur[n - 1]) < step) return;
  cur.push(x, y);
  if (cur.length > 500) { const t = []; for (let i = 0; i < cur.length; i += 4) t.push(cur[i], cur[i + 1]); cur = t; step *= 2; }
  paint();
  if (Date.now() - lastLive > 110) { lastLive = Date.now(); pub(`${T}/l`, { p: me, n: V.rd.n, pts: cur }, false, 0); }
});
function endStroke() {
  if (!drawing) return;
  drawing = false;
  const pts = cur; cur = null;
  let len = 0;
  for (let i = 2; pts && i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
  if (!pts || !V || V.phase !== "draw") { render(); return; }
  if (len < 10) { toast("ارسم خط، مو نقطة 🙂"); render(); return; }
  sentN = V.rd.n; sentPts = pts;
  pub(`${T}/l`, { p: me, n: sentN, pts }, false, 0);
  send({ t: "stroke", id: me, n: sentN, pts });
  if (dirty || !isHost) render();
}
document.addEventListener("pointerup", endStroke);
document.addEventListener("pointercancel", endStroke);
setInterval(() => { // لو ضاعت رسالة الخط نعيد إرسالها
  if (!isHost && sentPts && V?.phase === "draw" && V.rd.n === sentN) send({ t: "stroke", id: me, n: sentN, pts: sentPts });
}, 3500);

// ── الواجهة: قطع مشتركة ─────────────────────────────────────────────────
const LOGO = `<div class="logo"><span>الدخيل</span><svg viewBox="0 0 64 40" aria-hidden="true"><path d="M4 30c8-18 14 8 22-8s12 14 20-2 8 6 14 2" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/></svg></div>`;
const RULES = [
  ["الكلمة", "كل اللاعبين تطلع لهم نفس الكلمة على جوالاتهم، إلا واحد: الدخيل. يعرف الفئة بس."],
  ["خط واحد", "كل لاعب بدوره يرسم خط واحد على نفس الرسمة، ودوره يخلص أول ما يرفع إصبعه."],
  ["دورتين", "الرسمة تلف على الكل مرتين، والمنسّق يقدر يزيد دورة."],
  ["التصويت", "تتناقشون، وكل واحد يصوّت على اللي يشوفه الدخيل."],
  ["آخر فرصة", "لو انكشف الدخيل، له فرصة أخيرة: يخمّن الكلمة ويقلبها عليكم."],
];
const rulesHTML = () => `<ol class="rules">${RULES.map(([h, t], i) => `<li><b class="num">${ar(i + 1)}</b><div><h4>${h}</h4><p>${t}</p></div></li>`).join("")}</ol>
  <div class="note">ممنوع كتابة حروف أو أرقام · لكل لاعب لونه فتعرفون مين رسم كل خط · النقاط: الدخيل يفلت = ٢ له، ينكشف ويخمّن صح = ١ له، ينكشف ويغلط = ١ لكل الباقين.</div>`;
function chips(list, mark) {
  return `<div class="chips">${list.map((id) => `<span class="chip${mark?.cls?.(id) ? " " + mark.cls(id) : ""}">${dot(id)}${nameOf(id)}${mark?.tail?.(id) || ""}</span>`).join("")}</div>`;
}
const secLeft = () => Math.max(0, Math.ceil(V.set.timer - (Date.now() - turnT) / 1000));
const timerHTML = () => (V.set.timer > 0 ? `<b class="tm" id="tm">${ar(secLeft())}</b>` : "");
const lapText = () => `الدورة ${ar(Math.min(V.rd.lap + 1, V.rd.laps))} من ${ar(V.rd.laps)}`;
function verdict() {
  const rd = V.rd, o = nameOf(rd.out);
  if (!rd.caught) return { cls: "bad", h: `${o} فلت منكم! 😎`, p: "ما اتفقتوا عليه، والدخيل ياخذ نقطتين." };
  if (rd.guessOk) return { cls: "bad", h: `${o} انكشف… بس خمّن الكلمة! 🎯`, p: "قلبها عليكم وأخذ نقطة." };
  return { cls: "good", h: `كشفتوا الدخيل: ${o} 🎉`, p: `خمّن «${esc(rd.guess)}» وغلط. نقطة لكل واحد منكم.` };
}
function votesHTML() {
  const rd = V.rd;
  return `<div class="votes">${rd.order.map((id) => `<div>${dot(id)}${nameOf(id)} <span class="dim">←</span> ${rd.votes[id] ? nameOf(rd.votes[id]) : "<span class='dim'>ما صوّت</span>"}</div>`).join("")}</div>`;
}
function scoresHTML() {
  const g = V.phase === "result" ? V.rd.gains : {};
  return `<div class="scores">${[...V.players].sort((a, b) => b.score - a.score).map((p) => `<div class="sc">${dot(p.id)}<span>${esc(p.name)}</span>${g[p.id] ? `<em>+${ar(g[p.id])}</em>` : ""}<b>${ar(p.score)}</b></div>`).join("")}</div>`;
}

// ── الرئيسية ────────────────────────────────────────────────────────────
function newCode() { const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let c = ""; for (let i = 0; i < 4; i++) c += pick(abc.split("")); return c; }
function renderHome() {
  $app.innerHTML = `<div class="home"><div class="in">
    ${LOGO}<p class="tag">الكل يرسم الكلمة… إلا واحد.</p>
    <button class="btn" data-act="mk">＋ أنشئ غرفة جديدة</button>
    <div class="dim sm">أنشئها من جوالك: أنت المنسّق وتلعب معهم.</div>
    <form class="card" data-form="code">
      <b>عندك كود غرفة؟</b>
      <input class="field code-in" name="code" maxlength="6" placeholder="الكود" autocomplete="off" autocapitalize="characters" />
      <button class="btn alt" name="as" value="p">📱 ادخل كلاعب</button>
      <button class="btn ghost" name="as" value="tv">📺 ادخل كشاشة عرض</button>
      <div class="dim sm">شاشة العرض تعرض الرسمة للكل وما تلعب — افتحها على التلفزيون أو الآيباد.</div>
    </form>
    <details class="card"><summary>طريقة اللعب</summary>${rulesHTML()}<div class="dim sm">من ${ar(MINP)} إلى ${ar(MAXP)} لاعبين · حوالي ٤ دقايق للجولة</div></details>
    <div class="dim sm">نسخة ٥</div>
  </div></div>`;
}

// ── شاشة العرض ──────────────────────────────────────────────────────────
function renderTV() {
  const fs = `<div class="fs"><button class="btn ghost sm" data-act="fs">⛶ ملء الشاشة</button>${isHost && !isTV ? `<button class="btn ghost sm" data-act="untv">↩ رجّع الجهاز لاعب</button>` : ""}</div>`;
  const rd = V.rd;
  if (V.phase === "lobby") {
    $app.innerHTML = `${fs}<div class="tvlobby"><div class="qr">${qrSvg(joinUrl())}</div><div>
      ${LOGO}<p class="tag">الكل يرسم الكلمة… إلا واحد.</p>
      <h2>امسح الباركود من جوالك وادخل</h2>
      <div class="dim">أو افتح الموقع واكتب الكود</div><div class="code">${esc(room)}</div>
      <div class="dim">اللاعبين (${ar(V.players.length)} من ${ar(MAXP)})</div>
      ${V.players.length ? chips(V.players.map((p) => p.id), { tail: (id) => (id === V.host ? " 👑" : "") }) : `<div class="dim">ننتظر أول لاعب…</div>`}
      ${V.players.length ? scoresIfAny() : ""}
    </div></div>`;
    return;
  }
  const side = {
    reveal: () => `<h2>🤫 كل واحد يشوف جواله</h2><p class="big">الفئة: <b>${rd.icon} ${esc(rd.cat)}</b></p><p class="dim">واحد منكم ما يعرف الكلمة…</p>
      ${chips(rd.order, { cls: (id) => (rd.ready.includes(id) ? "ok" : "wait"), tail: (id) => (rd.ready.includes(id) ? " ✓" : "") })}`,
    draw: () => `<div class="turn" style="--c:${colorOf(curId())}"><span class="dim">الدور على</span><b>${nameOf(curId())}</b>${timerHTML()}</div>
      <p class="big">${rd.icon} ${esc(rd.cat)} · ${lapText()}</p>
      ${chips(rd.order, { cls: (id) => (id === curId() ? "now" : "") })}<p class="dim">خط واحد لكل لاعب — ممنوع الحروف.</p>`,
    vote: () => `<h2>🗳️ مين الدخيل؟</h2><p class="big">تناقشوا وصوّتوا من جوالاتكم</p>
      ${chips(rd.order, { cls: (id) => (rd.voted.includes(id) ? "ok" : "wait"), tail: (id) => (rd.voted.includes(id) ? " ✓" : "") })}
      <p class="dim">صوّت ${ar(rd.voted.length)} من ${ar(rd.order.length)}</p>`,
    guess: () => `<h2>انكشف الدخيل: ${nameOf(rd.out)}!</h2><p class="big">له فرصة أخيرة: يخمّن الكلمة…</p>
      <div class="opts tvopts">${rd.opts.map((w) => `<span>${esc(w)}</span>`).join("")}</div>`,
    result: () => { const v = verdict(); return `<div class="verdict ${v.cls}"><h2>${v.h}</h2><p>${v.p}</p></div>
      <p class="big">الكلمة: <b class="word">${esc(rd.word)}</b>${rd.real ? ` <span class="dim">(${esc(rd.real)})</span>` : ""}</p>${votesHTML()}${scoresHTML()}<p class="dim">المنسّق يبدأ الجولة الجاية من جواله.</p>`; },
  }[V.phase]();
  $app.innerHTML = `${fs}<div class="tv"><div class="paper"><canvas id="cv"></canvas></div><div class="side">${LOGO}${side}
    <div class="tvfoot"><div class="qr">${qrSvg(joinUrl())}</div><div class="dim">كود الغرفة <b class="codes">${esc(room)}</b></div></div></div></div>`;
}
function scoresIfAny() { return V.players.some((p) => p.score) ? scoresHTML() : ""; }

// ── الجوال ──────────────────────────────────────────────────────────────
function menuHTML() {
  const org = amOrg();
  return `<div class="modal" data-act="x"><div class="card" data-act="stay">
    <b>☰ القائمة الرئيسية</b>
    <div class="plist">${V.players.map((p) => `<div class="sc">${dot(p.id)}<span>${esc(p.name)}${p.id === V.host ? " 👑" : ""}${p.id === me ? " (أنت)" : ""}</span>${org && p.id !== me ? `<button class="btn ghost sm kick" data-kick="${p.id}">${ui.armed === "kick:" + p.id ? "متأكد؟ اطرده" : "طرد"}</button>` : ""}</div>`).join("")}</div>
    ${org ? `<div class="dim sm">أنت المنسّق: تقدر تطرد أي لاعب في أي وقت. لو كان هو الدخيل تنلغي الجولة وترجعون للغرفة.</div>` : ""}
    <button class="btn ghost sm" data-act="qr-p">📱 باركود اللاعبين</button>
    <button class="btn ghost sm" data-act="qr-tv">📺 باركود شاشة العرض</button>
    <details><summary>طريقة اللعب</summary>${rulesHTML()}</details>
    ${org && V.phase !== "lobby" ? `<button class="btn ghost sm" data-act="lobby">${ui.armed === "lobby" ? "متأكد؟ تنلغي الجولة الحالية" : "إنهاء الجولة والرجوع للغرفة"}</button>` : ""}
    <a class="btn ghost sm" href="${esc(base)}">🏠 خروج للصفحة الرئيسية</a>
    <button class="btn sm" data-act="x">إغلاق</button></div></div>`;
}
function modalHTML() {
  if (!ui.modal) return "";
  if (ui.modal === "menu") return menuHTML();
  const tv = ui.modal === "tv";
  return `<div class="modal" data-act="x"><div class="card center" data-act="stay">
    <b>${tv ? "📺 باركود شاشة العرض" : "📱 باركود اللاعبين"}</b>
    <div class="qr">${qrSvg(tv ? tvUrl() : joinUrl())}</div><div class="code">${esc(room)}</div>
    <div class="dim sm">${tv ? "امسحه بكاميرا الآيباد، أو افتح الموقع على التلفزيون واكتب الكود واختر «ادخل كشاشة عرض»." : "كل لاعب يمسحه بكاميرا جواله ويكتب اسمه."}</div>
    ${tv ? `<button class="btn alt" data-act="astv">${ui.armed === "astv" ? "متأكد؟ بتطلع من اللعب وتصير شاشة عرض" : "📺 خل هذا الجهاز هو شاشة العرض"}</button>` : ""}
    <button class="btn ghost sm" data-act="x">إغلاق</button></div></div>`;
}
function renderName(full) {
  if ($app.dataset.scr === "name") { const w = $app.querySelector("#who"); if (w) w.textContent = whoText(full); return; }
  $app.dataset.scr = "name";
  $app.innerHTML = `<div class="home"><div class="in">${LOGO}
    <form class="card" data-form="name"><b>وش اسمك؟</b>
      <input class="field" name="name" maxlength="14" placeholder="اسمك" autocomplete="off" value="${esc(ls.get("dk:name") || "")}" />
      <button class="btn">${isHost ? "أنشئ الغرفة" : "ادخل الغرفة"} ${esc(room)}</button>
      <div class="dim sm" id="who">${esc(whoText(full))}</div></form>
    <button class="btn ghost" data-act="astv">📺 خل هذا الجهاز شاشة عرض فقط</button><div class="dim sm">يعرض الرسمة للكل وما يلعب${isHost ? "، وأول لاعب يدخل يصير المنسّق" : ""}.</div></div></div>`;
}
const whoText = (full) => (full ? "الغرفة مليانة (١٠ لاعبين)." : V.players.length ? `الموجودين: ${V.players.map((p) => p.name).join("، ")}` : "أول واحد يدخل هو المنسّق 👑");
function renderPhone() {
  if ((V.out || []).includes(me)) { delete $app.dataset.scr; $app.innerHTML = `<div class="home"><div class="in">${LOGO}<div class="note">المنسّق أخرجك من الغرفة.</div><a class="btn ghost" href="${esc(base)}">الصفحة الرئيسية</a></div></div>`; return; }
  if (!seated()) return renderName(V.players.length >= MAXP);
  delete $app.dataset.scr;
  const rd = V.rd, org = amOrg(), meP = player(me);
  const head = `<header><button class="menu" data-act="menu" aria-label="القائمة">☰</button>${LOGO}<span class="codes">${esc(room)}</span><span class="chip">${dot(me)}${esc(meP.name)} · ${ar(meP.score)}</span></header>`;
  const watch = rd && !inRound() ? `<div class="note">الجولة شغّالة — بتدخل معهم الجولة الجاية.</div>` : "";
  const arm = (act, label, sure) => `<button class="btn ghost sm" data-act="${act}">${ui.armed === act ? sure : label}</button>`;
  let body = "";
  if (V.phase === "lobby") {
    const st = V.set;
    const seg = (key, vals, lab) => `<div class="seg">${vals.map((v) => `<button class="${st[key] === v ? "on" : ""}" data-set="${key}" data-v="${v}">${lab(v)}</button>`).join("")}</div>`;
    body = `<div class="card"><b>اللاعبين (${ar(V.players.length)} من ${ar(MAXP)})</b>
        <div class="chips">${V.players.map((p) => `<span class="chip">${dot(p.id)}${esc(p.name)}${p.id === V.host ? " 👑" : ""}${org && p.id !== me ? `<button class="xk" data-kick="${p.id}" aria-label="إخراج">✕</button>` : ""}</span>`).join("")}</div>
        <div class="row"><button class="btn ghost sm" data-act="qr-p">📱 باركود اللاعبين</button><button class="btn ghost sm" data-act="qr-tv">📺 شاشة العرض</button></div></div>
      ${org ? `<div class="card"><b>الإعدادات</b>
        <label>عدد الدورات</label>${seg("laps", [2, 3], (v) => ar(v))}
        <label>وقت الدور</label>${seg("timer", [0, 20, 40, 60], (v) => (v ? ar(v) + " ث" : "مفتوح"))}
        <label>الفئات</label><div class="cats"><button class="${st.cats.length ? "" : "on"}" data-cat="">الكل</button>${CATS.map((c) => `<button class="${st.cats.includes(c.id) ? "on" : ""}" data-cat="${c.id}">${c.icon} ${c.name}</button>`).join("")}</div>
        <div class="cats"><button class="hide ${st.hide ? "on" : ""}" data-hide="1">❓ فئة مخفية</button></div>
        <div class="dim sm">${st.hide ? "مفعّلة: اللعبة تختار فئة من اللي فوق وما أحد يعرف وش هي — حتى الدخيل ما يدري هي حيوان ولا غيره. تنكشف مع النتيجة." : "فعّلها عشان ما أحد يعرف الفئة، والدخيل يصير بدون أي تلميح."}</div></div>
        <button class="btn" data-act="start" ${V.players.length < MINP ? "disabled" : ""}>${V.players.length < MINP ? `تحتاج ${ar(MINP)} لاعبين على الأقل` : "ابدأ اللعبة"}</button>
        ${V.players.some((p) => p.score) ? arm("reset", "تصفير النقاط", "متأكد؟") : ""}` : `<div class="note">ننتظر المنسّق يبدأ اللعبة…</div>`}
      ${scoresIfAny()}<details class="card"><summary>طريقة اللعب</summary>${rulesHTML()}</details>`;
  } else if (V.phase === "reveal") {
    const c = myCard();
    const card = !inRound() ? "" : !c ? `<div class="secret">نجهّز بطاقتك…</div>` : ui.show
      ? `<button class="secret open ${c.out ? "out" : ""}" data-act="show"><small>${rd.icon} ${esc(rd.cat)}</small>${c.out ? `<b>أنت الدخيل 🤫</b><span>${rd.hid ? "ما تعرف الكلمة ولا الفئة." : "ما تعرف الكلمة."} تابع رسمهم وارسم كأنك فاهم.</span>` : `<b>${esc(c.word)}</b><span>ارسمها بدون ما توضّحها مرّة — الدخيل يراقب.</span>`}<em>اضغط للإخفاء</em></button>`
      : `<button class="secret" data-act="show"><b>👁</b><span>اضغط وشوف بطاقتك — لا تخلي أحد يشوف جوالك</span></button>`;
    const ready = rd.ready.includes(me);
    body = `${watch}${card}
      ${inRound() ? `<button class="btn alt" data-act="ready" ${ready ? "disabled" : ""}>${ready ? "جاهز ✓" : "شفتها، جاهز"}</button>` : ""}
      ${chips(rd.order, { cls: (id) => (rd.ready.includes(id) ? "ok" : "wait"), tail: (id) => (rd.ready.includes(id) ? " ✓" : "") })}
      ${org ? `<button class="btn" data-act="go">ابدأ الرسم (${ar(rd.ready.length)} من ${ar(rd.order.length)} جاهزين)</button>` : `<div class="note">المنسّق يبدأ الرسم لما تجهزون.</div>`}`;
  } else if (V.phase === "draw") {
    const mine = myTurn(), c = myCard();
    body = `${watch}<div class="status ${mine ? "mine" : ""}" style="--c:${colorOf(curId())}">${mine ? "دورك! ارسم خط واحد ✏️" : `الدور على ${nameOf(curId())}`}${timerHTML()}</div>
      <div class="paper ${mine ? "mine" : ""}"><canvas id="cv"></canvas></div>
      <div class="dim sm center">${rd.icon} ${esc(rd.cat)} · ${lapText()}</div>
      ${chips(rd.order, { cls: (id) => (id === curId() ? "now" : "") })}
      <div class="row">${c ? `<button class="btn ghost sm" data-act="peek">${ui.peek ? (c.out ? "أنت الدخيل 🤫" : "كلمتك: " + esc(c.word)) : "👁 ذكّرني ببطاقتي"}</button>` : ""}
      ${org ? arm("skip", "تخطي الدور", "متأكد؟") : ""}</div>`;
  } else if (V.phase === "vote") {
    const voted = rd.voted.includes(me);
    body = `${watch}<div class="status">🗳️ مين الدخيل؟ تناقشوا ثم صوّتوا</div>
      <div class="paper small"><canvas id="cv"></canvas></div>
      ${!inRound() ? "" : voted ? `<div class="note ok">✓ تم تأكيد صوتك${rd.order.includes(ui.vote) ? " على " + nameOf(ui.vote) : ""} — ننتظر الباقين</div>`
        : `<div class="opts">${rd.order.filter((id) => id !== me).map((id) => `<button class="${ui.vote === id ? "on" : ""}" data-vote="${id}">${dot(id)}${nameOf(id)}</button>`).join("")}</div>
          <button class="btn alt" data-act="cvote" ${rd.order.includes(ui.vote) && ui.vote !== me ? "" : "disabled"}>${rd.order.includes(ui.vote) ? "تأكيد التصويت على " + nameOf(ui.vote) : "اختر لاعب ثم أكّد"}</button>`}
      <div class="dim sm center">أكّد ${ar(rd.voted.length)} من ${ar(rd.order.length)}</div>
      ${org ? `<div class="row">${arm("endvote", "أغلق التصويت", "متأكد؟")}${arm("more", "دورة رسم زيادة", "متأكد؟")}</div>` : ""}`;
  } else if (V.phase === "guess") {
    const iAm = rd.out === me;
    body = `<div class="status ${iAm ? "mine" : ""}">${iAm ? "انكشفت! آخر فرصة: وش الكلمة؟" : `انكشف الدخيل: ${nameOf(rd.out)}! يخمّن الكلمة الحين…`}</div>
      <div class="paper small"><canvas id="cv"></canvas></div>
      <div class="opts two">${rd.opts.map((w) => (iAm ? `<button data-guess="${esc(w)}">${esc(w)}</button>` : `<span>${esc(w)}</span>`)).join("")}</div>`;
  } else if (V.phase === "result") {
    const v = verdict();
    body = `<div class="verdict ${v.cls}"><h2>${v.h}</h2><p>${v.p}</p></div>
      <div class="card center"><span class="dim">الكلمة كانت</span><b class="word">${esc(rd.word)}</b><span class="dim sm">${rd.real ? "الفئة المخفية كانت: " + esc(rd.real) : rd.icon + " " + esc(rd.cat)}</span></div>
      <div class="paper small"><canvas id="cv"></canvas></div>
      <div class="card"><b>الأصوات</b>${votesHTML()}</div><div class="card"><b>النقاط</b>${scoresHTML()}</div>
      ${org ? `<button class="btn" data-act="again" ${V.players.length < MINP ? "disabled" : ""}>جولة جديدة</button><button class="btn ghost sm" data-act="lobby">رجوع للغرفة (الإعدادات واللاعبين)</button>` : `<div class="note">المنسّق يبدأ الجولة الجاية.</div>`}`;
  }
  $app.innerHTML = `<div class="phone">${head}${body}${modalHTML()}</div>`;
}
function render() {
  if (!room) return renderHome();
  if (drawing) { dirty = true; return; }
  dirty = false;
  if (!V) {
    $app.innerHTML = `<div class="home"><div class="in">${LOGO}<div class="dim">${ui.waited ? `ما لقينا غرفة شغّالة بالكود <b class="codes">${esc(room)}</b>. تأكد من الكود وإن جوال المنسّق مفتوح.` : "ندوّر الغرفة…"}</div>${ui.waited ? `<a class="btn ghost" href="${esc(base)}">رجوع</a>` : ""}</div></div>`;
    return;
  }
  if (tvMode) renderTV(); else renderPhone();
  paint();
}

// ── الأحداث ─────────────────────────────────────────────────────────────
function wake() { try { navigator.wakeLock?.request("screen").catch(() => {}); } catch { /* تجاهل */ } }
document.addEventListener("click", (e) => {
  const q = (s) => e.target.closest(s);
  let el;
  if ((el = q("[data-kick]"))) {
    const k = "kick:" + el.dataset.kick;
    if (ui.armed !== k) { ui.armed = k; return render(); }
    ui.armed = null; return send({ t: "kick", id: el.dataset.kick });
  }
  if ((el = q("[data-set]"))) return send({ t: "set", set: { [el.dataset.set]: Number(el.dataset.v) } });
  if ((el = q("[data-hide]"))) return send({ t: "set", set: { hide: !V.set.hide } });
  if ((el = q("[data-cat]"))) {
    const id = el.dataset.cat; let cats = [...V.set.cats];
    if (!id) cats = []; else cats = cats.includes(id) ? cats.filter((c) => c !== id) : [...cats, id];
    if (cats.length === CATS.length) cats = [];
    return send({ t: "set", set: { cats } });
  }
  if ((el = q("[data-vote]"))) { ui.vote = el.dataset.vote; return render(); }
  if ((el = q("[data-guess]"))) return send({ t: "guess", id: me, w: el.dataset.guess });
  if (!(el = q("[data-act]"))) return;
  const act = el.dataset.act;
  if (act === "stay") return;
  if (["skip", "endvote", "more", "reset", "lobby", "astv"].includes(act) && ui.armed !== act && !(act === "lobby" && V.phase === "result") && !(act === "astv" && !seated())) { ui.armed = act; return render(); }
  ui.armed = null;
  switch (act) {
    case "mk": { const c = newCode(); ls.set(`dk:host:${c}`, {}); location.href = `${base}?r=${c}`; return; }
    case "fs": wake(); (document.documentElement.requestFullscreen?.() || Promise.resolve()).catch?.(() => {}); return;
    case "menu": ui.modal = "menu"; break;
    case "astv": {
      wake(); ui.modal = null; delete $app.dataset.scr;
      if (seated()) send({ t: "leave", id: me });
      if (isHost) { ls.set(tvKey, 1); tvMode = true; break; }
      setTimeout(() => { location.href = tvUrl(); }, 350); return;
    }
    case "untv": ls.set(tvKey, 0); tvMode = false; break;
    case "cvote": send({ t: "vote", id: me, to: ui.vote }); return;
    case "lobby": ui.modal = null; send({ t: "lobby" }); return;
    case "qr-p": ui.modal = "p"; break;
    case "qr-tv": ui.modal = "tv"; break;
    case "x": ui.modal = null; break;
    case "show": ui.show = !ui.show; break;
    case "peek": ui.peek = !ui.peek; break;
    case "ready": send({ t: "ready", id: me }); return;
    default: wake(); send({ t: act }); return;
  }
  render();
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target, kind = f.dataset.form;
  if (kind === "code") {
    const code = f.code.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < 4) return toast("اكتب كود الغرفة");
    location.href = `${base}?r=${code}${e.submitter?.value === "tv" ? "&tv=1" : ""}`;
  } else if (kind === "name") {
    const name = f.name.value.trim();
    if (!name) return toast("اكتب اسمك");
    ls.set("dk:name", name); wake();
    send({ t: "join", id: me, name });
  }
});
window.addEventListener("resize", paint);
setInterval(() => {
  const tm = document.getElementById("tm");
  if (tm && V?.phase === "draw") tm.textContent = ar(secLeft());
  if (isHost && online) pub(`${T}/hb`, { t: 1 }, false, 0);
  netUI();
}, 1000);

// ── التشغيل ─────────────────────────────────────────────────────────────
if (room) {
  if (isHost) {
    const saved = ls.get(hostKey);
    S = saved?.S || { v: 0, room, host: me, phase: "lobby", players: [], set: { laps: 2, timer: 40, cats: [] }, rd: null };
    H = saved?.H || { used: [] };
    if (S.rd && S.rd.turn == null) { S.rd = null; S.phase = "lobby"; }
    if (S.rd && H.out) P = { r: S.rd.id, out: H.out === me, word: H.out === me ? null : H.word };
  }
  render();
  connect();
  if (isHost) emit();
  setTimeout(() => { ui.waited = true; if (!V) render(); }, 7000);
} else render();
