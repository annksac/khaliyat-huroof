/* global qrcode, mqtt */
/* أبجد — تحدي الحروف + بنك الأسئلة.
   وضعين: شاشة واحدة، أو جوال تحكم + شاشة عرض (تترابط بالباركود عبر وسيط MQTT عام، بدون تسجيل دخول).
   جوال التحكم هو اللي يملك حالة اللعبة، وشاشة العرض تتفرج فقط ولا تشوف الجواب إلا إذا كشفه المقدّم. */
import { Q, CATS, TYPES } from "./questions.js?v=1";

const qs = new URLSearchParams(location.search);
const BROKER = qs.get("broker") || "wss://broker.emqx.io:8084/mqtt";
const room = (qs.get("r") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
const isTV = Boolean(room) && qs.get("tv") === "1";
const isCtl = Boolean(room) && !isTV;
const base = location.origin + location.pathname;
const T = `abjad1/${room}`;
const ctlUrl = (c = room) => `${base}?r=${c}`;
const tvUrl = (c = room) => `${base}?r=${c}&tv=1`;

const LETTERS = ["أ", "ب", "ت", "ث", "ج", "ح", "خ", "د", "ذ", "ر", "ز", "س", "ش", "ص", "ض", "ط", "ظ", "ع", "غ", "ف", "ق", "ك", "ل", "م", "ن", "ه", "و", "ي"];
const BY = {}; Q.forEach((q, i) => (BY[q[0]] ||= []).push(i));
const SIZES = [[5, "أقل", "٢٥ خلية"], [7, "أكثر", "٤٩ خلية"]];
const TIMERS = [[15, "١٥ ثانية"], [30, "٣٠ ثانية"], [45, "٤٥ ثانية"], [60, "دقيقة"], [0, "بدون وقت"]];

const $app = document.getElementById("app"), $toast = document.getElementById("toast"), $net = document.getElementById("net");
const ls = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* */ } },
};
const rnd = () => { try { return crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296; } catch { return Math.random(); } };
const rid = () => Math.random().toString(36).slice(2, 8);
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ar = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
const norm = (s) => String(s).replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase();
function toast(t) { $toast.textContent = t; $toast.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove("on"), 2300); }
function qrSvg(text) {
  try { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ scalable: true, margin: 1 }); }
  catch { return `<div style="direction:ltr;word-break:break-all;padding:1em">${esc(text)}</div>`; }
}
function newCode() { const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let c = ""; for (let i = 0; i < 4; i++) c += abc[Math.floor(rnd() * abc.length)]; return c; }

// ── الصوت ───────────────────────────────────────────────────────────────
let AC, muted = ls.get("abjad:mute") === 1;
function beep(f = 660, d = 0.35) {
  if (muted) return;
  try { AC ??= new AudioContext(); const o = AC.createOscillator(), g = AC.createGain(); o.connect(g); g.connect(AC.destination); o.frequency.value = f; g.gain.value = 0.08; g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + d); o.start(); o.stop(AC.currentTime + d); } catch { /* */ }
}

// ── حالة اللعبة (على جهاز التحكم أو الشاشة الواحدة) ───────────────────────────
const KEY = isCtl ? `abjad:host:${room}` : "abjad:local";
let S = isTV ? null : ls.get(KEY);
let V = null;            // نسخة العرض (على شاشة العرض)
let clockOff = 0;        // فرق الساعة بين الجوال والشاشة
let ui = { cellMenu: null, names: false, link: false, bank: { L: "", cat: -1, type: -1, q: "", hide: false, limit: 50 } };
const used = new Set(ls.get("abjad:used") || []);

function prefs() { return { size: 5, timer: 30, cats: [0, 1, 2, 3, 4], first: 0, names: ["الصقور", "النمور"], ...(ls.get("abjad:prefs") || {}) }; }
function makeLetters(n) {
  const k = n * n;
  if (k <= LETTERS.length) return shuffle(LETTERS).slice(0, k);
  return shuffle([...LETTERS, ...shuffle(LETTERS).slice(0, k - LETTERS.length)]);
}
function newGame(p) {
  ls.set("abjad:prefs", p);
  S = { v: 1, id: rid(), size: p.size, names: p.names, timer: p.timer, cats: p.cats, letters: makeLetters(p.size), owner: Array(p.size * p.size).fill(0), turn: p.first, cur: null, win: null, score: [0, 0], round: 1, hist: [] };
  commit();
}
function pickQ(cell, not = -1) {
  const L = S.letters[cell];
  let pool = BY[L].filter((i) => S.cats.includes(Q[i][3]));
  if (!pool.length) pool = BY[L];
  let free = pool.filter((i) => !used.has(Q[i][5]) && i !== not);
  if (!free.length) { pool.forEach((i) => used.delete(Q[i][5])); free = pool.filter((i) => i !== not); }
  const qi = free[Math.floor(rnd() * free.length)];
  used.add(Q[qi][5]); ls.set("abjad:used", [...used]);
  return qi;
}
function snap() { S.hist.push({ owner: [...S.owner], turn: S.turn, win: S.win, score: [...S.score] }); if (S.hist.length > 60) S.hist.shift(); }

