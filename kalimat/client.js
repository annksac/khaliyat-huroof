/* global qrcode, mqtt */
/* كلمات — الواجهة: الرئيسية، شاشة العرض (?tv=1)، وجوال اللاعب. القواعد حسب ملف «مسابقة سكرابل العربية».
   بدون سيرفر: الجهاز اللي فتح الغرفة (?host=1) هو الحكم ويشغّل القواعد،
   والأجهزة تتراسل عبر وسيط MQTT عام — ما يحتاج أي تسجيل دخول. */
import * as logic from "./logic.js?v=3";

const $app = document.querySelector("#app");
const $toast = document.querySelector("#toast");
const $net = document.querySelector("#net");
const qs = new URLSearchParams(location.search);
const room = (qs.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
const isTV = qs.get("tv") === "1";
const isHost = qs.get("host") === "1";
const N = 15;
const VAL = logic.VALUES;
const prem = (x, y) => logic.prem(x, y) || "";
const PL = { TW: "ك3", DW: "ك2", TL: "ح3", DL: "ح2" };
const COLORS = ["#dba941", "#6fb3c9", "#e08a76", "#9fc37a"];
const LEGEND = `<div class="legend"><span style="background:var(--tw)">ك3 = الكلمة ×3</span><span style="background:var(--dw);color:#6b2a1d">ك2 = الكلمة ×2</span><span style="background:var(--tl)">ح3 = الحرف ×3</span><span style="background:var(--dl);color:#1f5068">ح2 = الحرف ×2</span></div>`;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* تجاهل */ } },
};
const rid = () => Math.random().toString(36).slice(2, 10);
function playerId() {
  const key = isTV ? "kalimat:tv" : "kalimat:pid";
  let id = store.get(key);
  if (!id) {
    id = (isTV ? "tv-" : "p-") + rid();
    store.set(key, id);
  }
  return id + (qs.get("p") || "");
}
const me = playerId();
const base = location.origin + location.pathname;
const joinUrl = () => `${base}?room=${room}`;
function qrSvg(text) {
  try {
    const q = qrcode(0, "M");
    q.addData(text);
    q.make();
    return q.createSvgTag({ scalable: true, margin: 1 });
  } catch {
    return `<div style="color:#000;padding:1em;direction:ltr;word-break:break-all">${esc(text)}</div>`;
  }
}
let toastT = 0;
function toast(text) {
  $toast.textContent = text;
  $toast.classList.add("on");
  clearTimeout(toastT);
  toastT = setTimeout(() => $toast.classList.remove("on"), 2600);
}

// ── الشبكة (MQTT) + الحكم المحلي على جهاز المستضيف ───────────────────────
const BROKER = "wss://broker.emqx.io:8084/mqtt";
const T = `kalimat-v1/${room}`;
const sid = rid();
let mq = null, seq = 0, helloT = 0;
let V = null, gid = null, rev = -1;
let G = null; // حالة اللعبة الكاملة — على جهاز المستضيف فقط
const seen = {};