function nbrs(i, N) {
  const r = Math.floor(i / N), c = i % N, odd = r % 2 === 1;
  const d = odd ? [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, 0], [1, 1]] : [[0, -1], [0, 1], [-1, -1], [-1, 0], [1, -1], [1, 0]];
  return d.map(([dr, dc]) => [r + dr, c + dc]).filter(([a, b]) => a >= 0 && b >= 0 && a < N && b < N).map(([a, b]) => a * N + b);
}
// الأزرق (0) يوصل الأعلى بالأسفل، الأخضر (1) يوصل اليمين باليسار
function findPath(team) {
  const N = S.size, own = team + 1, par = new Map(), q = [];
  const isStart = (i) => (team === 0 ? Math.floor(i / N) === 0 : i % N === N - 1);
  const isEnd = (i) => (team === 0 ? Math.floor(i / N) === N - 1 : i % N === 0);
  S.owner.forEach((o, i) => { if (o === own && isStart(i)) { par.set(i, -1); q.push(i); } });
  while (q.length) {
    const i = q.shift();
    if (isEnd(i)) { const p = []; for (let x = i; x !== -1; x = par.get(x)) p.push(x); return p; }
    for (const j of nbrs(i, N)) if (S.owner[j] === own && !par.has(j)) { par.set(j, i); q.push(j); }
  }
  return null;
}
function checkWin() {
  if (S.win) return;
  for (const t of [0, 1]) { const p = findPath(t); if (p) { S.win = { team: t, path: p }; S.score[t]++; S.turn = 1 - t; return; } }
}

const act = {
  open(i) { if (S.win || S.owner[i]) return; S.cur = { cell: i, qi: pickQ(i), rev: false, t0: Date.now(), dur: S.timer, by: S.turn }; },
  other() { if (!S.cur) return; S.cur.qi = pickQ(S.cur.cell, S.cur.qi); S.cur.rev = false; S.cur.t0 = Date.now(); },
  reveal() { if (S.cur) S.cur.rev = !S.cur.rev; },
  retime() { if (S.cur) S.cur.t0 = Date.now(); },
  close() { S.cur = null; },
  decide(t) { // t: 0 أزرق، 1 أخضر، -1 لا أحد
    if (!S.cur) return;
    snap();
    if (t >= 0) { S.owner[S.cur.cell] = t + 1; S.turn = t; } else S.turn = 1 - S.turn;
    S.cur = null; checkWin();
    if (S.win) beep(880, 0.6); else beep(t >= 0 ? 740 : 330);
  },
  setCell(i, o) { snap(); S.owner[i] = o; S.win = null; checkWin(); ui.cellMenu = null; },
  undo() { const h = S.hist.pop(); if (!h) return toast("ما فيه شي ترجع له"); Object.assign(S, h); S.cur = null; },
  turn(t) { S.turn = t; },
  score(t, d) { S.score[t] = Math.max(0, S.score[t] + d); },
  round() { S.letters = makeLetters(S.size); S.owner = S.owner.map(() => 0); S.cur = null; S.win = null; S.hist = []; S.round++; },
  names(a, b) { S.names = [a || S.names[0], b || S.names[1]]; const p = prefs(); p.names = S.names; ls.set("abjad:prefs", p); },
};
function run(name, ...a) { act[name](...a); commit(); }
function commit() { if (S) ls.set(KEY, S); publish(); render(); }

// ── الشبكة (جوال التحكم ↔ شاشة العرض) ───────────────────────────────────────
let mq = null, online = false, tvSeen = 0, hostSeen = 0;
function view() {
  if (!S) return null;
  const c = S.cur;
  return { v: 1, id: S.id, ts: Date.now(), size: S.size, names: S.names, letters: S.letters, owner: S.owner, turn: S.turn, score: S.score, round: S.round, win: S.win,
    cur: c && { cell: c.cell, L: S.letters[c.cell], q: Q[c.qi][1], cat: CATS[Q[c.qi][3]], a: c.rev ? Q[c.qi][2] : null, t0: c.t0, dur: c.dur, by: c.by } };
}
function pub(k, obj, retain) { if (mq?.connected) mq.publish(`${T}/${k}`, JSON.stringify(obj), { qos: 1, retain: Boolean(retain) }); }
function publish() { if (isCtl && S) pub("s", view(), true); }
function connect() {
  if (!room || typeof mqtt === "undefined") return;
  mq = mqtt.connect(BROKER, { clientId: "ab_" + rid() + rid(), keepalive: 30, reconnectPeriod: 1500, connectTimeout: 10000, clean: true });
  mq.on("connect", () => {
    online = true;
    if (isCtl) { mq.subscribe(`${T}/a`, { qos: 1 }); publish(); }
    else { mq.subscribe([`${T}/s`, `${T}/hb`], { qos: 1 }); pub("a", { t: "hello" }); }
    netUI(); render();
  });
  mq.on("close", () => { online = false; netUI(); });
  mq.on("message", (topic, buf, pkt) => {
    let m; try { m = JSON.parse(buf.toString()); } catch { return; }
    const k = topic.slice(T.length + 1);
    if (isCtl) { if (k === "a") { const first = Date.now() - tvSeen > 25000; tvSeen = Date.now(); if (first) { publish(); render(); } } return; }
    hostSeen = Date.now();
    if (k === "hb" && m.t) clockOff = Date.now() - m.t;
    if (k === "s" && m?.reset) { V = null; render(); }
    if (k === "s" && m && m.letters) {
      if (m.ts && !pkt?.retain) clockOff = Date.now() - m.ts;
      const wasWin = V?.win, prevCur = V?.cur?.t0;
      V = m;
      if (m.win && !wasWin) { confetti(); beep(880, 0.6); }
      if (m.cur && m.cur.t0 !== prevCur) timeUpFor = null;
      render();
    }
    netUI();
  });
  setInterval(() => {
    if (isCtl) pub("hb", { t: Date.now() });
    else pub("a", { t: "hello" });
    netUI();
    if (isCtl && !ui.cellMenu && document.activeElement?.tagName !== "INPUT") render();
  }, 8000);
}
function netUI() {
  const hostGone = isTV && V && Date.now() - hostSeen > 30000;
  $net.textContent = room && !online ? "ما فيه اتصال بالإنترنت… نحاول" : hostGone ? "جوال التحكم مو متصل — الشاشة تنتظره" : "";
  $net.className = $net.textContent ? "on" : "";
}

// ── الرسم ───────────────────────────────────────────────────────────────
const NAV = (title, tools = "") => `<header><nav class="wrap"><a class="logo" href="${base}">أبجد<span>✦</span></a>${title ? `<div class="navtitle">${title}</div>` : ""}<div class="tools">${tools}</div></nav></header>`;
const toolBtns = (extra = "") => `${extra}<button data-a="mute" title="الصوت">${muted ? "🔇" : "🔊"}</button><button data-a="full" title="ملء الشاشة">⛶</button><button data-a="home" title="الرئيسية">⌂</button>`;

function hexPts(cx, cy, r) { const p = []; for (let k = 0; k < 6; k++) { const a = (Math.PI / 180) * (60 * k - 90); p.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`); } return p.join(" "); }
function boardSVG(B, mode) { // mode: "tap" يقدر يضغط، "view" عرض فقط
  const N = B.size, r = 50, w = Math.sqrt(3) * r, W = N * w + w / 2, H = 2 * r + (N - 1) * 1.5 * r;
  const route = new Set(B.win?.path || []), cur = B.cur?.cell;
  let s = `<svg viewBox="-2 -2 ${(W + 4).toFixed(1)} ${H + 4}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="لوحة الحروف">`;
  for (let i = 0; i < N * N; i++) {
    const row = Math.floor(i / N), col = i % N, cx = w / 2 + col * w + (row % 2 ? w / 2 : 0), cy = r + row * 1.5 * r;
    const cls = `hx o${B.owner[i]}${route.has(i) ? " route" : ""}${i === cur ? " cur" : ""}${mode === "tap" ? " tap" : ""}`;
    s += `<g class="${cls}" data-cell="${i}"><polygon class="rim" points="${hexPts(cx, cy, r * 0.99)}"/><polygon class="in" points="${hexPts(cx, cy, r * 0.93)}"/><text x="${cx.toFixed(1)}" y="${(cy + 3).toFixed(1)}">${B.letters[i]}</text></g>`;
  }
  return `${s}</svg>`;
}
const ratio = (N) => { const w = Math.sqrt(3) * 50; return ((N * w + w / 2 + 4) / (100 + (N - 1) * 75 + 4)).toFixed(3); };
function teamCard(B, t, tag = "div", extra = "") {
  const dir = t === 0 ? "⇅ من أعلى لأسفل" : "⇆ من اليمين لليسار";
  const attrs = tag === "button" ? ` data-a="turn" data-t="${t}"` : "";
  return `<${tag} class="team team${t + 1}${B.turn === t && !B.win ? " current" : ""}"${attrs}><strong>${esc(B.names[t])}</strong><b>${ar(B.score[t])}</b><span>${dir}</span>${extra}</${tag}>`;
}
function headline(B) {
  if (B.win) return `<div class="win">🏆 فاز <em class="${B.win.team ? "g" : ""}">${esc(B.names[B.win.team])}</em>!</div><small>الجولة ${ar(B.round)}</small>`;
  return `<h2>دور <em class="${B.turn ? "g" : ""}">${esc(B.names[B.turn])}</em></h2><small>${B.cur ? "سؤال حرف " + B.cur.L : "اختر حرفًا من اللوحة"} · الجولة ${ar(B.round)}</small>`;
}
function field(B, mode, tapTeams = false) {
  return `<div class="field">${teamCard(B, 0, tapTeams ? "button" : "div")}<div class="frame" style="--ar:${ratio(B.size)}">${boardSVG(B, mode)}</div>${teamCard(B, 1, tapTeams ? "button" : "div")}</div>`;
}
function timerHtml(c) {
  if (!c || !c.dur) return "";
  return `<span class="time" data-timer>⏱ ${ar(c.dur)}</span>`;
}
function barHtml(c) { return c && c.dur ? `<div class="bar"><i data-bar style="width:100%"></i></div>` : ""; }
function qhead(B, c, team) {
  return `<div class="qhead"><span class="lt${team ? " g" : ""}">${esc(c.L)}</span><span>${esc(B.names[team])}<br><span class="cat">${esc(c.cat)}</span></span>${timerHtml(c)}</div>`;
}

// عرض مكان السؤال الحالي كمعلومات عامة (للشاشة الواحدة وجوال التحكم)
function curInfo() { const c = S.cur; return c && { ...c, L: S.letters[c.cell], q: Q[c.qi][1], a: Q[c.qi][2], cat: CATS[Q[c.qi][3]] }; }
function boardView() { const c = curInfo(); return { ...S, cur: c }; }

// ── الصفحات ─────────────────────────────────────────────────────────────
function pageHome() {
  const p = prefs();
  return `${NAV(`<div class="links"><a href="#setup">تحدي الحروف</a><a href="#screens">جوال + شاشة عرض</a><a href="#bank">بنك الأسئلة</a></div>`, "")}
  <section class="hero"><div class="wrap intro">
    <article>
      <div class="eyebrow"><span></span>أسئلة الحروف</div>
      <h1>من الألف <em>إلى الياء</em></h1>
      <p>اجمع أهلك وأصدقاءك في تحدي الحروف — على شاشة واحدة، أو بجوالك كجهاز تحكم وشاشة عرض تشوفها الجماعة.</p>
      <div class="actions"><a class="btn green" href="#setup">▶ ابدأ على شاشة واحدة</a><a class="btn ghost" href="#screens">📱 جوال + شاشة عرض</a></div>
      <div class="facts"><span>📖 ${ar(Q.length.toLocaleString("en"))} سؤالًا</span><i></i><span>⬡ ٢٨ حرفًا</span><i></i><span>٥ فئات</span></div>
    </article>
    <div class="cover">${["أ", "ب", "ج", "د"].map((l, i) => `<a href="#setup" class="tile t${i}" tabindex="-1">${l}</a>`).join("")}</div>
  </div></section>
  <section class="sec wrap">
    <h2>اختر طريقتك</h2>
    <div class="choices">
      <a class="choice" href="#setup"><span class="ic">⬡</span><h3>شاشة واحدة</h3><p>اللوحة والأسئلة على نفس الجهاز، والمقدّم يكشف الجواب ويحكم.</p></a>
      <a class="choice" href="#screens"><span class="ic">📱</span><h3>جوال تحكم + شاشة عرض</h3><p>اللابتوب أو الآيباد يعرض اللوحة، وجوالك يشوف السؤال والجواب ويتحكم بكل شي.</p><span class="tag">بالباركود</span></a>
      <a class="choice" href="#bank"><span class="ic">📚</span><h3>بنك الأسئلة</h3><p>تصفّح ${ar("1680")} سؤالًا وجوابًا حسب الحرف والفئة، مع البحث والتحميل.</p></a>
    </div>
    ${S && !S.win && S.owner.some(Boolean) ? `<div class="center" style="margin-top:22px"><a class="btn line" href="#board">↩ كمّل اللعبة اللي كانت شغالة</a></div>` : ""}
  </section>
  <section class="sec wrap" style="padding-top:0">
    <h2>كيف تلعب تحدّي الحروف؟</h2>
    <div class="steps">
      <div><b>١</b><article><h3>قسّموا الفرق</h3><p>الأزرق (${esc(p.names[0])}) يوصل أعلى اللوحة بأسفلها، والأخضر (${esc(p.names[1])}) يوصل اليمين باليسار.</p></article></div>
      <div><b>٢</b><article><h3>اختاروا حرفًا</h3><p>يختار الفريق حرفًا ويجاوب عن سؤال تبدأ إجابته بهذا الحرف.</p></article></div>
      <div><b>٣</b><article><h3>أكملوا المسار</h3><p>الجواب الصح يلوّن الخلية بلون الفريق، وأول فريق يوصل بين طرفيه يفوز بالجولة.</p></article></div>
    </div>
  </section>
  ${FOOT}`;
}
const FOOT = `<footer><div class="wrap"><span>أسئلة «أبجد» أُعدّت ابتغاء الأجر وعموم النفع، ومسموح نشرها ومشاركتها مجانًا للأغراض غير التجارية. لا تنسوا صاحبها من دعائكم 🤍</span><span><a href="#bank">بنك الأسئلة</a> · <a href="https://abjad-huruf.muj758.chatgpt.site" target="_blank" rel="noopener">الموقع الأصلي</a></span></div></footer>`;

function setupForm(remote) {
  const p = prefs();
  const seg = (name, list, val) => `<div class="seg">${list.map(([v, a, b]) => `<label><input type="radio" name="${name}" value="${v}"${+val === +v ? " checked" : ""}>${a}${b ? `<small>${b}</small>` : ""}</label>`).join("")}</div>`;
  return `<form id="setup" class="form">
    <div class="pair"><label style="color:var(--blue)">الفريق الأزرق<input name="n0" value="${esc(p.names[0])}" maxlength="20"></label><label style="color:#506700">الفريق الأخضر<input name="n1" value="${esc(p.names[1])}" maxlength="20"></label></div>
    <div class="fld"><b>عدد الخلايا</b>${seg("size", SIZES, p.size)}</div>
    <label>وقت السؤال<select name="timer">${TIMERS.map(([v, l]) => `<option value="${v}"${+p.timer === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>
    <div class="fld"><b>الفئات</b><div class="chips">${CATS.map((c, i) => `<label><input type="checkbox" name="cat" value="${i}"${p.cats.includes(i) ? " checked" : ""}>${c}</label>`).join("")}</div></div>
    <label>يبدأ اللعب<select name="first"><option value="0"${p.first === 0 ? " selected" : ""}>الفريق الأزرق</option><option value="1"${p.first === 1 ? " selected" : ""}>الفريق الأخضر</option></select></label>
    <button class="btn wide">ابدأ اللعب ←</button>
    ${remote ? "" : `<p class="note" style="text-align:center">تبي جوالك يتحكم واللوحة على شاشة ثانية؟ <a href="#screens" style="color:var(--blue);text-decoration:underline">جوال + شاشة عرض</a></p>`}
  </form>`;
}
function pageSetup() {
  return `<div class="page">${NAV("تحدّي الحروف", toolBtns())}<div class="card"><h2>إعداد التحدي</h2><p class="sub">فريقان وحَكَم على شاشة واحدة</p>${setupForm(false)}</div></div>`;
}
function pageScreens() {
  return `<div class="page">${NAV("جوال + شاشة عرض", toolBtns())}<div class="card">
    <h2>جوال تحكم + شاشة عرض</h2><p class="sub">الشاشة تعرض اللوحة للجميع، وجوالك يشوف السؤال والجواب ويتحكم</p>
    <div class="form">
      <button class="btn wide" data-a="mkTV">🖥️ هذا الجهاز شاشة عرض <small style="font-weight:400">(لابتوب / آيباد / شاشة)</small></button>
      <p class="note" style="text-align:center;margin-top:-8px">يطلع لك باركود، امسحه بكاميرا جوالك ويصير جوالك جهاز التحكم.</p>
      <button class="btn green wide" data-a="mkCtl">📱 هذا الجهاز جوال التحكم</button>
      <p class="note" style="text-align:center;margin-top:-8px">يعطيك رمز وباركود تفتحه على الشاشة الثانية.</p>
      <div class="or">عندك رمز غرفة؟</div>
      <form id="join" class="form"><input class="codein" name="code" placeholder="ABCD" maxlength="6" autocomplete="off" autocapitalize="characters">
        <div class="pair"><button class="btn line" name="as" value="tv">افتح كشاشة عرض</button><button class="btn line" name="as" value="ctl">افتح كجوال تحكم</button></div></form>
    </div></div></div>`;
}

// شاشة واحدة
function pageLocal() {
  if (!S) { location.hash = "#setup"; return ""; }
  const B = boardView(), c = B.cur;
  let modal = "";
  if (c) {
    modal = `<div class="modal"><div class="qbox">
      ${qhead(B, c, c.by)}${barHtml(c)}
      <div class="qtext">${esc(c.q)}</div>
      <div data-timeup></div>
      ${c.rev ? `<div class="sol"><small>الجواب</small>${esc(c.a)}</div>
        <div class="dec"><button class="btn" data-a="decide" data-t="0">✔ ${esc(B.names[0])}</button><button class="btn green" data-a="decide" data-t="1">✔ ${esc(B.names[1])}</button><button class="btn red" data-a="decide" data-t="-1">✗ ولا أحد</button></div>`
        : `<button class="btn wide" data-a="reveal">👁 كشف الإجابة</button>`}
      <div class="row"><button class="linkbtn" data-a="other">⟳ سؤال ثاني لنفس الحرف</button>${c.dur ? `<button class="linkbtn" data-a="retime">⏱ أعد الوقت</button>` : ""}<button class="linkbtn" data-a="close">إغلاق بدون حكم</button></div>
    </div></div>`;
  }
  return `<div class="game">${NAV("تحدّي الحروف", toolBtns(`<button data-a="undo" title="تراجع">↶</button>`))}
    <div class="arena">${headline(B)}${field(B, B.win ? "view" : "tap", true)}
    <div class="center">${B.win ? `<button class="btn green" data-a="round">جولة جديدة ←</button>` : ""}<button class="linkbtn" data-a="undo">↶ تراجع عن آخر حكم</button><button class="linkbtn" data-a="editNames">✎ الأسماء والنقاط</button><a class="linkbtn" href="#setup">⚙ لعبة جديدة</a></div>
    ${ui.names ? namesPanel() : ""}
    </div>${modal}${cellMenu()}</div>`;
}
function namesPanel() {
  return `<div class="panel" style="margin-top:12px"><form id="names" class="form">
    <div class="pair"><label style="color:var(--blue)">اسم الأزرق<input name="n0" value="${esc(S.names[0])}" maxlength="20"></label><label style="color:#506700">اسم الأخضر<input name="n1" value="${esc(S.names[1])}" maxlength="20"></label></div>
    <div class="pair">${[0, 1].map((t) => `<div class="row" style="align-items:center"><button type="button" class="btn line sm" data-a="score" data-t="${t}" data-d="-1">−</button><b style="font-size:24px;min-width:40px">${ar(S.score[t])}</b><button type="button" class="btn line sm" data-a="score" data-t="${t}" data-d="1">+</button></div>`).join("")}</div>
    <p class="note" style="margin-top:-6px">النقاط = عدد الجولات اللي فاز فيها كل فريق، وتقدر تعدّلها بيدك. ولتغيير لون أي خلية اضغط عليها.</p>
    <button class="btn sm">حفظ</button></form></div>`;
}
function cellMenu() {
  if (ui.cellMenu == null) return "";
  const i = ui.cellMenu;
  return `<div class="modal" data-a="menuClose"><div class="qbox" style="width:min(92vw,440px)" data-stop>
    <h3 style="font-size:26px">خلية «${esc(S.letters[i])}»</h3><p class="note">غيّر لونها بيدك</p>
    <div class="form"><button class="btn" data-a="setCell" data-i="${i}" data-o="1">للأزرق — ${esc(S.names[0])}</button><button class="btn green" data-a="setCell" data-i="${i}" data-o="2">للأخضر — ${esc(S.names[1])}</button><button class="btn line" data-a="setCell" data-i="${i}" data-o="0">فاضية</button>${!S.owner[i] && !S.win ? `<button class="btn line" data-a="openCell" data-i="${i}">اعرض سؤال لهذا الحرف</button>` : ""}<button class="linkbtn" data-a="menuClose">إلغاء</button></div>
  </div></div>`;
}

// جوال التحكم
function pageCtl() {
  const tvOk = Date.now() - tvSeen < 25000;
  const st = `<span class="status${tvOk ? " ok" : ""}"><i></i>${tvOk ? "شاشة العرض متصلة" : "شاشة العرض مو متصلة"}</span>`;
  const linkBtn = `<button data-a="link" title="ربط شاشة العرض">⧉</button>`;
  if (!S) {
    return `<div class="page ctl">${NAV("جوال التحكم", toolBtns(linkBtn))}<div class="card"><h2>إعداد التحدي</h2><p class="sub">غرفة <b dir="ltr">${room}</b> · ${st}</p>${setupForm(true)}</div>${ui.link ? linkModal() : ""}</div>`;
  }
  const B = boardView(), c = B.cur;
  let panel;
  if (c) {
    panel = `<div class="panel">${qhead(B, c, c.by)}${barHtml(c)}
      <div class="qtext">${esc(c.q)}</div>
      <div class="sol"><small>الجواب — يظهر لك بس${c.rev ? " (مكشوف على الشاشة)" : ""}</small>${esc(c.a)}</div>
      <div data-timeup></div>
      <div class="dec"><button class="btn" data-a="decide" data-t="0">✔ ${esc(B.names[0])}</button><button class="btn green" data-a="decide" data-t="1">✔ ${esc(B.names[1])}</button><button class="btn red" data-a="decide" data-t="-1">✗ ولا أحد</button></div>
      <div class="row"><button class="btn line sm" data-a="reveal">${c.rev ? "🙈 أخفِ الجواب عن الشاشة" : "👁 اكشف الجواب على الشاشة"}</button><button class="btn line sm" data-a="other">⟳ سؤال ثاني</button>${c.dur ? `<button class="btn line sm" data-a="retime">⏱ أعد الوقت</button>` : ""}<button class="linkbtn" data-a="close">إلغاء</button></div>
    </div>`;
  } else {
    panel = `<div class="panel">${B.win ? `<div class="win" style="font-size:28px">🏆 فاز ${esc(B.names[B.win.team])}!</div><button class="btn green wide" data-a="round">جولة جديدة ←</button>` : `<b>دور ${esc(B.names[B.turn])} — اضغط الحرف اللي يختارونه</b><p class="note">اضغط على بطاقة الفريق لتغيير الدور، وعلى أي خلية ملوّنة لتغيير لونها.</p>`}</div>`;
  }
  return `<div class="game ctl">${NAV("جوال التحكم", toolBtns(linkBtn))}
    <div class="arena" style="padding-top:10px"><div class="row" style="align-items:center">${st}<span class="note">· غرفة <b dir="ltr">${room}</b> · الجولة ${ar(B.round)}</span></div>
    ${field(B, "tap", true)}${panel}
    <div class="center"><button class="linkbtn" data-a="undo">↶ تراجع</button><button class="linkbtn" data-a="editNames">✎ الأسماء والنقاط</button><button class="linkbtn" data-a="round">⟳ جولة جديدة</button><button class="linkbtn" data-a="newGame">⚙ لعبة جديدة</button><button class="linkbtn" data-a="link">⧉ ربط الشاشة</button></div>
    ${ui.names ? namesPanel() : ""}</div>${cellMenu()}${ui.link ? linkModal() : ""}</div>`;
}
function linkModal() {
  return `<div class="modal" data-a="linkClose"><div class="qbox" style="width:min(92vw,520px)" data-stop>
    <h3 style="font-size:24px">اربط شاشة العرض</h3>
    <p class="note">على اللابتوب أو الآيباد افتح هذا الرابط، أو امسح الباركود:</p>
    <div class="qr" style="margin:auto;width:min(64vw,260px)">${qrSvg(tvUrl())}</div>
    <p style="direction:ltr;font-size:14px;word-break:break-all">${esc(tvUrl())}</p>
    <p class="note">أو افتح الموقع ← «جوال + شاشة عرض» ← اكتب الرمز:</p><div><span class="bigcode">${room}</span></div>
    <button class="btn line" data-a="copyTV">نسخ الرابط</button><button class="linkbtn" data-a="linkClose">إغلاق</button>
  </div></div>`;
}

// شاشة العرض
function pageTV() {
  document.body.classList.add("tv");
  if (!V) {
    return `<div class="game">${NAV("تحدّي الحروف", toolBtns())}
      <div class="qrwrap"><div class="qr">${qrSvg(ctlUrl())}</div><div>
        <h2>امسح الباركود بجوالك</h2>
        <p>افتح كاميرا الجوال ووجّهها على الباركود، وجوالك يصير <b>جهاز التحكم</b>: تشوف فيه الأسئلة والأجوبة وتحدد مين جاوب، وهذي الشاشة تعرض اللوحة للجميع.</p>
        <p>أو من الجوال: افتح الموقع ← «جوال + شاشة عرض» ← اكتب الرمز</p><span class="bigcode">${room}</span>
        <p class="status${online ? " ok" : ""}" style="margin-top:14px"><i></i>${online ? "جاهزة — بانتظار جوال التحكم" : "جاري الاتصال…"}</p>
      </div></div></div>`;
  }
  const B = V, c = B.cur;
  const modal = c ? `<div class="modal"><div class="qbox">${qhead(B, c, c.by)}${barHtml(c)}<div class="qtext">${esc(c.q)}</div><div data-timeup></div>${c.a ? `<div class="sol"><small>الجواب</small>${esc(c.a)}</div>` : ""}</div></div>` : "";
  return `<div class="game">${NAV("تحدّي الحروف", toolBtns())}<div class="arena">${headline(B)}${field(B, "view")}</div>${modal}<div class="roomtag">${room}</div></div>`;
}

// بنك الأسئلة
function bankList() {
  const f = ui.bank, nq = norm(f.q.trim());
  const rows = Q.filter((q) => (!f.L || q[0] === f.L) && (f.cat < 0 || q[3] === f.cat) && (f.type < 0 || q[4] === f.type) && (!nq || norm(q[1] + " " + q[2]).includes(nq)));
  const shown = rows.slice(0, f.limit);
  return `<p class="count">${ar(rows.length)} سؤال${rows.length > shown.length ? ` — يظهر أول ${ar(shown.length)}` : ""}</p>
    <div class="qlist">${shown.map((q) => `<div class="qi"><span class="lt">${q[0]}</span><div class="q">${esc(q[1])}</div><div class="a${f.hide ? " hid" : ""}" data-a="unhide">${esc(q[2])}</div><div class="meta">${CATS[q[3]]} · ${TYPES[q[4]]} · ${q[5]}</div></div>`).join("")}</div>
    ${rows.length > shown.length ? `<div class="center" style="margin-top:16px"><button class="btn line" data-a="more">عرض المزيد</button></div>` : ""}`;
}
function pageBank() {
  const f = ui.bank;
  return `<div class="page">${NAV("بنك الأسئلة", toolBtns())}<div class="bank">
    <h1>بنك الأسئلة</h1>
    <p class="lead">${ar("1680")} سؤالًا وجوابًا موزّعة على حروف الهجاء، تقدر تتصفحها أو تحمّلها وتجهّز منها مسابقتك.</p>
    <div class="letters"><button data-a="bL" data-l="" class="${f.L ? "" : "on"}">الكل</button>${LETTERS.map((l) => `<button data-a="bL" data-l="${l}" class="${f.L === l ? "on" : ""}">${l}</button>`).join("")}</div>
    <div class="filters">
      <input id="bq" type="search" placeholder="ابحث في الأسئلة والأجوبة…" value="${esc(f.q)}">
      <select id="bcat"><option value="-1">كل الفئات</option>${CATS.map((c, i) => `<option value="${i}"${f.cat === i ? " selected" : ""}>${c}</option>`).join("")}</select>
      <select id="btype"><option value="-1">كل الأنواع</option>${TYPES.map((c, i) => `<option value="${i}"${f.type === i ? " selected" : ""}>${c}</option>`).join("")}</select>
      <div class="chips"><label><input type="checkbox" id="bhide"${f.hide ? " checked" : ""}>إخفاء الأجوبة</label></div>
    </div>
    <div id="blist">${bankList()}</div>
    <h2 style="margin-top:36px;font-size:28px">تحميل الأسئلة</h2>
    <div class="dl"><a class="btn line sm" href="Abjad-Questions.json" download>JSON ↓</a><a class="btn line sm" href="Abjad-Questions.csv" download>CSV (إكسل) ↓</a></div>
    <p class="note">يمكن استخدام الأسئلة ومشاركتها مجانًا للأغراض غير التجارية. أُعدّت قبل نحو عشرين عامًا، فراجع المعلومات اللي ممكن تتغيّر مع الوقت.</p>
  </div>${FOOT}</div>`;
}

// ── التوجيه والتحديث ────────────────────────────────────────────────────────
function render() {
  let html;
  if (isTV) html = pageTV();
  else if (isCtl) html = pageCtl();
  else {
    const h = location.hash;
    html = h === "#bank" ? pageBank() : h === "#setup" ? pageSetup() : h === "#screens" ? pageScreens() : h === "#board" ? pageLocal() : pageHome();
  }
  if (!html) return;
  const y = scrollY;
  $app.innerHTML = html;
  if (isCtl) scrollTo(0, y);
  tick();
}
let timeUpFor = null;
function tick() {
  const c = isTV ? V?.cur : S?.cur;
  const els = document.querySelectorAll("[data-timer]");
  if (!c || !c.dur || !els.length) return;
  const t0 = isTV ? c.t0 + clockOff : c.t0;
  const left = Math.max(0, c.dur - (Date.now() - t0) / 1000), n = Math.ceil(left);
  els.forEach((e) => { e.textContent = left > 0 ? `⏱ ${ar(n)}` : "⏱ ٠"; e.classList.toggle("low", left <= 5); });
  document.querySelectorAll("[data-bar]").forEach((e) => (e.style.width = `${(left / c.dur) * 100}%`));
  if (left <= 0 && timeUpFor !== c.t0) {
    timeUpFor = c.t0; beep(300, 0.7);
    document.querySelectorAll("[data-timeup]").forEach((e) => (e.innerHTML = `<p class="timeup">انتهى الوقت!</p>`));
  } else if (left <= 0) document.querySelectorAll("[data-timeup]").forEach((e) => (e.innerHTML = `<p class="timeup">انتهى الوقت!</p>`));
}
setInterval(tick, 250);

function confetti() {
  const d = document.createElement("div"); d.className = "conf";
  for (let i = 0; i < 70; i++) { const x = document.createElement("i"); x.style.left = `${rnd() * 100}vw`; x.style.animationDelay = `${rnd() * 0.9}s`; d.appendChild(x); }
  document.body.appendChild(d); setTimeout(() => d.remove(), 3500);
}
function fullscreen() {
  const d = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
  else (d.requestFullscreen || d.webkitRequestFullscreen)?.call(d);
}

document.addEventListener("click", (e) => {
  const cellEl = e.target.closest("[data-cell]");
  if (cellEl && !isTV) {
    const i = +cellEl.dataset.cell;
    if (!S || S.cur) return;
    if (S.owner[i] || S.win) { ui.cellMenu = i; render(); return; }
    run("open", i); return;
  }
  const el = e.target.closest("[data-a]");
  if (!el) return;
  const stop = e.target.closest("[data-stop]");
  if (stop && !stop.contains(el)) return;
  const a = el.dataset.a, d = el.dataset;
  switch (a) {
    case "home": location.href = base; return;
    case "mute": muted = !muted; ls.set("abjad:mute", muted ? 1 : 0); render(); return;
    case "full": fullscreen(); return;
    case "mkTV": location.href = tvUrl(newCode()); return;
    case "mkCtl": location.href = ctlUrl(newCode()) + "#link"; return;
    case "decide": run("decide", +d.t); if (S.win) confetti(); return;
    case "reveal": case "other": case "retime": case "close": case "undo": run(a); return;
    case "round": if (!S.win && S.owner.some(Boolean) && !confirm("تبي تبدأ جولة جديدة؟ اللوحة الحالية بتنمسح.")) return; run("round"); return;
    case "turn": if (S && !S.cur) run("turn", +d.t); return;
    case "score": run("score", +d.t, +d.d); return;
    case "setCell": run("setCell", +d.i, +d.o); return;
    case "openCell": ui.cellMenu = null; run("open", +d.i); return;
    case "menuClose": ui.cellMenu = null; render(); return;
    case "editNames": ui.names = !ui.names; render(); return;
    case "newGame": if (confirm("تبي تبدأ لعبة جديدة بإعدادات جديدة؟")) { S = null; ls.del(KEY); pub("s", { reset: 1 }, true); render(); } return;
    case "link": ui.link = true; render(); return;
    case "linkClose": ui.link = false; render(); return;
    case "copyTV": navigator.clipboard?.writeText(tvUrl()).then(() => toast("انتسخ الرابط"), () => toast(tvUrl())); return;
    case "bL": ui.bank.L = d.l; ui.bank.limit = 50; render(); return;
    case "more": ui.bank.limit += 50; document.getElementById("blist").innerHTML = bankList(); return;
    case "unhide": el.classList.remove("hid"); return;
  }
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  if (e.target.id === "setup") {
    const cats = f.getAll("cat").map(Number);
    if (!cats.length) return toast("اختر فئة وحدة على الأقل");
    newGame({ size: +f.get("size"), timer: +f.get("timer"), cats, first: +f.get("first"), names: [String(f.get("n0")).trim() || "الأزرق", String(f.get("n1")).trim() || "الأخضر"] });
    if (!isCtl) location.hash = "#board";
  } else if (e.target.id === "join") {
    const code = String(f.get("code") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < 4) return toast("اكتب الرمز اللي ظاهر على الشاشة الثانية");
    location.href = e.submitter?.value === "tv" ? tvUrl(code) : ctlUrl(code);
  } else if (e.target.id === "names") {
    run("names", String(f.get("n0")).trim(), String(f.get("n1")).trim()); ui.names = false; render(); toast("انحفظت");
  }
});
document.addEventListener("input", (e) => {
  const id = e.target.id, b = ui.bank;
  if (id === "bq") b.q = e.target.value; else if (id === "bcat") b.cat = +e.target.value; else if (id === "btype") b.type = +e.target.value; else if (id === "bhide") b.hide = e.target.checked; else return;
  b.limit = 50; document.getElementById("blist").innerHTML = bankList();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && (ui.cellMenu != null || ui.link)) { ui.cellMenu = null; ui.link = false; render(); } });
addEventListener("hashchange", () => { if (location.hash === "#link" && isCtl) ui.link = true; else render(); if (!isCtl) scrollTo(0, 0); });

if (isCtl && location.hash === "#link") { ui.link = true; history.replaceState(null, "", location.pathname + location.search); }
if (isTV) { try { navigator.wakeLock?.request("screen"); } catch { /* */ } document.addEventListener("visibilitychange", () => { if (!document.hidden) try { navigator.wakeLock?.request("screen"); } catch { /* */ } }); }
render();
connect();