function pub(topic, obj, retain) {
  if (mq?.connected) mq.publish(topic, JSON.stringify(obj), { qos: 1, retain: Boolean(retain) });
}
function hostLoad() {
  try { G = JSON.parse(store.get("kalimat:host:" + room) || "null"); } catch { G = null; }
  if (!G || !Array.isArray(G.seats) || !G.state) G = { gid: rid(), rev: 0, seats: [], state: null };
}
function hostSave() {
  G.rev++;
  store.set("kalimat:host:" + room, JSON.stringify(G));
}
function deliver(pid, m, retain) {
  if (pid === me) onServer(m);
  else pub(`${T}/to/${pid}`, m, retain);
}
const stateFor = (pid) => ({ type: "state", gid: G.gid, rev: G.rev, view: logic.viewFor(G.state, pid) });
function hostCast() {
  for (const pid of G.seats) deliver(pid, stateFor(pid), true);
}
function hostHandle(from, msg) {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "join") {
    if (!G.seats.includes(from)) {
      if (G.seats.length >= 40) return;
      G.seats.push(from);
      if (!G.state) G.state = logic.setup(G.seats);
      hostSave();
    }
    return deliver(from, stateFor(from), true);
  }
  if (msg.type !== "action" || !G.state || !G.seats.includes(from)) return;
  let verdict;
  try { verdict = logic.validateAction(G.state, from, msg.action); } catch { verdict = { ok: false, error: "حركة غير صالحة" }; }
  if (!verdict.ok) return deliver(from, { type: "error", error: verdict.error }, false);
  G.state = logic.applyAction(G.state, from, msg.action);
  hostSave();
  hostCast();
}
function onServer(m) {
  if (m.type === "error") return toast(m.error);
  if (m.type !== "state" || !m.view) return;
  if (m.gid === gid && m.rev < rev) return; // رسالة قديمة
  gid = m.gid; rev = m.rev; V = m.view;
  clearInterval(helloT);
  sync();
  render();
}
function hello() {
  const say = () => pub(`${T}/up`, { from: me, sid, n: ++seq, msg: { type: "join" } }, false);
  say();
  clearInterval(helloT);
  helloT = setInterval(say, 4000);
}
function connect() {
  if (isHost) { hostLoad(); hostHandle(me, { type: "join" }); }
  mq = mqtt.connect(BROKER, { clientId: "kal_" + rid() + rid(), keepalive: 30, reconnectPeriod: 1500, connectTimeout: 10000, clean: true });
  mq.on("connect", () => {
    $net.classList.remove("off");
    if (isHost) {
      mq.subscribe(`${T}/up`, { qos: 1 });
      hostCast();
    } else {
      mq.subscribe(`${T}/to/${me}`, { qos: 1 });
      hello();
    }
  });
  const off = () => $net.classList.add("off");
  mq.on("close", off);
  mq.on("offline", off);
  mq.on("error", off);
  mq.on("message", (topic, payload) => {
    let m;
    try { m = JSON.parse(new TextDecoder().decode(payload)); } catch { return; }
    if (topic === `${T}/up`) {
      if (!isHost || !m || typeof m.from !== "string") return;
      const from = m.from.slice(0, 40);
      const key = from + "|" + m.sid;
      if (typeof m.n === "number" && seen[key] >= m.n) return; // مكرر
      seen[key] = m.n;
      hostHandle(from, m.msg);
    } else onServer(m);
  });
}
function send(msg) {
  if (isHost) return hostHandle(me, msg);
  if (!mq?.connected) return toast("الاتصال مقطوع… نحاول نرجّعه");
  pub(`${T}/up`, { from: me, sid, n: ++seq, msg }, false);
}
const act = (action) => send({ type: "action", action });
async function wake() { try { if (isTV || isHost) await navigator.wakeLock?.request("screen"); } catch { /* غير مدعوم */ } }
document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });

// ── حالة محلية للاعب ────────────────────────────────────────────────────
let draft = [], sel = null, ord = [], rackSig = "", swapMode = false, swapSel = new Set();
let armed = null, zoom = false, showQr = false;
let mv = { cut: [0, 0], rev: false, dir: null };
const resetMv = () => { mv = { cut: [0, 0], rev: false, dir: null }; };
function sync() {
  if (!V) return;
  const rack = V.rack || [];
  const sig = rack.join("") + "|" + V.phase;
  if (sig !== rackSig) {
    rackSig = sig; draft = []; sel = null; ord = rack.map((_, i) => i); swapMode = false; swapSel = new Set(); resetMv();
  }
  draft = draft.filter((d) => !(V.board && V.board[d.y * N + d.x]));
  if (!draft.length) resetMv();
  armed = null;
}
const nameOf = (id) => V.players.find((p) => p.id === id)?.name ?? "لاعب";
const myTurn = () => V.phase === "play" && V.turn === me && !V.dispute;
const draftTiles = () => draft.map((d) => ({ x: d.x, y: d.y, i: d.i }));
const preview = () => (draft.length && V.board ? logic.evaluate(V.board, V.rack || [], draftTiles(), mv) : null);

function tileHTML(c, cls = "") {
  const blank = c === "_" || c === "?";
  return `<div class="tile${blank ? " blank" : ""}${cls}"><b>${blank ? "" : c}</b><i>${blank ? "" : VAL[c]}</i></div>`;
}
function boardHTML() {
  const b = V.board || [];
  const rack = V.rack || [];
  const last = new Set(V.last?.cells || []);
  const dr = new Map(draft.map((d) => [d.y * N + d.x, d]));
  let h = "";
  for (let k = 0; k < N * N; k++) {
    const x = k % N, y = (k - x) / N, p = prem(x, y);
    let inner;
    if (b[k]) inner = tileHTML(b[k], last.has(k) ? " new" : "");
    else if (dr.has(k)) inner = tileHTML(rack[dr.get(k).i], " draft");
    else inner = `<span class="pl">${k === 112 ? "★" : PL[p] || ""}</span>`;
    h += `<div class="cell ${p}${k === 112 ? " star" : ""}" data-k="${k}">${inner}</div>`;
  }
  return `<div class="frame"><div class="board">${h}</div></div>`;
}
function lastText(e) {
  if (!e) return "";
  const n = esc(nameOf(e.by));
  const w = `«${esc(e.words.join(" ، "))}»`;
  if (e.kind === "play") return `${n}: ${w} <b dir="ltr">+${e.score}</b>`;
  if (e.kind === "reserve") return `${n} حجز مربع بالفراغ`;
  if (e.kind === "void") return `تحدي ناجح: حُذفت كلمة ${n} ${w} وراح دوره`;
  if (e.kind === "lost") return `تحدي خاطئ: ${w} صحيحة، ويتخطى دور ${n}`;
  if (e.kind === "skip") return `${n} تخطّاه الدور (عقوبة التحدي)`;
  if (e.kind === "swap") return `${n} بدّل ${e.n} حروف`;
  return `${n} تخطّى دوره`;
}
const dictLinks = (words) => words.map((w) => `<a class="btn ghost sm" style="text-decoration:none" target="_blank" rel="noopener" href="https://www.almaany.com/ar/dict/ar-ar/${encodeURIComponent(w)}/">📖 ${esc(w)} في المعجم</a>`).join(" ");
function disputeHTML(big) {
  const d = V.dispute;
  if (!d) return "";
  const judge = V.judge
    ? `<div class="dim" style="font-size:.8em;margin-top:6px">أنت الحكم — ارجع للمعجم ثم قرر</div><div class="row" style="flex-wrap:wrap;justify-content:center">${dictLinks(d.words)}</div><div class="row"><button class="btn green" data-act="judge-ok">✔ الكلمة صحيحة</button><button class="btn red" data-act="judge-no">✖ الكلمة خاطئة</button></div>`
    : `<div class="dim" style="font-size:.8em;margin-top:6px">بانتظار قرار المنظم بعد الرجوع للمعجم…</div>`;
  return `<div class="vote"${big ? ' style="font-size:1em"' : ""}><div>⚔ ${esc(nameOf(d.by))} يتحدى كلمة ${esc(nameOf(d.player))}</div><div class="w">${esc(d.words.join(" ، "))}</div>${judge}</div>`;
}
const drawNote = () => (V.players[0]?.drew && !V.log.length ? `القرعة: ${V.players.map((p) => `${esc(p.name)} سحب «${p.drew === "?" ? "فراغ" : p.drew}»`).join("، ")} — يبدأ الأقل ترتيباً أبجدياً` : "");
function ranking() {
  return [...V.players].sort((a, b) => b.score - a.score)
    .map((p) => `<div class="rank${V.winners.includes(p.id) ? " win" : ""}">${V.winners.includes(p.id) ? "🏆" : "•"} <span>${esc(p.name)}</span><span class="pts">${p.score}</span></div>`).join("");
}
const HOSTNOTE = isHost ? `<div class="hostnote">هذا الجهاز هو مستضيف الغرفة — خله مفتوح طول اللعبة</div>` : "";

// ── الرئيسية ────────────────────────────────────────────────────────────
function newCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c = "";
  for (let i = 0; i < 4; i++) c += abc[Math.floor(Math.random() * abc.length)];
  return c;
}
function renderHome() {
  const t = "كلمات".split("").map((ch, i) => `<div class="rt" style="animation-delay:${i * 90}ms"><b>${ch}</b><i>${VAL[ch] || 1}</i></div>`).join("");
  $app.innerHTML = `<div class="home"><div class="in">
    <div class="logo">كلمات</div>
    <div class="htiles">${t}</div>
    <div class="dim">لعبة الكلمات العربية — اللوحة على الشاشة، وكل لاعب من جواله</div>
    <button class="btn" data-act="mk-tv" style="font-size:1.15rem">📺 افتح شاشة العرض</button>
    <div class="dim" style="font-size:.8rem">افتحها على الآيباد أو التلفزيون أو اللابتوب، وبيطلع باركود يمسحونه اللاعبين</div>
    <form class="card" data-form="join" style="display:grid;gap:10px">
      <div style="font-weight:800">📱 عندك كود؟ ادخل اللعبة</div>
      <input class="field" name="code" maxlength="8" placeholder="الكود" autocomplete="off" autocapitalize="characters" style="direction:ltr;letter-spacing:.2em" />
      <div class="acts"><button class="btn ghost" data-as="player">دخول كلاعب</button><button class="btn ghost" data-as="tv">دخول كشاشة عرض</button></div>
    </form>
    <button class="btn ghost sm" data-act="mk-phone">العب بدون شاشة عرض (جوالات بس)</button>
  </div></div>`;
}
function renderWait() {
  $app.innerHTML = `<div class="home"><div class="in"><div class="logo" style="font-size:4rem">كلمات</div>
    <div style="font-weight:800">جاري الدخول لغرفة <span style="direction:ltr;display:inline-block;color:var(--gold)">${esc(room)}</span>…</div>
    <div class="dim" style="font-size:.85rem">إذا طوّلت: تأكد إن جهاز المستضيف (شاشة العرض) مفتوح والكود صحيح</div>
    <a class="btn ghost sm" href="${esc(base)}" style="text-decoration:none">رجوع للرئيسية</a></div></div>`;
}

// ── شاشة العرض ──────────────────────────────────────────────────────────
function renderTV() {
  const fs = `<button class="btn ghost sm fs" data-act="fs">⛶ ملء الشاشة</button>`;
  if (V.phase === "lobby") {
    const slots = [0, 1, 2, 3].map((i) => V.players[i] ? `<div class="slot in">${esc(V.players[i].name)}${i === 0 ? " 👑" : ""}</div>` : `<div class="slot">لاعب ${i + 1}</div>`).join("");
    $app.innerHTML = `${fs}<div class="tvlobby">
      <div class="qr">${qrSvg(joinUrl())}</div>
      <div>
        <div class="logo">كلمات</div>
        <h2>امسح الباركود وادخل اللعبة</h2>
        <ol><li>افتح كاميرا الجوال ووجّهها على الباركود</li><li>اكتب اسمك</li><li>أول لاعب يدخل هو المنظم 👑 ويبدأ اللعبة</li></ol>
        <div class="dim" style="font-size:2.4vh;margin-top:1vh">كود الغرفة</div>
        <div class="code">${esc(room)}</div>
        <div class="slots">${slots}</div>
        ${isHost ? `<div class="dim" style="font-size:2vh;margin-top:1.5vh">خل هذي الشاشة مفتوحة طول اللعبة</div>` : ""}
      </div></div>`;
    return;
  }
  if (V.phase === "end") {
    $app.innerHTML = `${fs}<div class="tvend"><div class="in">
      <div class="logo" style="font-size:12vh">${V.winners.length > 1 ? "تعادل!" : "الفائز: " + esc(nameOf(V.winners[0]))}</div>
      ${ranking()}
      <div class="dim" style="font-size:2.6vh">المنظم يقدر يبدأ جولة جديدة من جواله</div></div></div>`;
    return;
  }
  const players = V.players.map((p, i) => `<div class="tvp${p.id === V.turn ? " on" : ""}"><span class="dot" style="background:${COLORS[i]}"></span><span class="nm">${esc(p.name)}</span><span class="tl">${p.tiles} حروف</span><span class="sc">${p.score}</span></div>`).join("");
  const pend = V.dispute ? disputeHTML(true) : `<div class="tvbox hot"><div class="dim">الدور على</div><div class="big">${esc(nameOf(V.turn))}</div></div>`;
  const log = [...V.log].reverse().slice(0, 7).map((e) => `<div>${lastText(e)}</div>`).join("") || `<div>${drawNote()}</div><div class="dim">أول كلمة لازم تمر بالنجمة ★</div>`;
  $app.innerHTML = `${fs}<div class="tv">
    <div class="bcol">${boardHTML()}</div>
    <div class="side">
      <div class="logo">كلمات</div>
      ${players}${pend}
      <div class="tvbox tvlog">${log}</div>
      ${LEGEND}
      <div class="tvfoot"><div class="qr">${qrSvg(joinUrl())}</div><div><div>باقي بالكيس: <b>${V.bag}</b> حرف</div><div class="dim">كود الغرفة <b style="direction:ltr;display:inline-block;color:var(--gold)">${esc(room)}</b></div></div></div>
    </div></div>`;
}

// ── الجوال ──────────────────────────────────────────────────────────────
function renderPhone() {
  if (!V.seated && V.phase === "lobby") {
    const info = V.players.length ? `الموجودين: ${V.players.map((p) => esc(p.name)).join("، ")}` : "أنت أول واحد — بتكون المنظم 👑";
    if ($app.dataset.scr === "name") { const el = $app.querySelector("#who"); if (el) el.innerHTML = info; return; }
    $app.dataset.scr = "name";
    $app.innerHTML = `<div class="phone center"><div class="logo" style="font-size:4.4rem;text-align:center">كلمات</div>
      <form class="card" data-form="sit" style="display:grid;gap:12px;text-align:center">
        <div style="font-weight:800;font-size:1.1rem">وش اسمك؟</div>
        <input class="field" name="name" maxlength="14" placeholder="اكتب اسمك" value="${esc(store.get("kalimat:name") || "")}" autocomplete="off" />
        <button class="btn">دخول اللعبة</button>
        <div class="dim" id="who" style="font-size:.82rem">${info}</div>
        <div class="dim" style="font-size:.75rem">غرفة <b style="direction:ltr;display:inline-block">${esc(room)}</b></div>
      </form></div>`;
    return;
  }
  $app.dataset.scr = "";
  if (V.phase === "lobby") return renderLobby();
  if (V.phase === "end") return renderEnd();
  renderPlay();
}
function renderLobby() {
  const host = V.host === me;
  const list = V.players.map((p, i) => `<div class="prow"><span>${esc(p.name)}${p.id === me ? " (أنت)" : ""}</span>${i === 0 ? '<span class="tag">المنظم</span>' : ""}</div>`).join("");
  $app.innerHTML = `<div class="phone" style="padding:16px;gap:12px">
    <div class="logo" style="font-size:3.2rem;text-align:center">كلمات</div>
    ${HOSTNOTE}
    <div class="card"><div style="font-weight:800">اللاعبين (${V.players.length}/4)</div><div class="plist">${list}</div>
      ${host ? `<div class="dim" style="font-size:.76rem;text-align:center">أنت المنظم: تبدأ اللعبة، وتحكم بالمعجم إذا أحد أعلن التحدي</div>
        <button class="btn" data-act="start" style="width:100%;margin-top:12px;font-size:1.1rem" ${V.players.length < 2 ? "disabled" : ""}>${V.players.length < 2 ? "بانتظار لاعب ثاني…" : "ابدأ اللعبة ▶"}</button>`
        : `<div class="dim" style="text-align:center">بانتظار ${esc(nameOf(V.host))} يبدأ اللعبة…</div>`}
    </div>
    <div class="card" style="text-align:center;display:grid;gap:8px;justify-items:center">
      <div style="font-weight:800">ادعُ لاعب — يمسح الباركود</div>
      <div class="qr" style="width:62%">${qrSvg(joinUrl())}</div>
      <div class="code">${esc(room)}</div>
      <div class="dim" style="font-size:.72rem">لعرض اللوحة على شاشة ثانية: افتح الموقع فيها، اكتب الكود واختر «دخول كشاشة عرض»</div>
    </div>
    <button class="btn ghost sm" data-act="leave">خروج من الغرفة</button></div>`;
}
function renderEnd() {
  $app.innerHTML = `<div class="phone center" style="gap:12px">
    <div class="logo" style="font-size:3.4rem;text-align:center">${V.winners.includes(me) ? "مبروك! 🏆" : "انتهت اللعبة"}</div>
    ${ranking()}
    ${V.host === me ? `<button class="btn" data-act="again" style="font-size:1.1rem">جولة جديدة</button>` : `<div class="dim" style="text-align:center">المنظم يقدر يبدأ جولة جديدة</div>`}</div>`;
}
function renderPlay() {
  const rack = V.rack || [];
  const mine = myTurn();
  const used = new Set(draft.map((d) => d.i));
  const chips = V.players.map((p) => `<div class="chip${p.id === V.turn ? " on" : ""}${p.id === me ? " me" : ""}"><div class="n">${esc(p.name)}</div><div class="s">${p.score}</div></div>`).join("");
  let status;
  if (V.dispute) status = "⚔ تحدي — اللعب متوقف لين يقرر المنظم";
  else status = mine ? "دورك 🎯 اختر حرف ثم اضغط على خانة" : `الدور على ${esc(nameOf(V.turn))}`;
  const pv = preview();
  let pvHTML = "";
  if (pv) {
    const single = draft.length === 1;
    pvHTML = `<div class="vote" style="padding:8px">${pv.ok
      ? (pv.words.length ? `<div>كلمتك: <b class="w" style="font-size:1.2rem">${esc(pv.words.join(" + "))}</b> = <b dir="ltr">${pv.score}</b> نقطة</div>` : `<div>حجز مربع بالفراغ (0 نقطة)</div>`)
      : `<div style="color:#f0a79c">${esc(pv.error)}</div>`}
      <div class="acts" style="margin-top:6px;flex-wrap:wrap">
        <button class="btn ghost sm" data-act="cut-a">✂ قص البداية${mv.cut[0] ? ` (${mv.cut[0]})` : ""}</button>
        <button class="btn ghost sm" data-act="cut-b">✂ قص النهاية${mv.cut[1] ? ` (${mv.cut[1]})` : ""}</button>
        <button class="btn ghost sm" data-act="rev">⇄ اعكس</button>
        ${single ? `<button class="btn ghost sm" data-act="dir">↕ ${mv.dir === "v" ? "عمودي" : mv.dir === "h" ? "أفقي" : "الاتجاه"}</button>` : ""}
      </div></div>`;
  }
  const chal = V.canChallenge ? `<button class="btn red" data-act="challenge" style="width:100%">${armed === "challenge" ? "متأكد؟ لو الكلمة صحيحة يروح دورك" : `⚔ تحدّي كلمة ${esc(nameOf(V.lastPlay?.by))} «${esc((V.lastPlay?.words || []).join(" ، "))}»`}</button>` : "";
  const rackHTML = V.seated ? `<div class="rack">${ord.map((i) => {
    const c = rack[i];
    if (c === undefined) return "";
    const cls = used.has(i) ? " used" : swapMode && swapSel.has(i) ? " sw" : sel === i ? " sel" : "";
    return `<div class="rt${cls}" data-r="${i}"><b>${c === "?" ? "" : c}</b><i>${c === "?" ? "فراغ" : VAL[c]}</i></div>`;
  }).join("")}</div>` : `<div class="note">أنت متفرج — اللعبة بدأت قبل دخولك</div>`;
  let acts = "";
  if (V.seated) {
    acts = swapMode
      ? `<div class="acts"><button class="btn" data-act="swap-go" ${swapSel.size ? "" : "disabled"}>بدّل ${swapSel.size || ""} حروف</button><button class="btn ghost" data-act="swap-x">إلغاء</button></div><div class="note">اختر الحروف اللي تبي تبدلها (يروح دورك)</div>`
      : `<div class="acts">
        <button class="btn" data-act="play" ${mine && pv?.ok ? "" : "disabled"}>العب ✔</button>
        <button class="btn ghost sm" data-act="clear" ${draft.length ? "" : "disabled"}>رجّع</button>
        <button class="btn ghost sm" data-act="mix">خلط</button>
        <button class="btn ghost sm" data-act="swap" ${mine && V.bag >= 1 ? "" : "disabled"}>بدّل</button>
        <button class="btn ghost sm" data-act="pass" ${mine ? "" : "disabled"}>${armed === "pass" ? "متأكد؟" : "تخطي"}</button>
      </div>`;
  }
  const qr = showQr ? `<div class="modal" data-act="qr-x"><div class="card" style="text-align:center;display:grid;gap:8px;justify-items:center"><div class="qr" style="width:70%">${qrSvg(joinUrl())}</div><div class="code">${esc(room)}</div><div class="dim" style="font-size:.8rem">اضغط خارج المربع للإغلاق</div></div></div>` : "";
  const scroll = $app.querySelector(".bwrap");
  const sx = scroll?.scrollLeft, sy = scroll?.scrollTop;
  $app.innerHTML = `<div class="phone">
    <div class="chips">${chips}</div>
    <div class="status${mine ? " mine" : ""}">${status}</div>
    <div class="bwrap${zoom ? " zoom" : ""}">${boardHTML()}</div>
    <div class="note">${V.last ? lastText(V.last) : drawNote() || "أول كلمة لازم تمر بالنجمة ★"} · الحقيبة ${V.bag}</div>
    ${disputeHTML(false)}${chal}${pvHTML}${rackHTML}${acts}
    ${LEGEND}
    <div class="acts" style="margin-top:2px"><button class="btn ghost sm" data-act="zoom">${zoom ? "🔍 تصغير اللوحة" : "🔍 تكبير اللوحة"}</button><button class="btn ghost sm" data-act="qr">باركود الغرفة</button>${V.host === me ? `<button class="btn ghost sm" data-act="stop">${armed === "stop" ? "متأكد تنهيها؟" : "إنهاء اللعبة"}</button>` : ""}</div>
    ${HOSTNOTE}${qr}</div>`;
  const ns = $app.querySelector(".bwrap");
  if (ns && zoom) { ns.scrollLeft = sx ?? 0; ns.scrollTop = sy ?? 0; }
}
function render() {
  if (!room) return renderHome();
  if (!V) return renderWait();
  if (isTV) return renderTV();
  renderPhone();
}

// ── الأحداث ─────────────────────────────────────────────────────────────
function arm(name, fn) {
  if (armed === name) { armed = null; fn(); } else { armed = name; render(); }
}
function onCell(k) {
  if (!V || V.phase !== "play" || !V.seated || isTV || swapMode) return;
  const x = k % N, y = (k - x) / N;
  const at = draft.findIndex((d) => d.x === x && d.y === y);
  if (at >= 0) { draft.splice(at, 1); resetMv(); return render(); }
  if (sel === null) return;
  if (V.board && V.board[k]) return;
  draft.push({ x, y, i: sel });
  sel = null;
  resetMv();
  render();
}
function cutMore(side) {
  const cut = [...mv.cut];
  cut[side]++;
  const r = logic.evaluate(V.board, V.rack || [], draftTiles(), { ...mv, cut });
  if (!r.ok) cut[side] = 0; // وصلنا لحروفك — نرجع للكلمة كاملة
  mv.cut = cut;
  render();
}
document.addEventListener("click", (e) => {
  const r = e.target.closest("[data-r]");
  if (r) {
    const i = Number(r.dataset.r);
    if (swapMode) { if (swapSel.has(i)) swapSel.delete(i); else swapSel.add(i); } else sel = sel === i ? null : i;
    return render();
  }
  const a = e.target.closest("[data-act]");
  if (a) {
    switch (a.dataset.act) {
      case "mk-tv": location.href = `?room=${newCode()}&tv=1&host=1`; return;
      case "mk-phone": location.href = `?room=${newCode()}&host=1`; return;
      case "fs": document.documentElement.requestFullscreen?.().catch(() => {}); wake(); return;
      case "start": return act({ t: "start", seed: Math.floor(Math.random() * 2147483647) });
      case "leave": return act({ t: "leave" });
      case "again": return act({ t: "again" });
      case "challenge": return arm("challenge", () => act({ t: "challenge" }));
      case "judge-ok": return act({ t: "judge", ok: true });
      case "judge-no": return act({ t: "judge", ok: false });
      case "play": return act({ t: "play", tiles: draftTiles(), cut: mv.cut, rev: mv.rev, dir: mv.dir });
      case "clear": draft = []; sel = null; resetMv(); return render();
      case "cut-a": return cutMore(0);
      case "cut-b": return cutMore(1);
      case "rev": mv.rev = !mv.rev; return render();
      case "dir": mv.dir = mv.dir === "v" ? "h" : "v"; mv.cut = [0, 0]; return render();
      case "mix": ord = ord.map((v) => [Math.random(), v]).sort((p, q) => p[0] - q[0]).map((p) => p[1]); return render();
      case "swap": swapMode = true; swapSel = new Set(); draft = []; sel = null; return render();
      case "swap-x": swapMode = false; return render();
      case "swap-go": return act({ t: "swap", idx: [...swapSel] });
      case "pass": return arm("pass", () => act({ t: "pass" }));
      case "stop": return arm("stop", () => act({ t: "stop" }));
      case "zoom": zoom = !zoom; return render();
      case "qr": showQr = true; return render();
      case "qr-x": showQr = false; return render();
    }
    return;
  }
  const c = e.target.closest("[data-k]");
  if (c) onCell(Number(c.dataset.k));
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.dataset.form === "join") {
    const code = f.code.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < 3) return toast("اكتب كود الغرفة");
    location.href = `?room=${code}${e.submitter?.dataset.as === "tv" ? "&tv=1" : ""}`;
  } else if (f.dataset.form === "sit") {
    const name = f.name.value.trim();
    if (!name) return toast("اكتب اسمك");
    store.set("kalimat:name", name);
    act({ t: "sit", name });
  }
});

render();
if (room) { connect(); wake(); }
