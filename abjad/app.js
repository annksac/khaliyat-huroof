/* global qrcode, mqtt */
/* أبجد — أربع تحديات (الحروف، سرعة البديهة، المجالس، تحدي اليوم) + بنك الأسئلة.
   الربط بين الأجهزة بالباركود عبر وسيط MQTT عام، بدون سيرفر وبدون تسجيل دخول.
   حالة اللعبة كاملة محفوظة عند الوسيط (retained)، فأي جهاز يفتح رابط «مدير اللعبة» يكمل من نفس المكان. */
import { Q, CATS, TYPES } from "./questions.js?v=3";

// ── الأساسيات ───────────────────────────────────────────────────────────
const APP_V = 40; // يزيد مع كل تحديث، ولو الجهاز فاتح نسخة قديمة يحدّث نفسه
fetch("version.json?t=" + Date.now(), { cache: "no-store" }).then((r) => r.json()).then((j) => {
  if (j && +j.v > APP_V && sessionStorage.getItem("abjad:upd") !== String(j.v)) {
    sessionStorage.setItem("abjad:upd", String(j.v));
    const u = new URL(location.href); u.searchParams.set("_v", j.v); location.replace(u.toString());
  }
}).catch(() => {});
const qs = new URLSearchParams(location.search);
const BROKER = qs.get("broker") || "wss://broker.emqx.io:8084/mqtt";
const room = (qs.get("r") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
const AUTO = !!room && qs.get("tv") === "1" && qs.get("auto") === "1"; // النمط التلقائي: شاشة العرض نفسها تدير اللعبة (بدون مدير)
const role = !room ? "local" : AUTO ? "host" : qs.get("tv") === "1" ? "tv" : qs.has("bell") ? "bell" : qs.get("p") === "1" ? "player" : "host";
const urlMode = ["grid", "room", "speed"].includes(qs.get("m")) ? qs.get("m") : "grid";
const isTV = role === "tv" || AUTO; // الجهاز يعرض اللعبة كشاشة عرض
const bellTeam = qs.get("bell") === "1" ? 1 : 0;
const base = location.origin + location.pathname;
const T = `abjad2/${room}`;
const bq_ = qs.get("broker") ? `&broker=${encodeURIComponent(qs.get("broker"))}` : ""; // للتجربة فقط
const mq_ = (m) => (m && m !== "grid" ? `&m=${m}` : "") + bq_;
const link = {
  host: (c = room, m = urlMode) => `${base}?r=${c}${mq_(m)}`,
  tv: (c = room, m = urlMode) => `${base}?r=${c}&tv=1${mq_(m)}`,
  auto: (c = room) => `${base}?r=${c}&tv=1&auto=1${bq_}`,
  bell: (t, c = room) => `${base}?r=${c}&bell=${t}${bq_}`,
  player: (c = room) => `${base}?r=${c}&p=1${bq_}`,
};
const LETTERS = ["أ", "ب", "ت", "ث", "ج", "ح", "خ", "د", "ذ", "ر", "ز", "س", "ش", "ص", "ض", "ط", "ظ", "ع", "غ", "ف", "ق", "ك", "ل", "م", "ن", "ه", "و", "ي"];
const BY = {}; Q.forEach((q, i) => (BY[q[0]] ||= []).push(i));
const TITLES = { grid: "تحدي الحروف", speed: "سرعة البديهة", room: "تحدي المجالس", daily: "تحدي اليوم" };
const DESCS = { grid: "وصّل بين طرفي اللوحة قبل الفريق الآخر", speed: "سابق الوقت واجمع أكبر عدد من النقاط", room: "اجمع أصحابك وتنافسوا على الجرس", daily: "خمسة أسئلة جديدة من خمس فئات" };
const REASONS = ["خطأ في السؤال", "خطأ في الإجابة", "الإجابة لا تبدأ بالحرف", "خطأ إملائي أو في التشكيل", "سؤال مكرر", "سبب آخر"];
const MAIL = "abjad.feedback@outlook.sa";
const PALETTE = [["#1F3FC4", "الأزرق"], ["#B6D43A", "الأخضر"], ["#D62F3F", "الأحمر"], ["#2E9E4F", "الأخضر الغامق"], ["#F08C00", "البرتقالي"], ["#7048E8", "البنفسجي"], ["#E64980", "الوردي"], ["#0CA5B0", "الفيروزي"], ["#F2C200", "الأصفر"], ["#343A40", "الأسود"]];
const DEFC = ["#1F3FC4", "#B6D43A"];

const $app = document.getElementById("app"), $toast = document.getElementById("toast"), $net = document.getElementById("net");
const ls = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* */ } },
};
const rnd = () => { try { return crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296; } catch { return Math.random(); } };
const rid = () => Math.random().toString(36).slice(2, 8);
const shuffle = (a, r = rnd) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const esc = (s) => String(s ?? "").replace(/⟦[a-z]+⟧\s?/g, "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ar = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
const norm = (s) => String(s).replace(/[\u064B-\u0652\u0640\u0670]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي").toLowerCase();
let me = ls.get("abjad:id"); if (!me) { me = rid() + rid(); ls.set("abjad:id", me); }
function toast(t) { $toast.textContent = untok(t); $toast.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove("on"), 2600); }
const QRC = new Map(); // نخزن الباركود بدل ما نرسمه كل مرة (أسلس)
function qrSvg(text) {
  if (QRC.has(text)) return QRC.get(text);
  try { const q = qrcode(0, "M"); q.addData(text); q.make(); const out = q.createSvgTag({ scalable: true, margin: 1 }); QRC.set(text, out); return out; } catch { /* */ }
  try { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ scalable: true, margin: 1 }); }
  catch { return `<div style="direction:ltr;word-break:break-all;padding:1em">${esc(text)}</div>`; }
}
const qrLink = (url, label) => `<a class="qr" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(label || "افتح")}">${qrSvg(url)}</a>`;
function newCode() { const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let c = ""; for (let i = 0; i < 4; i++) c += abc[Math.floor(rnd() * abc.length)]; return c; }
const BELL_FILL = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.8c-.7 0-1.2.5-1.2 1.2v.7A6.6 6.6 0 0 0 5.4 10.2v4.1l-1.7 2.3c-.4.6 0 1.4.7 1.4h15.2c.7 0 1.1-.8.7-1.4l-1.7-2.3v-4.1a6.6 6.6 0 0 0-5.4-6.5V3c0-.7-.5-1.2-1.2-1.2Z"/><path d="M9.3 19.6a2.8 2.8 0 0 0 5.4 0Z"/></svg>`;
const BELL_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="M4 2C2.8 3.7 2 5.7 2 8"/><path d="M22 8c0-2.3-.8-4.3-2-6"/></svg>`;

// ── الأيقونات (Lucide — رخصة ISC) ──────────────────────────────────────────
const SPK = '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/>';
const IC = {
  home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  vol: SPK + '<path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/>',
  mute: SPK + '<line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/>',
  max: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  qr: '<rect width="5" height="5" x="3" y="3" rx="1"/><rect width="5" height="5" x="16" y="3" rx="1"/><rect width="5" height="5" x="3" y="16" rx="1"/><path d="M21 16h-3a2 2 0 0 0-2 2v3"/><path d="M21 21v.01"/><path d="M12 7v3a2 2 0 0 1-2 2H7"/><path d="M3 12h.01"/><path d="M12 3h.01"/><path d="M12 16v.01"/><path d="M16 12h1"/><path d="M21 12v.01"/><path d="M12 21v-1"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
  crown: '<path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z"/><path d="M5 21h14"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="M4 2C2.8 3.7 2 5.7 2 8"/><path d="M22 8c0-2.3-.8-4.3-2-6"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  send: '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
  speak: '<path d="M2 10v3"/><path d="M6 6v11"/><path d="M10 3v18"/><path d="M14 8v7"/><path d="M18 5v13"/><path d="M22 10v3"/>',
  cells: '<polygon points="7.57,3.00 11.55,5.30 11.55,9.90 7.57,12.20 3.58,9.90 3.58,5.30"/><polygon points="16.43,3.00 20.42,5.30 20.42,9.90 16.43,12.20 12.45,9.90 12.45,5.30"/><polygon points="12.00,10.70 15.98,13.00 15.98,17.60 12.00,19.90 8.02,17.60 8.02,13.00"/>',
  hex: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>',
  zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  users: '<path d="M18 21a8 8 0 0 0-16 0"/><circle cx="10" cy="8" r="5"/><path d="M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3"/>',
  cal: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/><path d="M16 18h.01"/>',
  book: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  phone: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
  redo: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  timer: '<line x1="10" x2="14" y1="2" y2="2"/><line x1="12" x2="15" y1="14" y2="11"/><circle cx="12" cy="14" r="8"/>',
  pen: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
  cog: '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  tv: '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
  trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  msg: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  door: '<path d="M13 4h3a2 2 0 0 1 2 2v14"/><path d="M2 20h3"/><path d="M13 20h9"/><path d="M10 12v.01"/><path d="M13 4.562v16.157a1 1 0 0 1-1.242.97L5 20V5.562a2 2 0 0 1 1.515-1.94l4-1A2 2 0 0 1 13 4.561Z"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/>',
  arrow: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3" fill="currentColor"/>',
  updown: '<path d="m21 16-4 4-4-4"/><path d="M17 20V4"/><path d="m3 8 4-4 4 4"/><path d="M7 4v16"/>',
  leftright: '<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c2 0 2 2 2 2"/>',
  dl: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  ext: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  palette: '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
};
const I = (n) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n] || ""}</svg>`;
const icons = (h) => h.replace(/⟦([a-z]+)⟧/g, (m, n) => I(n));
const untok = (h) => String(h).replace(/⟦[a-z]+⟧\s?/g, "");

// ── ألوان الفرق ─────────────────────────────────────────────────────────
const hexRgb = (h) => { const n = parseInt(String(h).replace("#", ""), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const relLum = (h) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; const [r, g, b] = hexRgb(h); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const onColor = (h) => (1.05 / (relLum(h) + 0.05) >= 2.2 ? "#ffffff" : "#111111");
const shade = (h, k) => "#" + hexRgb(h).map((v) => Math.round(v * (1 - k)).toString(16).padStart(2, "0")).join("");
function applyColors(cols) {
  cols = cols && cols.length === 2 ? cols : DEFC;
  const st = document.documentElement.style;
  cols.forEach((c, i) => {
    st.setProperty(`--c${i + 1}`, c);
    st.setProperty(`--t${i + 1}`, onColor(c)); // لون الكتابة فوق لون الفريق: أبيض على الألوان الغامقة والمشبعة، أسود على الفاتحة
    st.setProperty(`--k${i + 1}`, c); // كتابة الفريق بنفس لونه بالضبط
    st.setProperty(`--d${i + 1}`, shade(c, 0.35)); // ظل أغمق للحدود والظلال
    st.setProperty(`--e${i + 1}`, shade(c, 0.14)); // حد نحيف أغمق تكّة من اللون
  });
}

// ── الصوت والاهتزاز ─────────────────────────────────────────────────────
let AC, muted = ls.get("abjad:mute") === 1;
function beep(f = 660, d = 0.35) {
  if (muted) return;
  try { AC ??= new AudioContext(); const o = AC.createOscillator(), g = AC.createGain(); o.connect(g); g.connect(AC.destination); o.frequency.value = f; g.gain.value = 0.09; g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + d); o.start(); o.stop(AC.currentTime + d); } catch { /* */ }
}
const ding = () => { beep(880, 0.25); setTimeout(() => beep(1175, 0.45), 110); };
const passSound = () => { beep(620, 0.09); setTimeout(() => beep(620, 0.09), 130); setTimeout(() => beep(990, 0.3), 260); };
const fanfare = () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.35), 120 * i));
const buzzMe = (p = [180, 80, 180]) => { try { navigator.vibrate?.(p); } catch { /* */ } };
// تشغيل الصوت: الآيفون والآيباد ما يسمحون بالصوت إلا بعد لمسة، ونخليه يشتغل حتى لو الجوال على الصامت
try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch { /* */ }
const audioOn = () => !!AC && AC.state === "running";
function unlockAudio() {
  try {
    AC ??= new AudioContext(); AC.resume?.();
    const b = AC.createBuffer(1, 1, 22050), src = AC.createBufferSource(); src.buffer = b; src.connect(AC.destination); src.start(0);
  } catch { /* */ }
  try { if (QA && !unlockAudio.qa && !QA.paused) unlockAudio.qa = true; if (QA && !unlockAudio.qa) { QA.src = SILENT; const p = QA.play(); unlockAudio.qa = true; p?.catch?.(() => { unlockAudio.qa = false; }); } } catch { /* */ }
  try { if ("speechSynthesis" in window && !unlockAudio.tts) { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); unlockAudio.tts = true; } } catch { /* */ }
  setTimeout(() => { if (document.querySelector(".sndgate") && audioOn()) render(); }, 300);
}
["pointerup", "touchend", "click", "keydown"].forEach((ev) => document.addEventListener(ev, () => { if (!audioOn() || !unlockAudio.tts || !unlockAudio.qa) unlockAudio(); }, { passive: true }));

// ── القارئ الصوتي للسؤال (شاشة العرض واللعب بشاشة واحدة فقط، جوال المدير ما يقرأ) ──
// صوت أبجد المسجّل: كل سؤال له ملف صوت جاهز، يشتغل بنفس الوضوح على أي جهاز بدون أي إعداد
const QA = typeof Audio !== "undefined" ? new Audio() : null;
if (QA) { QA.preload = "auto"; QA.setAttribute("playsinline", ""); }
const SILENT = "data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYwLjE2LjEwMQAAAAAAAAAAAAAA//NwwAAAAAAAAAAAAEluZm8AAAAPAAAACAAAA/oAR0dHR0dHR0dHR0dHYmJiYmJiYmJiYmJifHx8fHx8fHx8fHx8fJaWlpaWlpaWlpaWlrGxsbGxsbGxsbGxsbHLy8vLy8vLy8vLy8vl5eXl5eXl5eXl5eXl////////////////AAAAAExhdmM2MC4zMQAAAAAAAAAAAAAAACQC1AAAAAAAAAP6yysejgAAAAAAAAAAAAAAAAD/80DEAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQsRbAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQMSkAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NCxKMAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NAxKQAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80LEowAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80DEpAAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQsSjAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVQ==";
const useRec = () => !ls.get("abjad:voice") || ls.get("abjad:voice") === "rec";
let endT = 0, playSeq = 0;
function playQ(qi, force, onEnd) { // نشغّل ملف السؤال، ولو ما اشتغل نرجع لصوت الجهاز. onEnd: لما تخلص القراءة
  clearTimeout(endT);
  const my = ++playSeq;
  let done = false; const fin = () => { if (done || my !== playSeq) return; done = true; clearTimeout(endT); if (QA) { QA.onended = QA.onerror = QA.onplaying = null; } onEnd?.(); };
  const safe = (ms) => { clearTimeout(endT); if (onEnd) endT = setTimeout(fin, ms); }; // احتياط لو الصوت ما اشتغل ولا بلّغ
  if (muted && !force) return fin();
  safe(Math.min(40000, Math.max(7000, String(Q[qi][1]).length * 120 + 3000)));
  const alive = () => my === playSeq && !done; // انقطعت القراءة (ضغط جرس أو سؤال ثاني)؟ ما نكمل ولا نرجع لصوت الجهاز
  const tts = () => { if (alive()) TTS.say(Q[qi][1], force, fin, alive); };
  if (!QA || !useRec()) return tts();
  try {
    TTS.stop(); QA.pause(); QA.src = `audio/${Q[qi][5]}.mp3`; QA.currentTime = 0;
    QA.onended = fin; QA.onerror = () => { QA.onerror = null; tts(); };
    QA.onplaying = () => { if (!alive()) return QA.pause(); if (isFinite(QA.duration) && QA.duration > 0) safe((QA.duration - QA.currentTime) * 1000 + 2500); };
    const p = QA.play(); if (p?.catch) p.catch(tts);
  } catch { tts(); }
}
const stopQ = () => { playSeq++; clearTimeout(endT); try { if (QA) { QA.onended = QA.onerror = null; QA.pause(); } } catch { /* */ } TTS.stop(); }; // يقطع القراءة (وما تنحسب إنها خلصت)
const TTS = {
  ok: "speechSynthesis" in window, voice: null,
  list() { return this.ok ? speechSynthesis.getVoices().filter((v) => /^ar/i.test(v.lang)) : []; },
  score(v) { // الأصوات الطبيعية (Natural/Online/Enhanced) أول، والأصوات الآلية الرديئة آخر
    return (/natural|online|neural|premium|enhanced|siri/i.test(v.name) ? 10 : 0) + (/hamed|zariyah|majed|maged|tarik|hoda|naayf|shakir|google/i.test(v.name) ? 4 : 0) + (/ar[-_]SA/i.test(v.lang) ? 3 : 0) + (/compact|eloquence/i.test(v.name) ? -6 : 0);
  },
  pick() {
    const vs = this.list(), want = ls.get("abjad:voice");
    this.voice = (want && vs.find((v) => v.name === want)) || vs.slice().sort((a, b) => this.score(b) - this.score(a))[0] || null;
  },
  // تنظيف النص قبل القراءة: ما يقرأ علامات الترقيم ولا أرقام الآيات، ويفصل الجمل بوقفات طبيعية
  prep(text) {
    let t = String(text)
      .replace(/ﷺ/g, " صلى الله عليه وسلم ")
      .replace(/﴾\s*[^،؟?﴿﴾\n]{1,25}?:\s*[\d٠-٩]+(\s*[-–]\s*[\d٠-٩]+)?/g, "﴾") // ﴿...﴾ البقرة: 255 → نشيل المرجع
      .replace(/\[[^\]]{0,30}?[\d٠-٩]+[^\]]{0,10}\]/g, " ") // [البقرة: 255]
      .replace(/[ۚۖۗۛۙۘ۝۞«»"()[\]{}/]/g, " ").replace(/\s*\n\s*/g, " "); // الأقواس وكسر السطر ما توقف القراءة
    const parts = t.split(/[؟?!.،,:؛;…—–\-﴿﴾]+/).map((x) => x.replace(/ـ/g, "").replace(/\s+/g, " ").trim()).filter((x) => /[\u0621-\u064A0-9٠-٩]/.test(x));
    const out = [];
    for (let p of parts) { while (p.length > 140) { const k = p.lastIndexOf(" ", 110) > 40 ? p.lastIndexOf(" ", 110) : 110; out.push(p.slice(0, k)); p = p.slice(k).trim(); } if (p) out.push(p); }
    return out;
  },
  say(text, force, onEnd, alive = () => true) { // جملة جملة: لو انقطعت القراءة ما تكمل الجمل الباقية
    if (!this.ok || (muted && !force)) return onEnd?.();
    try {
      speechSynthesis.cancel(); this.pick();
      const rate = +(ls.get("abjad:rate") || 0.95), parts = this.prep(text); let i = 0;
      const next = () => {
        if (!alive()) return;
        if (i >= parts.length) return onEnd?.();
        const u = new SpeechSynthesisUtterance(parts[i++]); try { if (this.voice) u.voice = this.voice; } catch { /* */ }
        u.lang = this.voice?.lang || "ar-SA"; u.rate = rate; u.pitch = 1; u.volume = 1;
        u.onstart = () => { if (!alive()) speechSynthesis.cancel(); };
        u.onend = next; u.onerror = (e) => { if (!/interrupt|cancel/.test(e?.error || "")) next(); };
        speechSynthesis.speak(u);
      };
      next();
    } catch { onEnd?.(); }
  },
  stop() { try { if (this.ok) { speechSynthesis.cancel(); setTimeout(() => speechSynthesis.cancel(), 60); } } catch { /* */ } }, // مرتين: سفاري أحيانًا ما يوقف من أول مرة
};
if (TTS.ok) { TTS.pick(); speechSynthesis.onvoiceschanged = () => { TTS.pick(); if (ui.voices) render(); }; }
const readsHere = (X) => X?.mode === "grid" && ((isTV && X.voice?.tv !== false) || (role === "local" && X.voice?.one !== false)); // هذا الجهاز يقرأ السؤال؟ (مفعّل افتراضيًا)
let spokeKey = "", sayKey = null, readEnd = "";
const markRead = (k) => () => { if (readEnd !== k) { readEnd = k; render(); } };
const curKey = (X, c) => `${X.id}:${c.cell}:${c.qi}:${c.t0}`;
const showAfter = (X) => isTV && X?.show?.tv && X.voice?.after && readsHere(X); // «يقرأ ثم يعرض»
// أحد ضغط الجرس والقارئ ما خلّص: ينقطع الصوت ويختفي السؤال لين يخلص دور الفريق، بعدها يظهر ويتقرأ من أوله
let cut = null, cutDone = "";
const ringKey = (c) => (c?.ring && !c.ring.pass ? `${c.ring.team}:${c.ring.at}` : "");
const isCut = (X, c) => !!(cut && c && !c.rev && cut.k === curKey(X, c));
const textNow = (X, c) => !isCut(X, c) && (!showAfter(X) || c.rev || readEnd === curKey(X, c) || cutDone === curKey(X, c));
const cutMsg = (X, c) => `<div class="qtext muted cutq">⟦bell⟧ وقف القارئ — السؤال يرجع بعد دور فريق ${esc(X.names[cut?.team ?? c.ring?.team ?? 0])}</div>`;
function speakCheck(X) {
  const c = X?.mode === "grid" ? X.cur : null;
  if (c && readsHere(X)) {
    const k = curKey(X, c), rk = ringKey(c);
    if (cut && cut.k !== k) cut = null;
    if (!cut && rk && spokeKey === k && readEnd !== k && cutDone !== k) { cut = { k, rk, team: c.ring.team }; stopQ(); } // انضغط الجرس وسط القراءة
    else if (cut && cut.rk !== rk) { cut = null; cutDone = k; if (!c.rev) playQ(c.qi, false, markRead(k)); } // خلص دورهم → يظهر ويتقرأ من جديد
  } else cut = null;
  if (sayKey === null) sayKey = X?.sayReq || ""; // ما نقرأ طلبات قديمة أول ما تفتح الصفحة
  if (X?.sayReq && X.sayReq !== sayKey) { sayKey = X.sayReq; if (c && readsHere(X) && !isCut(X, c)) { spokeKey = curKey(X, c); playQ(c.qi, false, markRead(spokeKey)); return; } } // المدير طلب إعادة القراءة
  if (!c) { if (spokeKey) { spokeKey = ""; stopQ(); } return; }
  const k = `${X.id}:${c.cell}:${c.qi}:${c.t0}`;
  if (k === spokeKey) return;
  spokeKey = k; if (readsHere(X)) setTimeout(() => { if (spokeKey === k && !(cut && cut.k === k)) playQ(c.qi, false, markRead(k)); }, 250); else stopQ();
}
const speakBtn = (X) => (readsHere(X) && TTS.ok && !isCut(X, X.cur) ? `<button class="linkbtn" data-a="speakQ">⟦speak⟧ أعد قراءة السؤال</button>` : "");

// ── اختيار الأسئلة ──────────────────────────────────────────────────────
// كل جهاز يمشي على الأسئلة بترتيب عشوائي خاص فيه (مو نفس الترتيب عند كل الناس):
// ما يتكرر سؤال لين تخلص كل أسئلة الحرف، وبعدها تبدأ دورة جديدة عشوائية بدون ما يرجع آخر الأسئلة اللي طلعت
const used = new Set(ls.get("abjad:used") || []);
let recent = ls.get("abjad:recent") || [];
function pickFrom(pool, not = -1) {
  let free = pool.filter((i) => !used.has(Q[i][5]) && i !== not);
  if (!free.length) { // خلصت أسئلة هذا الحرف → دورة جديدة
    const ids = new Set(pool.map((i) => Q[i][5])), last = recent.filter((id) => ids.has(id)), rec = new Set(last.slice(-Math.floor(pool.length / 2))); // نص الأسئلة الأخيرة تنتظر شوي قبل ما ترجع
    pool.forEach((i) => { if (!rec.has(Q[i][5])) used.delete(Q[i][5]); });
    free = pool.filter((i) => i !== not && !used.has(Q[i][5]));
    if (!free.length) free = pool.filter((i) => i !== not);
  }
  if (!free.length) free = pool;
  const qi = free[Math.floor(rnd() * free.length)];
  used.add(Q[qi][5]); ls.set("abjad:used", [...used]);
  recent = [...recent.filter((id) => id !== Q[qi][5]), Q[qi][5]].slice(-1700); ls.set("abjad:recent", recent);
  return qi;
}
function pickMany(n, cats) {
  const pool = Q.map((_, i) => i).filter((i) => cats.includes(Q[i][3]));
  const out = []; for (let k = 0; k < n; k++) out.push(pickFrom(pool.filter((i) => !out.includes(i))));
  return out;
}
// مقارنة الجواب المكتوب بالجواب الصحيح (يتسامح مع الهمزات والتاء المربوطة و«ال» وحرف غلط)
// تصحيح الجواب: المسموح بس
//  • ه مكان ة أو العكس
//  • أشكال الألف مكان بعض: ا أ إ آ ٱ ى ء
//  • الفراغات والنقاط والشرطات وعلامات الترقيم والتشكيل ما لها اعتبار (وين ما جت)
// أي حرف ثاني غلط = الجواب غلط، حتى لو باقي الكلمة صح
const ansNorm = (s) => String(s)
  .replace(/[\u064B-\u065F\u0640\u0670]/g, "") // التشكيل والتطويل
  .replace(/[أإآٱىء]/g, "ا").replace(/ة/g, "ه")
  .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
  .toLowerCase();
const HON = /(عليه|عليها|عليهم) السلام|صلي الله عليه وسلم|صلى الله عليه وسلم|ﷺ|رضي الله (عنه|عنها|عنهم)|رحمه الله|تعالى|تعالي|\(.*?\)/g;
// كلمات الجواب بعد التنظيف: نشيل الألقاب («عليه السلام»…) و«ال» التعريف، و«ابن» = «بن»
const ansWords = (s) => ansNorm(String(s).replace(HON, " ")).split(/[^\u0621-\u064Aa-z0-9]+/).filter(Boolean).map((w) => (w === "ابن" ? "بن" : w.length > 3 && w.startsWith("ال") ? w.slice(2) : w));
function matches(text, qi) {
  const tw = ansWords(text), tn = tw.join(""); if (!tn) return false;
  const q = Q[qi];
  const parts = [q[2], ...(q[6] || []), ...q[2].split(/[–\-/\n،,:]| أو /)].map(ansWords).filter((p) => p.join("").length > 1);
  return parts.some((pw) => {
    const pn = pw.join("");
    if (pn === tn) return true; // نفس الجواب (الفراغات والترقيم ما تفرق)
    const main = pw.filter((w) => w.length > 2 && !["بن", "ابو", "ام", "من", "في", "علي"].includes(w));
    if (main.length && main.join("").length >= 4 && tw.length <= pw.length + 1 && main.every((w) => tw.includes(w))) return true; // كل كلمات الجواب موجودة بنفس حروفها (ولو زاد كلمة مثل «سورة»)
    return tn.length >= 3 && pw.length > 1 && pw.length <= 3 && pw[0] === tn; // الاسم الأول قبل لقب أو وصف قصير
  });
}

// ── الوقت ───────────────────────────────────────────────────────────────
let clockOff = 0, bestRtt = 1e9; // فرق ساعة هذا الجهاز عن ساعة جهاز المدير
const hostNow = () => (role === "host" || role === "local" ? Date.now() : Date.now() - clockOff);
function remain(x) { // x: {t0, dur, frozen}
  if (!x || !x.dur) return Infinity;
  if (x.frozen != null) return x.frozen;
  return Math.max(0, x.dur - (hostNow() - x.t0) / 1000);
}
// المؤقت الشغال حاليًا في سؤال الحروف: وقت السؤال، أو وقت إجابة الفريق اللي ضغط الجرس
const gTimer = (c) => (!c || c.rev ? null : c.ring ? (c.ring.dur ? c.ring : null) : c);

// ── الحالة ──────────────────────────────────────────────────────────────
const HKEY = role === "host" ? `abjad:host:${room}` : role === "tv" ? `abjad:tvcopy:${room}` : "abjad:local";
let S = role === "host" || role === "local" ? ls.get(HKEY) : null; // الحالة اللي يملكها هذا الجهاز
if (S && S.v !== 2) S = null;
let V = null; // الحالة اللي وصلت من الوسيط (للشاشة والجرس واللاعب)
let D = null; // تحدي اليوم
let ui = { pickCell: null, voices: false, log: null, menu: null, panel: null, link: false, report: null, how: false, hideQR: ls.get("abjad:hideqr") === 1, bank: { L: "", cat: -1, type: -1, q: "", hide: false, limit: 50 }, rang: null };
const defShow = () => ({ ctl: true, tv: true, bell: false });

// الإعدادات الافتراضية لتحدي الحروف (تنفتح فيها اللعبة على طول لما يدخل المدير وما فيه لعبة)
const GRID_DEFAULTS = () => ({ frame: "box", size: 5, timer: 5, cats: [0, 1, 2, 3, 4], first: 0, names: ["الصقور", "النمور"], colors: [...DEFC], bells: true, hostPlays: true, show: { ctl: true, tv: false, bell: false }, voice: { tv: true, one: true } });
{ const p = ls.get("abjad:prefs:grid"); if (p && !ls.get("abjad:t5") && p.timer === 10) { p.timer = 5; ls.set("abjad:prefs:grid", p); } ls.set("abjad:t5", 1); } // الوقت الافتراضي القديم ١٠ → الموصى به ٥
function prefs(mode = "grid") {
  const d = { grid: GRID_DEFAULTS(), room: { teams: false, seconds: 20, total: 10, cats: [0, 1, 2, 3, 4], show: defShow() }, speed: { level: 1, self: false, seconds: 30, total: 10 } }[mode];
  return { ...d, ...(ls.get(`abjad:prefs:${mode}`) || {}) };
}
// الحروف المتكررة (في اللوحة الكبيرة) ما تكون جنب بعض — نحاول نبعدها خليتين، وإذا ما ضبط خلية وحدة
function makeLetters(n) {
  const k = n * n; if (k <= LETTERS.length) return shuffle(LETTERS).slice(0, k);
  const pool = [...LETTERS, ...shuffle(LETTERS).slice(0, k - LETTERS.length)];
  for (const gap of [2, 1]) for (let t = 0; t < 200; t++) { const r = placeApart(pool, n, gap); if (r) return r; }
  return shuffle(pool);
}
function placeApart(pool, n, gap) {
  const out = Array(n * n).fill(null), cnt = {};
  pool.forEach((l) => (cnt[l] = (cnt[l] || 0) + 1));
  const bag = shuffle(pool).sort((a, b) => cnt[b] - cnt[a]); // المتكرر أول
  const zone = (i) => { let z = new Set([i]); for (let d = 0; d < gap; d++) for (const x of [...z]) nbrs(x, n).forEach((y) => z.add(y)); z.delete(i); return z; };
  for (const L of bag) {
    const free = out.map((v, i) => i).filter((i) => out[i] == null && (cnt[L] < 2 || ![...zone(i)].some((j) => out[j] === L)));
    if (!free.length) return null;
    out[free[Math.floor(rnd() * free.length)]] = L;
  }
  return out;
}
function create(mode, p) {
  ls.set(`abjad:prefs:${mode}`, p);
  const b0 = { v: 2, mode, id: rid(), rev: 0, host: null };
  if (mode === "grid") return { ...b0, frame: p.frame === "zig" ? "zig" : "box", size: p.size, names: p.names, colors: p.colors || DEFC, timer: p.timer, cats: p.cats, bells: p.bells, hostPlays: !!p.hostPlays, show: p.show || defShow(), voice: p.voice || { tv: true, one: true }, auto: !!p.auto, picker: 0, autoNext: null, letters: makeLetters(p.size), owner: Array(p.size * p.size).fill(0), started: false, turn: p.first || 0, cur: null, win: null, score: [0, 0], rounds: [0, 0], round: 1, hist: [] };
  if (mode === "room") return { ...b0, teams: p.teams, seconds: p.seconds, total: p.total, cats: p.cats, show: p.show || defShow(), hostPlays: !!p.hostPlays, players: [], phase: "lobby", index: -1, qs: [], t0: 0, dur: p.seconds, frozen: null, buzz: null, blocked: [], jr: false, last: null };
  return { ...b0, level: p.level, self: p.self, seconds: p.seconds, dur: p.seconds, total: p.total, qs: pickMany(p.total, [0, 1, 2, 3, 4]), index: 0, phase: "ask", t0: Date.now(), frozen: null, score: 0, streak: 0, results: [], typed: "" };
}
function save() { if (S) ls.set(HKEY, S); }
function commit() {
  if (!S) return;
  S.rev = (S.rev || 0) + 1;
  if (role === "host") S.host = me;
  save(); publish(); render();
}

// ── تحدي الحروف: القواعد ──────────────────────────────────────────────────
function nbrs(i, N) {
  const r = Math.floor(i / N), c = i % N, odd = r % 2 === 1;
  const d = odd ? [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, 0], [1, 1]] : [[0, -1], [0, 1], [-1, -1], [-1, 0], [1, -1], [1, 0]];
  return d.map(([dr, dc]) => [r + dr, c + dc]).filter(([a, b]) => a >= 0 && b >= 0 && a < N && b < N).map(([a, b]) => a * N + b);
}
function findPath(X, team) { // الفريق الأول أعلى↔أسفل، الثاني يمين↔يسار
  const N = X.size, own = team + 1, par = new Map(), q = [];
  const isStart = (i) => (team === 0 ? Math.floor(i / N) === 0 : i % N === N - 1);
  const isEnd = (i) => (team === 0 ? Math.floor(i / N) === N - 1 : i % N === 0);
  X.owner.forEach((o, i) => { if (o === own && isStart(i)) { par.set(i, -1); q.push(i); } });
  while (q.length) {
    const i = q.shift();
    if (isEnd(i)) { const p = []; for (let x = i; x !== -1; x = par.get(x)) p.push(x); return p; }
    for (const j of nbrs(i, N)) if (X.owner[j] === own && !par.has(j)) { par.set(j, i); q.push(j); }
  }
  return null;
}
function checkWin(X) {
  if (X.win) return;
  for (const t of [0, 1]) { const p = findPath(X, t); if (p) { X.win = { team: t, path: p }; X.rounds[t]++; X.turn = 1 - t; return; } }
}
function snap(X) { X.hist.push({ owner: [...X.owner], turn: X.turn, win: X.win, score: [...X.score], rounds: [...X.rounds] }); if (X.hist.length > 60) X.hist.shift(); }
const midCell = (N) => Math.floor(N / 2) * N + Math.floor(N / 2); // الحرف اللي في وسط اللوحة
function poolFor(X, cell) { const p = BY[X.letters[cell]].filter((k) => X.cats.includes(Q[k][3])); return p.length ? p : BY[X.letters[cell]]; }
function logMsg(X, t, name, text, ok, c) { // سجل كل اللي انكتب من الأجراس (آخر ٦٠)
  X.log = [...(X.log || []), { t, name, text, ok, L: c ? X.letters[c.cell] : "", at: Date.now() }].slice(-60);
  X.last = { ...(X.last || {}), [t]: X.log[X.log.length - 1] };
}
// ── النمط التلقائي: بدون مدير، الشاشة تفتح الأسئلة وتقرأها، والأجراس تختار الحروف وتكتب الأجوبة ──
// بالتلقائي ما فيه مهلات: السؤال ما له وقت لين أحد يضغط الجرس، والحرف الجاي ينتظر لين ينختار ويتأكد
const ringDur = (X) => (X.auto ? Math.max(+X.timer || 0, 12) : X.timer); // بالتلقائي الجواب ينكتب بالجوال فيحتاج وقت أطول شوي
// يختار الحرف الجاي: الشخص اللي جاوب صح بالذات (id)، ولو طلع ينتقل لواحد من فريقه
const canPick = (B, t, id) => !!B?.auto && !B.cur && !B.autoNext && !B.win && B.started !== false && B.picker === t && (!id || !B.pickerId || B.pickerId === id);
const hello = () => ({ t: "hello", role, id: me, team: bellTeam, name: ls.get("abjad:myname") || "" });
const bellSeen = [{}, {}], bootAt = Date.now(); // آخر مرة شفنا فيها كل جوال جرس (لكل فريق): {at, name}
const bellsIn = () => bellSeen.map((o) => Object.values(o).some((x) => Date.now() - x.at < 16000));
function autoTick() {
  if (role !== "host" || !S || S.mode !== "grid" || !S.auto || S.win || (S.host && S.host !== me)) return;
  const now = Date.now(), c = S.cur;
  if (!c) {
    if (ansActive(S)) return;
    if (S.started === false) { // أول سؤال ما يبدأ لين يدخل جوال واحد على الأقل بكل جرس
      const inn = bellsIn(), ok = inn[0] && inn[1], w = ok ? null : inn.map(Number);
      if (JSON.stringify(w) !== JSON.stringify(S.waitBells || null)) { S.waitBells = w; if (!ok) S.autoNext = null; commit(); return; }
      if (!ok) return;
      if (!S.autoNext) { S.autoNext = { cell: midCell(S.size), at: now + 5000 }; commit(); return; } // أول سؤال من الوسط بعد ٥ ثواني
    }
    if (S.autoNext && now >= Math.max(S.autoNext.at, (ui.ansUntil || 0) + 2000)) { const i = S.autoNext.cell; S.autoNext = null; if (!S.owner[i]) { G.open(S, i); if (S.cur) S.cur.by = S.picker || 0; } commit(); return; } // السؤال الجاي بعد نافذة الجواب (٥ ثواني) بثانيتين
    if (!S.autoNext && S.started !== false && S.pickerId && now - bootAt > 12000) { // اللي جاوب صح طلع من الصفحة → الاختيار ينتقل لواحد من فريقه (السؤال ما يبدأ لين أحد يختار ويأكد)
      const seen = bellSeen[S.picker || 0], alive = (id) => seen[id] && now - seen[id].at < 12000;
      if (!alive(S.pickerId)) {
        const alt = Object.entries(seen).filter(([, v]) => now - v.at < 12000).sort((a, b) => b[1].at - a[1].at)[0];
        if (alt) { S.pickerId = alt[0]; S.pickerName = alt[1].name || ""; commit(); }
      }
    }
    return;
  }
  // السؤال بالتلقائي ما له وقت: يخلص بجواب صح، أو إذا الفريقين ضغطوا «ما أعرف»
}
setInterval(autoTick, 300);
const G = {
  open(X, i) { if (X.win || X.owner[i] || X.cur || ((role === "host" || role === "local") && ansActive(X))) return; X.started = true; X.cur = { cell: i, qi: pickFrom(poolFor(X, i)), rev: false, t0: Date.now(), dur: X.bells ? 0 : X.timer, frozen: null, by: X.turn, ring: null, tried: [], all: false }; }, // مع الجرس ما فيه وقت لين أحد يضغط
  other(X) { const c = X.cur; if (!c) return; c.qi = pickFrom(poolFor(X, c.cell), c.qi); Object.assign(c, { rev: false, t0: Date.now(), frozen: null, ring: null, tried: [], check: null, all: false, dur: X.bells ? 0 : X.timer }); },
  reveal(X) { const c = X.cur; if (!c) return; c.rev = !c.rev; if (c.rev && c.frozen == null) c.frozen = remain(c); },
  retime(X) { const c = X.cur; if (!c) return; if (c.ring) { if (c.ring.dur) c.ring.t0 = Date.now(); } else { c.t0 = Date.now(); c.frozen = null; } },
  close(X) { X.cur = null; },
  decide(X, t) {
    if (!X.cur) return;
    snap(X);
    const fl = X.flash && X.flash.ok && X.flash.team === t && Date.now() - (X.flashAt || 0) < 4000 ? { name: X.flash.name, text: X.flash.text } : null;
    X.showAns = { id: rid(), qi: X.cur.qi, t, L: X.letters[X.cur.cell], at: Date.now(), f: fl }; // الجواب يظهر ٥ ثواني بعد كل حكم
    if (t >= 0) { X.owner[X.cur.cell] = t + 1; X.turn = t; X.score[t]++; } else X.turn = 1 - X.turn;
    if (X.auto) { // اللي جاوب صح (بنفسه) يختار الحرف الجاي
      X.picker = t >= 0 ? t : 1 - (X.picker || 0); X.autoNext = null;
      X.pickerId = t >= 0 && fl && X.flash?.by ? X.flash.by : null; X.pickerName = t >= 0 && fl ? fl.name || bellSeen[t][X.flash?.by]?.name || "" : "";
    }
    X.cur = null; checkWin(X);
    if (X.win) fanfare(); else beep(t >= 0 ? 740 : 330);
  },
  // أول من ضغط الجرس: يبدأ له وقت إجابة بنفس وقت السؤال
  ring(X, team, name, at) {
    const c = X.cur;
    if (!X.bells || !c || c.ring || c.rev || c.all || c.tried.includes(team) || remain(c) <= 0) return false;
    c.frozen = remain(c);
    c.ring = { team, name: String(name || "").slice(0, 24), at, t0: Date.now(), dur: ringDur(X), pass: false }; c.check = null;
    return true;
  },
  // ما جاوب أو خلص وقته أو جاوب غلط: الفرصة للفريق الثاني بوقت مفتوح، وإذا غلطوا بعد ينفتح السؤال للجميع
  pass(X) {
    const c = X.cur; if (!c || !c.ring) return;
    c.tried.push(c.ring.team); c.check = null;
    const o = 1 - c.ring.team;
    if (!c.tried.includes(o)) c.ring = { team: o, name: "", at: 0, t0: Date.now(), dur: 0, pass: true }; // الفرصة للثاني بدون وقت
    else { c.ring = null; c.all = true; }
    passSound();
  },
  // كتابة حرة من جوال الجرس بدون سؤال مفتوح: تظهر للكل وتنحفظ بالسجل
  say(X, t, text, name) { text = String(text || "").trim().slice(0, 120); if (!text) return false; logMsg(X, t, String(name || "").slice(0, 24), text, null, null); X.last = { ...(X.last || {}), [t]: X.log[X.log.length - 1] }; return true; },
  // جواب مكتوب من جوال الجرس (أو من المدير): أول جواب صح ياخذ الخلية والنقطة لفريقه
  answer(X, t, text, name, by) {
    const c = X.cur; text = String(text || "").trim().slice(0, 120);
    if (!c || c.rev || X.win || !text) return null;
    if ((c.gave || []).includes(t)) return null; // قالوا ما نعرف
    if (!c.all) {
      if (c.ring) { if (c.ring.team !== t) return null; }
      else if (!X.bells || c.tried.includes(t)) return null;
      else c.ring = { team: t, name: String(name || "").slice(0, 24), at: Date.now(), t0: Date.now(), dur: 0, pass: false }; // كتب الجواب بدون جرس = ضغط الجرس وجاوب
    }
    const ok = matches(text, c.qi), nm = String(name || "").slice(0, 24);
    c.ans = { ...(c.ans || {}), [t]: { text, ok, name: nm } }; c.check = { text, ok };
    X.flash = { id: rid(), team: t, text, ok, name: nm, by: by || "" }; X.flashAt = Date.now();
    logMsg(X, t, nm, text, ok, c);
    if (ok) G.decide(X, t);
    else if (!c.all) G.pass(X);
    return ok;
  },
  giveUp(X, t) { // الفريق ضغط «ما أعرف»
    const c = X.cur; if (!X.auto || !c || c.rev || X.win) return false;
    c.gave = c.gave || []; if (c.gave.includes(t)) return false;
    c.gave.push(t);
    if (c.gave.length > 1) { G.skip(X); return true; }
    if (c.ring?.team === t) G.pass(X); // كان دورهم → الفرصة للفريق الثاني
    else if (!c.tried.includes(t)) c.tried.push(t); // ما يقدرون يضغطون الجرس بعدها
    if (!c.ring && !c.all && c.tried.includes(0) && c.tried.includes(1)) c.all = true;
    return true;
  },
  skip(X) { // الفريقين ما يعرفون: نعرض الجواب ثم سؤال جديد لنفس الحرف
    const c = X.cur; if (!c) return; snap(X);
    X.showAns = { id: rid(), qi: c.qi, t: -1, L: X.letters[c.cell], at: Date.now(), f: null, gave: true };
    X.autoNext = { cell: c.cell, at: Date.now() + ANS_MS + 2000, same: true };
    X.cur = null; beep(330);
  },
  nobody(X) { const c = X.cur; if (!c) return; if (c.ring) c.tried.push(c.ring.team); c.ring = null; c.rev = true; c.frozen = c.frozen ?? remain(c); },
  setCell(X, i, o) { snap(X); X.owner[i] = o; X.win = null; checkWin(X); },
  undo(X) { const h = X.hist.pop(); if (!h) return toast("ما فيه شي ترجع له"); Object.assign(X, h); X.cur = null; },
  turn(X, t) { if (!X.cur) X.turn = t; },
  score(X, t, d) { X.score[t] = Math.max(0, X.score[t] + d); },
  rounds(X, t, d) { X.rounds[t] = Math.max(0, X.rounds[t] + d); },
  round(X) { X.letters = makeLetters(X.size); X.owner = X.owner.map(() => 0); X.cur = null; X.win = null; X.hist = []; X.round++; X.started = false; },
  names(X, a, b) { X.names = [a || X.names[0], b || X.names[1]]; const p = prefs("grid"); p.names = X.names; ls.set("abjad:prefs:grid", p); },
  settings(X, o) { Object.assign(X, o); const p = prefs("grid"); Object.assign(p, o); ls.set("abjad:prefs:grid", p); },
};

// ── تحدي المجالس: القواعد ─────────────────────────────────────────────────
const R = {
  join(X, id, name, team) {
    name = String(name || "").trim().slice(0, 24) || "لاعب";
    const p = X.players.find((x) => x.id === id);
    if (p) { p.name = name; if (X.teams) p.team = team ? 1 : 0; } else X.players.push({ id, name, team: X.teams ? (team ? 1 : 0) : 0, score: 0 });
  },
  kick(X, id) { X.players = X.players.filter((p) => p.id !== id); },
  next(X) {
    if (X.phase === "done") return;
    if (X.index + 1 >= X.total) { X.phase = "done"; fanfare(); return; }
    X.index++;
    if (X.qs[X.index] == null) X.qs[X.index] = pickMany(1, X.cats)[0];
    Object.assign(X, { phase: "ask", t0: Date.now(), dur: X.seconds, frozen: null, buzz: null, blocked: [], jr: false, last: null, typed: null });
  },
  buzz(X, id, at) {
    if (X.phase !== "ask" || X.buzz || X.blocked.includes(id) || remain(X) <= 0 || !X.players.some((p) => p.id === id)) return false;
    X.buzz = id; X.frozen = remain(X); X.phase = "judge"; X.buzzAt = at; return true;
  },
  judge(X, ok) {
    const p = X.players.find((x) => x.id === X.buzz);
    if (ok) { const pts = 10 + Math.ceil(X.frozen || 0); if (p) p.score += pts; X.last = { id: X.buzz, pts }; X.phase = "shown"; }
    else { X.blocked.push(X.buzz); X.buzz = null; X.phase = "ask"; X.t0 = Date.now() - (X.dur - (X.frozen || 0)) * 1000; X.frozen = null; X.jr = false; }
  },
  reveal(X) { if (X.phase === "ask" || X.phase === "judge") { X.frozen = remain(X); X.phase = "shown"; X.last = null; } },
  score(X, id, d) { const p = X.players.find((x) => x.id === id); if (p) p.score = Math.max(0, p.score + d); },
};

// ── سرعة البديهة وتحدي اليوم: القواعد ─────────────────────────────────────
const SP = {
  finish(X, ok, text, rem) {
    const qi = X.qs[X.index], r = Math.max(0, Math.min(X.dur, rem === Infinity || rem == null ? X.dur : rem));
    const pts = ok ? (X.level || 1) * (10 + Math.ceil(r)) : 0;
    X.score += pts; X.streak = ok ? X.streak + 1 : 0;
    X.results.push({ qi, ok, text: text || "", points: pts, elapsed: Math.round(X.dur - r) });
    X.phase = "shown"; X.frozen = r;
    if (ok) beep(880); else beep(300);
  },
  answer(X, text) {
    if (X.phase !== "ask") return;
    const rem = remain(X); text = String(text || "").trim();
    if (!text) return SP.finish(X, false, "", rem);
    if (matches(text, X.qs[X.index])) return SP.finish(X, true, text, rem);
    X.phase = "judge"; X.typed = text; X.frozen = rem;
  },
  reveal(X) { if (X.phase === "ask") { X.phase = "judge"; X.typed = ""; X.frozen = remain(X); } },
  judge(X, ok) { if (X.phase === "judge") SP.finish(X, ok, X.typed, X.frozen); },
  next(X) {
    if (X.phase !== "shown") return;
    if (X.index + 1 >= X.total) { X.phase = "done"; fanfare(); return; }
    Object.assign(X, { index: X.index + 1, phase: "ask", t0: Date.now(), frozen: null, typed: "" });
  },
};

// تحدي اليوم: نفس الأسئلة للجميع حسب تاريخ الرياض
const riyadhDate = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
function seeded(str) { let h = 1779033703 ^ str.length; for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); } return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; }; }
function dailyState() {
  const date = riyadhDate();
  let X = ls.get(`abjad:daily:${date}`);
  if (!X) {
    const r = seeded("abjad-" + date);
    const five = shuffle([0, 1, 2, 3, 4], r).map((c) => { const pool = Q.map((_, i) => i).filter((i) => Q[i][3] === c); return pool[Math.floor(r() * pool.length)]; });
    X = { v: 2, mode: "daily", date, level: 1, self: false, dur: 45, seconds: 45, total: 5, qs: five, index: 0, phase: "intro", t0: 0, frozen: null, score: 0, streak: 0, results: [], typed: "" };
  }
  return X;
}
function saveDaily() {
  if (!D) return;
  ls.set(`abjad:daily:${D.date}`, D);
  if (D.phase === "done") { const h = ls.get("abjad:dailyHist") || {}; if (h[D.date] == null) { h[D.date] = { score: D.score, ok: D.results.filter((x) => x.ok).length }; ls.set("abjad:dailyHist", h); } }
}
function dailySummary() {
  const h = ls.get("abjad:dailyHist") || {}, today = riyadhDate();
  let streak = 0, d = new Date(today + "T12:00:00Z");
  if (!h[today]) d = new Date(d - 864e5);
  while (h[d.toISOString().slice(0, 10)] && streak < 999) { streak++; d = new Date(d - 864e5); }
  return { today, streak, hist: Object.entries(h).sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
}
const leaders = {};

// ── الشبكة ───────────────────────────────────────────────────────────────
let mq = null, online = false, tvSeen = 0, hostSeen = 0, pingT = null, connectedAt = 0;
const pending = []; let pendTimer = null; // ضغطات الجرس اللي تنتظر المقارنة
function pub(k, obj, retain) { if (mq?.connected) mq.publish(`${T}/${k}`, JSON.stringify(obj), { qos: 1, retain: Boolean(retain) }); }
function publish() { if (role === "host" && S) pub("s", S, true); }
function netConnect(onConnect, onMessage) {
  if (typeof mqtt === "undefined") return null;
  const c = mqtt.connect(BROKER, { clientId: "ab_" + rid() + rid(), keepalive: 30, reconnectPeriod: 1500, connectTimeout: 10000, clean: true });
  c.on("connect", () => { online = true; onConnect(c); netUI(); });
  c.on("close", () => { online = false; netUI(); });
  c.on("message", (topic, buf, pkt) => { let m; try { m = JSON.parse(buf.toString()); } catch { return; } onMessage(topic, m, pkt); });
  return c;
}
function connect() {
  if (!room) return;
  mq = netConnect((c) => {
    if (!connectedAt) { connectedAt = Date.now(); if (role === "host" && !S) setTimeout(render, 3300); }
    c.subscribe(`${T}/s`, { qos: 1 });
    if (role === "tv" && V && !V.host) setTimeout(() => { if (V && !V.host) pub("s", V, true); }, 600); // الشاشة تعيد نشر اللعبة لين يستلمها جوال المدير
    if (role === "tv") setTimeout(() => { // ما فيه لعبة محفوظة بالرمز → الشاشة تنشر اللي معروض عليها بإعداداتها، عشان المدير يستلمها بدل الإعدادات الافتراضية
      if (gotState || (urlMode && urlMode !== "grid")) return;
      if (!V || V.mode !== "grid") { const ph = placeholder(), X = create("grid", prefs("grid")); if (ph.letters.length === X.letters.length) X.letters = ph.letters; X.rev = 1; V = X; ls.set(HKEY, X); render(); }
      pub("s", V, true);
    }, 2200);
    if (role === "host") {
      c.subscribe(`${T}/a`, { qos: 1 }); publish();
      if (!S) { // جوال مدير جديد: يطلب اللعبة من شاشة العرض بدل ما يفتح لعبة افتراضية
        let n = 0; const ask = () => { if (S || n++ > 14) return; pub("a", { t: "need", id: me }); setTimeout(ask, 700); }; ask();
        setTimeout(render, 9200);
      }
    } else {
      c.subscribe([`${T}/hb`, `${T}/p/${me}`], { qos: 1 }); if (role === "tv") c.subscribe(`${T}/a`, { qos: 1 });
      pub("a", hello()); ping();
    }
    render();
  }, (topic, m, pkt) => {
    const k = topic.slice(T.length + 1);
    if (k === "s") return onState(m, pkt);
    if (role === "host") { if (k === "a") onAction(m); return; }
    if (k === "a") { if (role === "tv" && m?.t === "need" && V && V.v === 2) { pub("s", V, true); pub("a", hello()); } return; } // المدير طلب اللعبة → الشاشة ترسلها بإعداداتها
    if (k === "hb") { hostSeen = Date.now(); if (bestRtt > 5000 && m.t) clockOff = Date.now() - m.t; netUI(); return; }
    if (k === `p/${me}` && m.t === "pong") { // ضبط الساعة مع جهاز المدير (زي NTP)
      const now = Date.now(), rtt = now - m.c;
      if (rtt <= bestRtt) { bestRtt = rtt; clockOff = (m.c + now) / 2 - m.h; }
      hostSeen = now;
    }
  });
  setInterval(() => {
    if (role === "host") pub("hb", { t: Date.now(), host: me });
    else pub("a", hello());
    netUI();
    if (role === "host") { const tvOk = Date.now() - tvSeen < 20000; document.querySelectorAll(".tvstat").forEach((e) => { e.classList.toggle("ok", tvOk); const t = e.querySelector("span"); if (t) t.textContent = tvOk ? "شاشة العرض متصلة" : "شاشة العرض مو متصلة"; }); }
  }, 5000);
}
function ping() { let n = 0; clearInterval(pingT); const go1 = () => pub("a", { t: "ping", id: me, c: Date.now() }); go1(); pingT = setInterval(() => { go1(); if (++n > 8) { clearInterval(pingT); pingT = setInterval(go1, 15000); } }, 600); }
let gotState = false;
function onState(m, pkt) {
  if (!m) return;
  gotState = true;
  if (m.reset) { if (role === "host") { if (S && S.host !== me) { S = null; ls.del(HKEY); } } else V = null; render(); return; }
  if (m.v !== 2) return;
  if (role === "host") { // جهاز مدير ثاني غيّر الحالة — نمشي على الأحدث
    if (!S || (m.id === S.id && m.rev > S.rev && m.host !== me) || (m.id !== S.id && m.host !== me && (!pkt?.retain || !S.rev))) { S = m; if (!S.host) commit(); else { save(); render(); } }
    return;
  }
  const P = V; V = m;
  if (role === "tv") ls.set(HKEY, m);
  events(P, V);
  render();
}
function events(P, N) { // أصوات وتنبيهات عند تغيّر الحالة
  if (!N || !P || P.id !== N.id) return;
  if (N.mode === "grid") {
    if (N.flash && N.flash.id !== P.flash?.id) { ui.flashUntil = Date.now() + 3500; setTimeout(render, 3600); if (N.flash.ok) beep(880); else beep(300); }
    if (N.win && !P.win) { fanfare(); confetti(); }
    const a = N.cur?.ring, b = P.cur?.ring;
    if (a && (!b || a.team !== b.team || a.t0 !== b.t0)) { if (a.pass) passSound(); else ding(); if (role === "bell" && a.team === bellTeam) buzzMe([300]); }
    if (N.cur?.all && !P.cur?.all) passSound();
  } else if (N.mode === "room") {
    if (N.buzz && N.buzz !== P.buzz) { ding(); if (N.buzz === me) buzzMe([300]); }
    if (N.phase === "done" && P.phase !== "done") { fanfare(); confetti(); }
    if (N.phase === "ask" && P.phase !== "ask") beep(460);
  } else if (N.mode === "speed" && N.phase === "done" && P.phase !== "done") confetti();
}
function onAction(m) {
  if (!m || typeof m !== "object") return;
  if (m.t === "hello") { if (m.role === "bell") { bellSeen[m.team ? 1 : 0][m.id] = { at: Date.now(), name: String(m.name || "").slice(0, 24) }; autoTick(); } if (m.role === "tv") { const first = Date.now() - tvSeen > 15000; tvSeen = Date.now(); if (first) { publish(); render(); } } return; }
  if (m.t === "bye") { if (m.role === "bell") { delete bellSeen[m.team ? 1 : 0][m.id]; autoTick(); } return; } // جوال جرس سكّر الصفحة
  if (m.t === "ping") { pub(`p/${m.id}`, { t: "pong", c: m.c, h: Date.now() }); return; }
  if (!S || (S.host && S.host !== me)) return; // فيه جهاز مدير ثاني هو المسؤول
  if (m.t === "ring" || m.t === "buzz") { // نجمع الضغطات 350ms ونختار الأسبق بوقت الضغطة الفعلي
    pending.push(m);
    if (!pendTimer) pendTimer = setTimeout(settleRings, 180);
    return;
  }
  if (m.t === "giveup" && S.mode === "grid") {
    const t = m.team ? 1 : 0;
    if (G.giveUp(S, t)) { if (S.cur) { toast(`فريق ${S.names[t]}: ما نعرف`); beep(300, 0.15); } else toast("الفريقين ما يعرفون — سؤال جديد لنفس الحرف"); commit(); }
    return;
  }
  if (m.t === "pick" && S.mode === "grid") { // فريق الدور اختار الحرف الجاي من جواله
    const t = m.team ? 1 : 0, i = +m.cell;
    if (!canPick(S, t, m.id) || !(i >= 0 && i < S.owner.length) || S.owner[i]) return;
    S.autoNext = { cell: i, at: Math.max(Date.now() + 2500, (S.showAns?.at || 0) + ANS_MS + 2000) };
    toast(`فريق ${S.names[t]} اختار حرف «${S.letters[i]}»`); beep(660, 0.15); commit(); return;
  }
  if (m.t === "ganswer" && S.mode === "grid") { // جواب مكتوب من جوال جرس
    const t = m.team ? 1 : 0;
    if (!S.cur) { if (G.say(S, t, m.text, m.name)) commit(); return; } // ما فيه سؤال → كتابة حرة تظهر للكل
    const ok = G.answer(S, t, m.text, m.name, m.id);
    if (ok == null) return;
    toast(`${S.names[t]}${m.name ? " (" + m.name + ")" : ""}: «${String(m.text).slice(0, 40)}» ${ok ? "صح" : "خطأ"}`); if (ok) { beep(880); if (S.win) confetti(); } else beep(300);
    ui.flashUntil = Date.now() + 3500; setTimeout(render, 3600); commit(); return;
  }
  if (m.t === "join" && S.mode === "room") { R.join(S, m.id, m.name, m.team); commit(); }
  if (m.t === "answer" && S.mode === "room" && S.hostPlays && S.phase === "judge" && S.buzz === m.id) { // اللاعب كتب جوابه من جواله
    const ok = matches(m.text, S.qs[S.index]), nm = S.players.find((x) => x.id === m.id)?.name || "لاعب";
    S.typed = { id: m.id, text: String(m.text).slice(0, 120), ok }; R.judge(S, ok);
    toast(`${nm}: «${m.text}» ${ok ? "صح" : "خطأ"}`); if (ok) beep(880); else beep(300);
    commit();
  }
}
function settleRings() {
  pendTimer = null;
  const list = pending.splice(0).sort((a, b) => (a.at || 0) - (b.at || 0));
  for (const m of list) {
    if (S.mode === "grid" && m.t === "ring" && G.ring(S, m.team ? 1 : 0, m.name, m.at)) { hostAlert(S.names[S.cur.ring.team], m.name); commit(); return; }
    if (S.mode === "room" && m.t === "buzz" && R.buzz(S, m.id, m.at)) { hostAlert(S.players.find((x) => x.id === m.id)?.name || "لاعب"); commit(); return; }
  }
}
function hostAlert(who, name) { ding(); buzzMe([250, 80, 250]); toast(`⟦bell⟧ ${who}${name ? " — " + name : ""} ضغط أسرع`); }
function netUI() {
  const hostGone = ["tv", "bell", "player"].includes(role) && V?.host && hostSeen > 0 && Date.now() - hostSeen > 30000;
  $net.textContent = room && !online ? "ما فيه اتصال بالإنترنت… نحاول" : hostGone ? "جوال مدير اللعبة مو متصل — ننتظره" : "";
  $net.className = $net.textContent ? "on" : "";
}

// ── أجزاء الواجهة ────────────────────────────────────────────────────────
const NAV = (title, tools = "") => `<header><nav class="wrap"><a class="logo" href="${base}">أبجد<span>✦</span></a>${title ? `<div class="navtitle">${title}</div>` : ""}<div class="tools">${tools}</div></nav></header>`;
const FRAMEBTN = `<button data-a="frameSwap" title="تغيير شكل الإطار">⟦cells⟧</button>`;
const TOOLS = (extra = "") => `${isTV || (role === "local" && location.hash === "#board") ? `<button data-a="voices" title="صوت القارئ">⟦speak⟧</button>` : ""}${isTV ? `<button data-a="qzoom" data-d="-0.1" title="تصغير خط السؤال">أ−</button><button data-a="qzoom" data-d="0.1" title="تكبير خط السؤال">أ+</button>` : ""}${extra}<button data-a="mute" title="${muted ? "تشغيل الصوت" : "كتم الصوت"}">${muted ? "⟦mute⟧" : "⟦vol⟧"}</button><button data-a="full" title="ملء الشاشة">⟦max⟧</button><button data-a="home" title="الرئيسية">⟦home⟧</button>`;
const FEED = `mailto:${MAIL}?subject=${encodeURIComponent("شاركنا رأيك — أبجد")}`;
const FOOT = `<footer><div class="wrap"><p>أُعدّ هذا العمل ابتغاء الأجر وعموم النفع، ويُسمح بنشره ومشاركته مجانًا للأغراض غير التجارية. لا تنسوا صاحبه من دعائكم 🤍</p><span><a href="#bank">⟦book⟧ بنك الأسئلة</a> · <a href="${FEED}">⟦msg⟧ شاركنا رأيك</a></span></div><div class="wrap contact"><a href="mailto:${MAIL}">⟦mail⟧ للتواصل <bdi dir="ltr">${MAIL}</bdi></a><a href="https://abjad-huruf.muj758.chatgpt.site" target="_blank" rel="noopener">الموقع الأصلي ⟦ext⟧</a></div></footer>`;
const timeTag = (x) => (x && x.dur ? `<span class="time" data-timer>⟦timer⟧ ${ar(Math.ceil(remain(x)))}</span>` : "");
const barTag = (x) => (x && x.dur ? `<div class="bar"><i data-bar></i></div>` : "");
// صورة الجواب (مختارة ومراجعة، من ويكيبيديا) تظهر فوق الجواب وقت كشفه — مو كل الأجوبة لها صورة
let IMGS = {};
fetch("images.json?v=1").then((r) => r.json()).then((j) => { IMGS = j || {}; render.last = null; render(); }).catch(() => {});
const bigOf = (u) => (u && /\/thumb\//.test(u) && /\/500px-/.test(u) ? u.replace("/500px-", "/960px-") : "");
const BIGBAD = new Set(), PRE = new Set();
function preImg(qi) {
  const u = IMGS[Q[qi]?.[5]]; if (!u || PRE.has(qi)) return; PRE.add(qi);
  const b = bigOf(u), im = new Image(); im.referrerPolicy = "no-referrer";
  im.onerror = () => { if (b && im.src === b) { BIGBAD.add(qi); im.src = u; } };
  im.src = b || u;
}
const ansImg = (qi) => {
  const u = IMGS[Q[qi][5]]; if (!u) return "";
  const b = bigOf(u), src = b && !BIGBAD.has(qi) ? b : u;
  return `<img class="ansimg" src="${esc(src)}" data-s="${esc(u)}" alt="" referrerpolicy="no-referrer" onerror="if(this.dataset.s&&this.src!==this.dataset.s){this.src=this.dataset.s}else{this.remove()}">`;
};
const solTag = (qi) => `${ansImg(qi)}<div class="sol"><small>الجواب</small>${esc(Q[qi][2])}</div>`;
const flagBtn = (qi) => `<button class="flag" data-a="report" data-q="${qi}">⟦flag⟧ بلاغ</button>`;
const stat = (ok, yes, no) => `<span class="status tvstat${ok ? " ok" : ""}"><i></i><span>${ok ? yes : no}</span></span>`;

function hexPts(cx, cy, r) { const p = []; for (let k = 0; k < 6; k++) { const a = (Math.PI / 180) * (60 * k - 90); p.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`); } return p.join(" "); }
// ── رسم اللوحة: شكلين للإطار — «مستقيم» (box) أو «متصل بالخلايا» (zig) يمشي مع حواف السداسيات
const HR = 50, HW = Math.sqrt(3) * HR;
const cellXY = (i, N) => { const row = Math.floor(i / N), col = i % N; return [HW / 2 + col * HW + (row % 2 ? HW / 2 : 0), HR + row * 1.5 * HR]; };
// شكل الإطار الفعلي: شاشة العرض تقدر تبدّله محليًا، ويلغى التبديل لو غيّره المدير من الإعدادات
const frameOf = (B) => { if (role === "tv") { const o = ls.get("abjad:tvframe"); if (o && o.base === (B.frame || "box")) return o.f; } return B.frame === "zig" ? "zig" : "box"; };
function boardGeom(B) {
  const N = B.size, zig = frameOf(B) === "zig";
  const band = 26, pad = 8, off = band + pad, bw = N * HW + HW / 2, bh = 2 * HR + (N - 1) * 1.5 * HR;
  const base = { zig, off, offY: off, band, VW: bw + 2 * off, VH: bh + 2 * off };
  if (!zig) return base;
  // نفس الإطار المستقيم بالضبط، بس الحافة الداخلية للطرف تمشي مع شكل السداسيات وبينها وبين الخلايا نفس الفراغ
  const c30 = Math.cos(Math.PI / 6), R1 = (HR * 0.985 * c30 + pad) / c30, ang = (k) => ((60 * k - 90) * Math.PI) / 180;
  const V = (i, k) => { const [x, y] = cellXY(i, N); return [off + x + R1 * Math.cos(ang(k)), off + y + R1 * Math.sin(ang(k))]; }; // k: 0 فوق، 1 أعلى يمين، 2 أسفل يمين، 3 تحت، 4 أسفل يسار، 5 أعلى يسار
  const X = (p1, p2, p3, p4) => { // نقطة التقاء خطين (عشان الحافة تطلع نظيفة بدون شظايا)
    const d = (p1[0] - p2[0]) * (p3[1] - p4[1]) - (p1[1] - p2[1]) * (p3[0] - p4[0]); if (Math.abs(d) < 1e-6) return p2;
    const t = ((p1[0] - p3[0]) * (p3[1] - p4[1]) - (p1[1] - p3[1]) * (p3[0] - p4[0])) / d; return [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])];
  };
  const last = N - 1, top = [V(0, 5)], bot = [V(last * N, 4)], L = [], R = [];
  for (let c = 0; c < N; c++) { top.push(V(c, 0)); if (c < last) top.push(X(V(c, 0), V(c, 1), V(c + 1, 5), V(c + 1, 0))); else top.push(V(c, 1)); }
  for (let c = 0; c < N; c++) { const i = last * N + c; bot.push(V(i, 3)); if (c < last) bot.push(X(V(i, 3), V(i, 2), V(i + 1, 4), V(i + 1, 3))); else bot.push(V(i, 2)); }
  // الجوانب: عند التقاء الصفين الحافة تمشي مع الضلع العمودي للصف اللي داخل، والضلع المائل للصف اللي بارز (بدون درجات)
  const yOn = (p, q, x) => p[1] + ((x - p[0]) * (q[1] - p[1])) / (q[0] - p[0]);
  const side = (col, up, low, tip, topK) => { // up/low: رأس الضلع العمودي فوق وتحت، tip: رأس تحت الخلية، topK: رأس فوقها
    const out = [];
    for (let r = 0; r < N; r++) {
      const i = r * N + col, U = V(i, up), D = V(i, low);
      if (r > 0 && out.skipUp) { out.skipUp = false; } else out.push(U);
      out.push(D);
      if (r < last) {
        const j = i + N, U2 = V(j, up), inward = col === 0 ? U2[0] > D[0] : U2[0] < D[0];
        if (inward) { out.pop(); out.push(D, [U2[0], yOn(D, V(i, tip), U2[0])]); out.skipUp = true; } // الصف الجاي داخل
        else { out.pop(); out.push([D[0], yOn(V(j, topK), U2, D[0])]); } // الصف الجاي بارز
      }
    }
    return out;
  };
  L.push(...side(0, 5, 4, 3, 0)); R.push(...side(last, 1, 2, 3, 0));
  const clampP = (p) => [Math.max(band, Math.min(base.VW - band, p[0])), Math.max(band, Math.min(base.VH - band, p[1]))]; // ما يطلع عن سماكة الطرف
  return { ...base, top: top.map(clampP), bot: bot.map(clampP), L: L.map(clampP), R: R.map(clampP) };
}
const P = (arr) => arr.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
function boardSVG(B, tap) {
  const N = B.size, g = boardGeom(B), { VW, VH } = g;
  const route = new Set(B.win?.path || []), cur = B.cur?.cell, mid = B.started === false && !B.cur ? midCell(N) : -1;
  let s = `<svg viewBox="0 0 ${VW.toFixed(1)} ${VH.toFixed(1)}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="لوحة الحروف"><rect class="bg" width="${VW.toFixed(1)}" height="${VH.toFixed(1)}"/>`;
  if (g.zig) {
    // زوايا مائلة مثل الإطار المستقيم: كل طرف من زاوية اللوحة لين أول/آخر خلية
    const TL = [0, 0], TR = [VW, 0], BL = [0, VH], BR = [VW, VH], Ls = g.L[0], Le = g.L[g.L.length - 1], Rs = g.R[0], Re = g.R[g.R.length - 1];
    s += `<polygon class="band1" points="${P([TL, TR, Rs, ...g.top.slice().reverse(), Ls])}"/><polygon class="band1" points="${P([BL, Le, ...g.bot, Re, BR])}"/>`;
    s += `<polygon class="band2" points="${P([TL, ...g.L, BL])}"/><polygon class="band2" points="${P([TR, ...g.R, BR])}"/>`;
    // حد نحيف أغمق من جهة السداسيات فقط
    s += `<polyline class="edge1" points="${P(g.top)}"/><polyline class="edge1" points="${P(g.bot)}"/><polyline class="edge2" points="${P(g.L)}"/><polyline class="edge2" points="${P(g.R)}"/>`;
  } else {
    const b = g.band;
    s += `<polygon class="band1" points="0,0 ${VW},0 ${VW - b},${b} ${b},${b}"/><polygon class="band1" points="0,${VH} ${VW},${VH} ${VW - b},${VH - b} ${b},${VH - b}"/>`;
    s += `<polygon class="band2" points="0,0 ${b},${b} ${b},${VH - b} 0,${VH}"/><polygon class="band2" points="${VW},0 ${VW - b},${b} ${VW - b},${VH - b} ${VW},${VH}"/>`;
    s += `<polyline class="edge1" points="${b},${b} ${VW - b},${b}"/><polyline class="edge1" points="${b},${VH - b} ${VW - b},${VH - b}"/><polyline class="edge2" points="${b},${b} ${b},${VH - b}"/><polyline class="edge2" points="${VW - b},${b} ${VW - b},${VH - b}"/>`;
  }
  for (let i = 0; i < N * N; i++) {
    let [cx, cy] = cellXY(i, N); cx += g.off; cy += g.offY;
    const cls = `hx o${B.owner[i]}${route.has(i) ? " route" : ""}${i === cur ? " cur" : ""}${tap ? " tap" : ""}${i === mid ? " start" : ""}`;
    s += `<g class="${cls}" data-cell="${i}"><polygon class="rim" points="${hexPts(cx, cy, HR * 0.985)}"/><polygon class="in" points="${hexPts(cx, cy, HR * 0.93)}"/><text x="${cx.toFixed(1)}" y="${(cy + 15).toFixed(1)}">${B.letters[i]}</text></g>`;
  }
  return `${s}</svg>`;
}
const ratio = (B) => { const g = boardGeom(B); return (g.VW / g.VH).toFixed(3); };
const frame = (B, tap) => `<div class="frame${frameOf(B) === "zig" ? " zig" : ""}" style="--ar:${ratio(B)}">${boardSVG(B, tap)}</div>`;
function teamCard(B, t, tap) {
  const attrs = tap ? ` data-a="turn" data-t="${t}"` : "", tag = tap ? "button" : "div";
  const cells = B.owner.filter((o) => o === t + 1).length;
  return `<${tag} class="team team${t + 1}${B.turn === t && !B.win && !B.bells ? " current" : ""}${B.cur?.ring?.team === t ? " current" : ""}"${attrs}><strong>${esc(B.names[t])}</strong><b>${ar(B.score[t])}</b><span>${t === 0 ? "⟦updown⟧" : "⟦leftright⟧"}</span><em class="mini">⟦hex⟧ ${ar(cells)} · ⟦trophy⟧ ${ar(B.rounds[t])}</em></${tag}>`;
}
function headline(B) {
  if (B.auto && !B.cur && !B.win) {
    if (B.started === false && B.waitBells) { const miss = [0, 1].filter((t) => !B.waitBells[t]); return `<h2>${miss.length > 1 ? "ننتظر كل فريق يدخل بجوال على الجرس" : `ننتظر <em class="ink${miss[0] + 1}">فريق ${esc(B.names[miss[0]])}</em> يدخل على الجرس`}</h2><small>صوّروا باركود جرس فريقكم — اللعبة تبدأ أول ما يدخل جوال بكل جرس</small>`; }
    if (B.started === false) return `<h2>السؤال الأول من حرف «<em class="ink1">${esc(B.letters[midCell(B.size)])}</em>» اللي في الوسط</h2><small>يبدأ بعد لحظات · النمط التلقائي</small>`;
    if (B.autoNext?.same) return `<h2>سؤال جديد لنفس الحرف «<em class="ink${(B.picker || 0) + 1}">${esc(B.letters[B.autoNext.cell])}</em>»</h2><small>يبدأ بعد لحظات</small>`;
    if (B.autoNext) return `<h2>السؤال الجاي: حرف «<em class="ink${(B.picker || 0) + 1}">${esc(B.letters[B.autoNext.cell])}</em>»</h2><small>يبدأ بعد لحظات</small>`;
    return `<h2>دور <em class="ink${(B.picker || 0) + 1}">فريق ${esc(B.names[B.picker || 0])}</em> يختار الحرف</h2><small>${B.pickerName ? `يختاره ${esc(B.pickerName)} من جواله` : "من جوال الجرس"} — السؤال الجاي يبدأ بعد ما يأكّد</small>`;
  }
  if (B.win) return `<div class="win">⟦trophy⟧ فاز فريق <em class="ink${B.win.team + 1}">${esc(B.names[B.win.team])}</em>! ⟦trophy⟧</div><small>الجولة ${ar(B.round)}</small>`;
  const L = B.cur ? B.letters[B.cur.cell] : "";
  if (B.started === false && !B.cur) return `<h2>البداية من حرف «<em class="ink1">${esc(B.letters[midCell(B.size)])}</em>» اللي في الوسط</h2><small>الجولة ${ar(B.round)}</small>`;
  if (B.bells) return `<h2>${L ? `سؤال حرف «<em class="ink1">${esc(L)}</em>»` : "اختاروا حرفًا من اللوحة"}</h2><small>الجولة ${ar(B.round)}</small>`;
  return `<h2>دور <em class="ink${B.turn + 1}">${esc(B.names[B.turn])}</em></h2><small>${L ? "سؤال حرف «" + L + "»" : "اختر حرفًا من اللوحة"} · الجولة ${ar(B.round)}</small>`;
}
// دائرة الجرس: نص بنص قبل الضغط، وتتعبى بلون الفريق اللي ضغط أسرع
const who = (B, t, name) => `فريق ${esc(B.names[t])}${name ? " — " + esc(name) : ""}`;
const zoomQ = () => `<div class="qzoomin"><button data-a="qzoom" data-d="-0.1" title="تصغير خط السؤال">أ−</button><span>${ar(Math.round((ls.get("abjad:qzoom") || 1) * 100))}٪</span><button data-a="qzoom" data-d="0.1" title="تكبير خط السؤال">أ+</button></div>`;
const zoomAll = (B) => `<div class="qzoomin host"><small>حجم السؤال على الشاشات</small><button data-a="qsizeAll" data-d="-0.1">أ−</button><span>${ar(Math.round((B.qsize || 1) * 100))}٪</span><button data-a="qsizeAll" data-d="0.1">أ+</button></div>`;
const ANS_MS = 5000;
function ansActive(X) { // نافذة الجواب (٥ ثواني) بعد الحكم: على شاشة العرض والشاشة الواحدة، وعلى جوال المدير شاشة بيضاء تمنع فتح سؤال جديد
  const a = X?.mode === "grid" ? X.showAns : null; if (!a) return false;
  if (a.id !== ui.ansId) {
    ui.ansId = a.id; const age = (role === "host" || role === "local" ? Date.now() : Date.now() - clockOff) - a.at;
    ui.ansUntil = age > -4000 && age < ANS_MS + 2500 ? Date.now() + ANS_MS : 0; // ٥ ثواني كاملة من لحظة ما يظهر على هذا الجهاز (ما نعتمد على فرق الساعات)
    if (ui.ansUntil) setTimeout(() => { render.last = null; render(); }, ui.ansUntil - Date.now() + 30);
  }
  return Date.now() < (ui.ansUntil || 0);
}
let $ovl = null, ovKey = "";
function syncOverlay(X) {
  const on = X?.mode === "grid" && ansActive(X) && role !== "bell" && role !== "player", k = on ? X.showAns.id : "";
  if (k === ovKey) return; ovKey = k;
  if (!$ovl) { $ovl = document.createElement("div"); $ovl.id = "ovl"; document.body.appendChild($ovl); }
  $ovl.innerHTML = on ? icons(ansOverlay(X)) : "";
}
function ansOverlay(X) {
  if (role === "bell" || role === "player" || !ansActive(X)) return ""; // جوالات الجرس ما تغطيها (عشان يختارون الحرف الجاي)
  const a = X.showAns, left = Math.max(0, ui.ansUntil - Date.now());
  const res = a.t >= 0 ? `<div class="ares good t${a.t + 1}">⟦check⟧ الخلية لفريق ${esc(X.names[a.t])}${a.f?.name ? " — " + esc(a.f.name) : ""}</div>` : a.gave ? `<div class="ares">الفريقين ما عرفوا — سؤال جديد لنفس الحرف</div>` : `<div class="ares">ما أحد عرف الجواب</div>`;
  return `<div class="ansov${role === "host" && !AUTO ? " host" : ""}${IMGS[Q[a.qi][5]] ? " withimg" : ""}"><div class="ansbox2"><div class="ahead"><span class="lt t${Math.max(0, a.t) + 1}">${esc(a.L || "")}</span>${res}</div>${solTag(a.qi)}${a.f?.text && a.f.text !== Q[a.qi][2] ? `<p class="note">كتبوا: «${esc(a.f.text)}»</p>` : ""}<div class="abar"><i style="animation-duration:${left}ms"></i></div></div></div>`;
}
function flashTag(B) { // نتيجة آخر جواب مكتوب تظهر ثواني
  const f = B.flash; if (!f || Date.now() > (ui.flashUntil || 0) || (f.ok && ansActive(B))) return "";
  return `<div class="flash ${f.ok ? "good" : "bad"} t${f.team + 1}"><b>${who(B, f.team, f.name)}</b><span>${esc(f.text)}</span><em>${f.ok ? "⟦check⟧ صح" : "⟦x⟧ خطأ"}</em></div>`;
}
function ansBox(B, t, a) { // مستطيل فريق: اسم الفريق — اسم الشخص، وتحته اللي كتبه وصح/خطأ. الضغط يفتح السجل
  const st = a ? (a.ok === true ? " good" : a.ok === false ? " bad" : "") : "";
  return `<button class="ansbox t${t + 1}${st}" data-a="logOpen" data-t="${t}"><b>${a ? who(B, t, a.name) : "فريق " + esc(B.names[t])}</b><span>${a ? esc(a.text) : "…"}</span>${a && a.ok != null ? `<em>${a.ok ? "⟦check⟧ صح" : "⟦x⟧ خطأ"}</em>` : ""}</button>`;
}
function ansRow(B) { // وقت السؤال: مستطيلين فوق
  const c = B.cur; if (!c || !B.bells) return "";
  return `<div class="ansrow">${[0, 1].map((t) => ansBox(B, t, c.ans?.[t])).join("")}</div>`;
}
function voicesModal() { // اختيار صوت القارئ لهذا الجهاز
  if (!ui.voices) return "";
  const vs = TTS.list().slice().sort((a, b) => TTS.score(b) - TTS.score(a)), cur = useRec() ? "rec" : TTS.voice?.name, rate = +(ls.get("abjad:rate") || 0.95);
  const good = (v) => /natural|online|neural|premium|enhanced|siri/i.test(v.name);
  return `<div class="modal" data-a="voicesClose"><div class="qbox" data-stop><h3>⟦speak⟧ صوت القارئ في هذا الجهاز</h3>
    <div class="vlist"><button class="vitem${cur === "rec" ? " on" : ""}" data-a="voicePick" data-v="rec"><b>صوت أبجد المسجّل</b><small>واضح ويشتغل بنفس الشكل على كل الأجهزة · مستحسن</small></button></div>
    <p class="note" style="margin:0">أو صوت من أصوات هذا الجهاز:</p>
    ${vs.length ? `<div class="vlist">${vs.map((v) => `<button class="vitem${v.name === cur ? " on" : ""}" data-a="voicePick" data-v="${esc(v.name)}"><b>${esc(v.name)}</b><small>${esc(v.lang)}${good(v) ? " · صوت طبيعي" : ""}</small></button>`).join("")}</div>` : `<p class="note">ما لقينا صوت عربي في هذا الجهاز.</p>`}
    <div class="fld"${cur === "rec" ? ' style="display:none"' : ""}><b>سرعة القراءة</b><div class="secin"><input type="range" min="0.7" max="1.2" step="0.05" value="${rate}" id="rateIn"><span id="rateOut">${ar(Math.round(rate * 100))}٪</span></div></div>
    <button class="btn" data-a="voiceTest">⟦vol⟧ جرّب الصوت</button>
    <div class="vtips"><b>تبي صوت أوضح؟</b>
      <p>لابتوب ويندوز: افتح الموقع بمتصفح Microsoft Edge، فيه أصوات طبيعية مجانية (Hamed وZariyah).</p>
      <p>آيفون وآيباد: الإعدادات ← تسهيلات الاستخدام ← المحتوى المنطوق ← الأصوات ← العربية، ونزّل صوت «ماجد» المحسّن، وبعدين ارجع هنا واختاره.</p>
      <p>ماك: إعدادات النظام ← تسهيلات الاستخدام ← المحتوى المنطوق ← صوت النظام ← إدارة الأصوات، ونزّل صوت عربي محسّن.</p></div>
    <button class="btn line sm" data-a="voicesClose">إغلاق</button></div></div>`;
}
function logModal(B) { // سجل اللي انكتب من الأجراس
  if (ui.log == null || !B) return "";
  const list = (B.log || []).slice().reverse().filter((m) => ui.log === -1 || m.t === ui.log);
  return `<div class="modal" data-a="logClose"><div class="qbox" data-stop><h3>⟦book⟧ سجل الأجوبة${ui.log >= 0 ? " — فريق " + esc(B.names[ui.log]) : ""}</h3>
    <div class="seg mini">${[[-1, "الكل"], [0, B.names[0]], [1, B.names[1]]].map(([v, l]) => `<button class="${ui.log === v ? "on" : ""}" data-a="logOpen" data-t="${v}">${esc(l)}</button>`).join("")}</div>
    <div class="loglist">${list.length ? list.map((m) => `<div class="logit t${m.t + 1}${m.ok === true ? " good" : m.ok === false ? " bad" : ""}"><b>${who(B, m.t, m.name)}${m.L ? ` · حرف «${esc(m.L)}»` : ""}</b><span>${esc(m.text)}</span>${m.ok != null ? `<em>${m.ok ? "⟦check⟧ صح" : "⟦x⟧ خطأ"}</em>` : ""}</div>`).join("") : `<p class="note">ما انكتب شي للحين</p>`}</div>
    <button class="btn line sm" data-a="logClose">إغلاق</button></div></div>`;
}
function ringCircle(B, big) { // جرسين صغار تحت السؤال: الاثنين مطفيين، واللي يضغط أول يولع جرسه بلون فريقه
  const c = B.cur; if (!B.bells || !c || c.rev) return "";
  const r = c.ring, tap = role === "local" && !r && !c.all;
  const bell = (t) => {
    const lit = r && r.team === t, tried = c.tried.includes(t) && !lit, gave = (c.gave || []).includes(t), open = !gave && (c.all || (!r && !tried && c.tried.length === 1));
    const st = lit ? " lit" : tried || gave ? " out" : open ? " open" : "";
    const tag = tap && !tried ? "button" : "div", act = tap && !tried ? ` data-a="ringLocal" data-t="${t}"` : "";
    return `<${tag} class="bellx t${t + 1}${st}"${act}><span class="disc">${BELL_FILL}</span><b>${esc(B.names[t])}</b>${lit && r.name ? `<small>${esc(r.name)}</small>` : gave ? `<small>ما يعرفون</small>` : tried ? `<small>جاوبوا غلط</small>` : ""}</${tag}>`;
  };
  let msg;
  if (r) msg = r.pass ? `الدور عند <b class="ink${r.team + 1}">${esc(B.names[r.team])}</b>` : `<b class="ink${r.team + 1}">${esc(B.names[r.team])}</b> ضغطوا أسرع ${timeTag(r)}`;
  else if (c.all) msg = "الجواب مفتوح للجميع";
  else if (c.tried.length === 1) msg = `الفرصة لفريق <b class="ink${2 - c.tried[0]}">${esc(B.names[1 - c.tried[0]])}</b>`;
  else msg = tap ? "اضغطوا جرس فريقكم" : "بانتظار الجرس";
  return `<div class="bells2${big ? " big" : ""}${r ? " has" : ""}"><div class="pairb">${bell(0)}${bell(1)}</div><p class="bmsg">${msg}</p></div>`;
}
function qhead(B, c) {
  const team = c.ring ? c.ring.team : c.by, L = B.letters[c.cell];
  const lab = c.rev ? "انكشف الجواب" : c.all ? "الجواب مفتوح للجميع" : !B.bells ? esc(B.names[c.by]) : c.ring ? (c.ring.pass ? "الفرصة لفريق " : "سبق بالجرس · ") + esc(B.names[c.ring.team]) : c.tried.length === 1 ? "الفرصة لفريق " + esc(B.names[1 - c.tried[0]]) : "جرس الفريقين";
  return `<div class="qhead"><span class="lt t${team + 1}">${esc(L)}</span><span>${lab}<br><span class="cat">${esc(CATS[Q[c.qi][3]])}</span></span>${c.ring || c.rev ? "" : timeTag(c)}</div>`;
}
// أزرار الحكم بعد الجرس (للمدير وللشاشة الواحدة)
function ringControls(B) {
  const c = B.cur, r = c.ring, n = esc(B.names[r.team]);
  if (r.pass) return `<div class="judgebox"><p><b class="ink${r.team + 1}">${n}</b> دورهم</p><div class="pair"><button class="btn t${r.team + 1}" data-a="decide" data-t="${r.team}">⟦check⟧ صح</button><button class="btn red" data-a="pass">⟦x⟧ غلط</button></div></div>`;
  return `<div class="judgebox"><p><b class="ink${r.team + 1}">${n}</b> ضغطوا الجرس</p>
    <div class="pair"><button class="btn t${r.team + 1}" data-a="decide" data-t="${r.team}">⟦check⟧ صح</button><button class="btn red" data-a="pass">⟦x⟧ غلط</button></div></div>`;
}
const allControls = (B) => `<div class="judgebox"><p>مفتوح للجميع — مين جاوب صح؟</p><div class="pair"><button class="btn t1" data-a="decide" data-t="0">⟦check⟧ ${esc(B.names[0])}</button><button class="btn t2" data-a="decide" data-t="1">⟦check⟧ ${esc(B.names[1])}</button></div><div class="pair"><button class="btn red" data-a="other">⟦redo⟧ سؤال جديد</button><button class="btn line" data-a="reveal">⟦eye⟧ اكشف الجواب</button></div></div>`;

// ── الصفحة الرئيسية ──────────────────────────────────────────────────────
const COVER_ART = `<svg viewBox="0 0 560 370" aria-hidden="true"><g fill="none" stroke="white" opacity=".35" stroke-width="1.3"><ellipse cx="275" cy="191" rx="260" ry="108" transform="rotate(-22 275 191)" stroke-dasharray="6 6"/><circle cx="279" cy="183" r="171" opacity=".4"/><circle cx="279" cy="183" r="148" opacity=".45"/></g><path d="M87 94l-24 -13m34 -1L85 52m28 23L111 60M451 271l28 10m-36 5l14 23m-33 -12l3 12" stroke="#B6D43A" stroke-width="5" stroke-linecap="round" fill="none"/><path transform="translate(435 56) scale(1.2)" d="M0 -23Q2 -2 20 0Q2 2 0 23Q-2 2 -20 0Q-2 -2 0 -23" fill="#B6D43A"/><path transform="translate(464 79) scale(0.45)" d="M0 -23Q2 -2 20 0Q2 2 0 23Q-2 2 -20 0Q-2 -2 0 -23" fill="white"/><path transform="translate(82 278) scale(0.95)" d="M0 -23Q2 -2 20 0Q2 2 0 23Q-2 2 -20 0Q-2 -2 0 -23" fill="white"/><path transform="translate(106 297) scale(0.5)" d="M0 -23Q2 -2 20 0Q2 2 0 23Q-2 2 -20 0Q-2 -2 0 -23" fill="#B6D43A"/><path transform="translate(509 200) scale(0.6)" d="M0 -23Q2 -2 20 0Q2 2 0 23Q-2 2 -20 0Q-2 -2 0 -23" fill="#B6D43A"/><path transform="translate(214 23) scale(0.4)" d="M0 -23Q2 -2 20 0Q2 2 0 23Q-2 2 -20 0Q-2 -2 0 -23" fill="white"/><g fill="#B6D43A"><circle cx="51" cy="205" r="4"/><circle cx="350" cy="344" r="4"/><circle cx="496" cy="104" r="5"/></g></svg>`;
const ICONS = { grid: "⟦hex⟧", speed: "⟦zap⟧", room: "⟦users⟧", daily: "⟦cal⟧" };
const STEPS = `<div class="steps">
  <div><b>١</b><article><h3>قسّموا الفرق</h3><p>الأزرق يصل أعلى اللوحة بأسفلها، والأخضر يصل اليمين باليسار.</p></article></div>
  <div><b>٢</b><article><h3>اختاروا حرفًا</h3><p>يختار الفريق حرفًا ويجيب عن سؤال تبدأ إجابته بهذا الحرف.</p></article></div>
  <div><b>٣</b><article><h3>أكملوا المسار</h3><p>تملّكوا الخلايا بالإجابات الصحيحة، وأول فريق يصل بين طرفيه يفوز.</p></article></div></div>`;
const HOWNOTE = "يتناوب الفريقان على اختيار الحروف، وبعد كشف الإجابة يختار الحكم الفريق المستحق أو «لا أحد» لتبقى الخلية متاحة بسؤال جديد.";
function pageHome() {
  const cont = S && S.mode === "grid" && !S.win && S.owner.some(Boolean);
  return `<div class="royal">${NAV(`<div class="links"><a href="#" class="active">الرئيسية</a><a href="#games">التحديات</a><a href="#how">طريقة اللعب</a><a href="#bank">بنك الأسئلة</a><a href="${FEED}">شاركنا رأيك</a></div>`)}
  <section class="hero"><div class="wrap intro">
    <article>
      <div class="eyebrow"><span></span>أسئلة الحروف</div>
      <h1>من الألف <em>إلى الياء</em></h1>
      <p>اختبر سرعة بديهتك أو اجمع أهلك وأصدقاءك في تحديات أبجد.</p>
      <div class="actions"><a class="btn green" href="#games">⟦play⟧ اختر تحدّيك</a>${cont ? `<a class="btn ghost" href="#board">تابع الجولة ⟦arrow⟧</a>` : `<a class="btn ghost" href="#join">⟦door⟧ انضم لمجلس</a>`}</div>
      <div class="facts"><span>⟦book⟧ ١٬٦٨٠ سؤالًا</span><i></i><span>⟦hex⟧ ٢٨ حرفًا</span><i></i><span>⟦users⟧ ٤ تحديات</span></div>
    </article>
    <div class="cover">${COVER_ART}${["أ", "ب", "ج", "د"].map((l, i) => `<a href="#setup" class="tile t${i}" tabindex="-1" aria-label="بدء التحدي">${l}</a>`).join("")}</div>
  </div></section></div>
  <section class="sec wrap" id="games">
    <h2 class="nodot">اختر تحدّيك</h2>
    <div class="choices four">${[["grid", "#setup"], ["speed", "#speed"], ["room", "#room"], ["daily", "#daily"]].map(([k, h]) => `<a class="choice" href="${h}"><span class="art">${ICONS[k]}${k === "grid" ? "<b>أ</b>" : ""}</span><h3>${TITLES[k]}</h3><p>${DESCS[k]}</p><span class="go">⟦arrow⟧</span></a>`).join("")}</div>
    <p class="note" style="margin-top:14px">تحدي الحروف والمجالس تقدر تلعبها على شاشة واحدة، أو بشاشة عرض وجوالات مربوطة بالباركود. وسرعة البديهة تقدر تعرضها على شاشة ثانية.</p>
    <form id="join2" class="codebox"><b>⟦qr⟧ عندك رمز لعبة شغالة؟</b><input class="codein" name="code" placeholder="ABCD" maxlength="6" autocomplete="off" autocapitalize="characters" required aria-label="رمز اللعبة"><div class="row"><button class="btn" name="as" value="host">⟦crown⟧ ادخل كمدير اللعبة</button><button class="btn line" name="as" value="tv">⟦tv⟧ شاشة عرض</button><a class="linkbtn" href="#screens">خيارات ثانية</a></div></form>
  </section>
  <section class="sec wrap how" id="how"><h2>كيف تلعب تحدّي الحروف؟</h2>${STEPS}<p class="note" style="margin-top:20px">${HOWNOTE}</p></section>
  ${FOOT}`;
}

// ── نماذج الإعداد ─────────────────────────────────────────────────────────
const seg = (name, list, val) => `<div class="seg">${list.map(([v, a, b]) => `<label><input type="radio" name="${name}" value="${v}"${String(val) === String(v) ? " checked" : ""}>${a}${b ? `<small>${b}</small>` : ""}</label>`).join("")}</div>`;
const catChips = (cats) => `<div class="fld"><b>الفئات</b><div class="chips">${CATS.map((c, i) => `<label><input type="checkbox" name="cat" value="${i}"${cats.includes(i) ? " checked" : ""}>${c}</label>`).join("")}</div></div>`;
const showChips = (sh, bellLabel = "جوالات الجرس", noTV = false) => `<div class="fld"><b>وين يظهر نص السؤال؟</b><div class="chips"><label><input type="checkbox" name="sh_ctl"${sh.ctl ? " checked" : ""}>جوال مدير اللعبة</label>${noTV ? "" : `<label><input type="checkbox" name="sh_tv"${sh.tv ? " checked" : ""}>شاشة العرض</label>`}<label><input type="checkbox" name="sh_bell"${sh.bell ? " checked" : ""}>${bellLabel}</label></div><small class="note">الجواب يظهر دائمًا عند مدير اللعبة، وعلى الباقين بس إذا كشفته.</small></div>`;
const readShow = (f) => ({ ctl: f.has("sh_ctl"), tv: f.has("tvq") ? f.get("tvq") !== "read" : f.has("sh_tv"), bell: f.has("sh_bell"), one: f.has("sh_one") });
const tvqOf = (sh = {}, v = {}) => (v.tv === false ? "show" : sh.tv ? (v.after ? "then" : "both") : "read");
const tvqField = (sh, v) => `<div class="fld"><b>⟦tv⟧ السؤال على شاشة العرض</b>${seg("tvq", [["both", "يقرأ ويعرض", "صوت + كتابة"], ["then", "يقرأ ثم يعرض", "الكتابة بعد القراءة"], ["read", "يقرأ بس", "صوت بدون كتابة"], ["show", "يعرض بس", "كتابة بدون صوت"]], tvqOf(sh, v))}</div>`;
const voiceChips = (v = {}, sh = {}) => `<div class="fld"><b>⟦speak⟧ قراءة السؤال بصوت</b><div class="chips"><label><input type="checkbox" name="rd_one"${v.one !== false ? " checked" : ""}>يقرأ السؤال بصوت</label><label><input type="checkbox" name="sh_one"${sh.one !== false ? " checked" : ""}>يظهر نص السؤال مكتوب</label></div><small class="note">تبي صوت بس بدون كتابة؟ خلّ القراءة وشيل «يظهر نص السؤال».</small></div>`;
const readVoice = (f) => ({ tv: f.has("tvq") ? f.get("tvq") !== "show" : f.has("rd_tv"), one: f.has("rd_one"), after: f.get("tvq") === "then" });
const TIMERS = [10, 15, 20, 30, 45, 60, 90, 0];
const secField = (v, label = "وقت الإجابة بعد ضغط الجرس") => `<div class="fld"><b>${label}</b><div class="secin"><input type="number" name="timer" min="0" max="60" step="1" inputmode="numeric" value="${+v || 0}"><span>ثانية</span></div><div class="quick">${[3, 5, 10, 15, 20, 30, 45, 60].map((n) => `<button type="button" data-a="setsec" data-v="${n}" class="${+v === n ? "on" : ""}${n === 5 ? " rec" : ""}">${ar(n)}${n === 5 ? "<i>موصى به</i>" : ""}</button>`).join("")}<button type="button" data-a="setsec" data-v="0" class="${+v ? "" : "on"}">بدون</button></div><small class="note"><b>التوصية: ٥ ثواني</b> — الأنسب للعب. المؤقت يبدأ أول ما فريق يضغط الجرس.</small></div>`;
const timerSel = (name, val, list = TIMERS) => `<select name="${name}">${list.map((v) => `<option value="${v}"${+val === v ? " selected" : ""}>${v ? ar(v) + " ثانية" : "بلا مؤقت"}</option>`).join("")}</select>`;
const swatches = (name, val) => `<div class="swatches">${PALETTE.map(([c, n]) => `<label title="${n}" style="--sw:${c}"><input type="radio" name="${name}" value="${c}"${String(val).toLowerCase() === c.toLowerCase() ? " checked" : ""}><i></i></label>`).join("")}<label class="custom" title="لون ثاني"><input type="color" name="${name}_x" value="${esc(val)}"></label></div>`;
const colorFields = (cols) => `<div class="fld"><b>ألوان الفرق</b><div class="pair colorsel"><div><small>لون الفريق الأول (أعلى↔أسفل)</small>${swatches("c1", cols[0])}</div><div><small>لون الفريق الثاني (يمين↔يسار)</small>${swatches("c2", cols[1])}</div></div>
  <div class="chips presets">${[["أزرق وأخضر", DEFC], ["أحمر وأخضر", ["#D62F3F", "#2E9E4F"]], ["أحمر وأزرق", ["#D62F3F", "#1F3FC4"]], ["برتقالي وبنفسجي", ["#F08C00", "#7048E8"]], ["وردي وفيروزي", ["#E64980", "#0CA5B0"]]].map(([n, c]) => `<button type="button" class="preset" data-a="preset" data-c="${c.join(",")}"><i style="background:linear-gradient(90deg,${c[1]} 50%,${c[0]} 50%)"></i>${n}</button>`).join("")}</div></div>`;

function gridForm(p, inGame) {
  const cols = p.colors || DEFC;
  const w = inGame ? "two" : ls.get("abjad:where") || "one";
  const sh = p.show || defShow();
  return `<form id="gridSetup" class="form w-${w}">
    ${inGame ? "" : `<div class="fld"><b>طريقة اللعب</b>${seg("where", [["one", "شاشة واحدة", "اللوحة والأسئلة على هذا الجهاز"], ["two", "جوال + شاشة عرض", "هذا الجهاز يعرض، وجوالك يتحكم"], ["auto", "⟦bot⟧ تلقائي", "بدون مدير: الشاشة تقرأ، والأجراس تختار وتجاوب"]], w)}</div>`}
    <div class="pair"><label class="ink1">الفريق الأول<input name="a" value="${esc(p.names[0])}" maxlength="18" required></label><label class="ink2">الفريق الثاني<input name="b" value="${esc(p.names[1])}" maxlength="18" required></label></div>
    ${colorFields(cols)}
    <div class="fld"><b>حجم اللوحة</b>${seg("size", [[4, "٤ × ٤", "١٦ خلية"], [5, "٥ × ٥", "أقل · ٢٥ خلية"], [7, "٧ × ٧", "أكثر · ٤٩ خلية"]], p.size)}</div>
    <div class="fld"><b>شكل إطار اللوحة</b>${seg("frame", [["box", "⟦hex⟧ مستقيم", "الشكل الحالي"], ["zig", "⟦hex⟧ متصل بالخلايا", "الطرف يمشي مع حواف الحروف"]], p.frame || "box")}</div>
    ${secField(p.timer)}

    <small class="note only-auto">النمط التلقائي: الشاشة تفتح الأسئلة وتقرأها لحالها، وكل فريق يمسح باركود جرسه: يجاوب منه، واللي يجاوب صح يختار الحرف الجاي. ما فيه وقت لين أحد يضغط الجرس، وإذا الفريقين ضغطوا «ما أعرف» يجي سؤال جديد لنفس الحرف.</small>
    <label class="check no-auto"><input type="checkbox" name="bells"${p.bells ? " checked" : ""}> ⟦bell⟧ جرس لكل فريق</label>
    <label class="check no-auto"><input type="checkbox" name="hostPlays"${p.hostPlays ? " checked" : ""}> ⟦users⟧ المدير يلعب مع اللاعبين</label>
    <small class="note no-auto" style="margin-top:-12px">ما يظهر للمدير الجواب أبد؛ يكتب جواب اللاعب والموقع يقول صح ولا خطأ (يتسامح مع الهمزات والأخطاء البسيطة).</small>
    <small class="note no-auto" style="margin-top:-12px">أول فريق يضغط الجرس ياخذ وقت إجابة بنفس وقت السؤال، وإذا ما جاوب صح تنتقل الفرصة للفريق الثاني بوقت مفتوح. على شاشة واحدة الجرس على الشاشة، ومع شاشة العرض كل فريق يمسح باركود جرسه (يقدر أكثر من شخص).</small>
    <div class="no-one">${tvqField(sh, p.voice || {})}</div>
    <div class="fld no-one"><b>وين يظهر نص السؤال بعد؟</b><div class="chips"><label class="only-two"><input type="checkbox" name="sh_ctl"${sh.ctl !== false ? " checked" : ""}>جوال مدير اللعبة</label><label><input type="checkbox" name="sh_bell"${sh.bell ? " checked" : ""}>جوالات الجرس</label></div><small class="note">الجواب يظهر دائمًا بعد كل سؤال.</small></div>
    <div class="only-one">${voiceChips(p.voice, sh)}</div>
    ${catChips(p.cats)}
    <button class="btn wide">ابدأ اللعب ⟦arrow⟧</button>
  </form>`;
}
function readGrid(f) {
  const cats = f.getAll("cat").map(Number);
  const col = (n) => (ui.custom?.[n] ? f.get(n + "_x") : f.get(n)) || f.get(n + "_x");
  return { size: +f.get("size"), timer: Math.max(0, Math.min(60, Math.round(+f.get("timer") || 0))), cats: cats.length ? cats : [0, 1, 2, 3, 4], first: 0, names: [String(f.get("a")).trim() || "الأول", String(f.get("b")).trim() || "الثاني"], colors: [col("c1") || DEFC[0], col("c2") || DEFC[1]], bells: f.has("bells"), hostPlays: f.has("hostPlays"), show: readShow(f), voice: readVoice(f), frame: f.get("frame") === "zig" ? "zig" : "box" };
}
function pageGridSetup() {
  applyColors(prefs("grid").colors);
  return `<div class="page">${NAV(TITLES.grid, TOOLS())}<div class="card"><span class="art">⟦hex⟧<b>أ</b></span><h2>إعداد التحدي</h2><p class="sub">فريقان — بشاشة واحدة، أو بجوال وشاشة عرض، أو تلقائي بدون مدير</p>${gridForm(prefs("grid"))}
    <div class="or">أو</div><div class="pair"><a class="btn line sm" href="#screens">عندي رمز من جهاز ثاني</a><button class="btn line sm" data-a="howModal">طريقة اللعب</button></div></div></div>`;
}
function pageScreens() {
  return `<div class="page">${NAV("ربط الأجهزة", TOOLS())}<div class="card">
    <span class="art">⟦qr⟧</span><h2>ربط الأجهزة</h2><p class="sub">اكتب الرمز اللي يطلع على الجهاز الثاني</p>
    <form id="join2" class="form"><input class="codein" name="code" placeholder="ABCD" maxlength="6" autocomplete="off" autocapitalize="characters" required>
      <div class="pair"><button class="btn" name="as" value="tv">افتح كشاشة عرض</button><button class="btn green" name="as" value="host">افتح كمدير اللعبة</button></div>
      <div class="pair"><button class="btn line" name="as" value="bell0">جرس الفريق الأول</button><button class="btn line" name="as" value="bell1">جرس الفريق الثاني</button></div>
      <button class="btn line" name="as" value="player">لاعب في مجلس</button></form>
  </div></div>`;
}

// ── تحدي الحروف: شاشة واحدة ───────────────────────────────────────────────
// مكان الجواب: المدير يشوفه، أو لو المدير يلعب يكتب جواب اللاعب والموقع يصححه
function answerArea(B, who) {
  const c = B.cur;
  if (B.hostPlays) {
    const ch = c.check;
    return `<form id="gcheck" class="answer checkform"><input name="text" placeholder="اكتب جواب اللاعب" aria-label="جواب اللاعب" autocomplete="off" maxlength="200" required><button class="btn">⟦check⟧ تحقّق</button></form>${ch ? `<div class="checkres ${ch.ok ? "good" : "bad"}">${ch.ok ? "⟦check⟧ صح" : "⟦x⟧ خطأ"} <span>«${esc(ch.text)}»</span></div>` : `<small class="note">الجواب مخفي عنك — الموقع يصحح</small>`}`;
  }
  return who === "host" ? solTag(c.qi).replace("الجواب", "الجواب — يظهر لك بس") : "";
}
function gridQuestionBox(B, who) { // who: local | host
  const c = B.cur, qtext = who === "host" && !B.show.ctl ? `<p class="note">نص السؤال مخفي على جوالك حسب الإعدادات</p>` : who === "local" && isCut(B, c) ? cutMsg(B, c) : who === "local" && B.show.one === false ? `<div class="qtext muted">⟦speak⟧ استمعوا للسؤال</div>${speakBtn(B)}` : `<div class="qtext">${esc(Q[c.qi][1])}</div>${who === "local" ? speakBtn(B) : ""}`;
  let mid = "";
  if (c.rev) mid = `${solTag(c.qi)}<p>من أجاب إجابة صحيحة؟</p><div class="dec"><button class="btn t1" data-a="decide" data-t="0">⟦check⟧ ${esc(B.names[0])}</button><button class="btn t2" data-a="decide" data-t="1">⟦check⟧ ${esc(B.names[1])}</button><button class="btn red" data-a="decide" data-t="-1">⟦x⟧ لا أحد</button></div>`;
  else if (B.bells && c.ring) mid = `${answerArea(B, who)}${ringCircle(B)}${ringControls(B)}`;
  else if (B.bells && c.all) mid = `${answerArea(B, who)}${ringCircle(B)}${allControls(B)}`;
  else if (B.bells) {
    mid = `${answerArea(B, who)}${ringCircle(B)}`;
    mid += `<p class="note" style="margin:0">أو احكم:</p><div class="dec"><button class="btn t1" data-a="decide" data-t="0">⟦check⟧ ${esc(B.names[0])}</button><button class="btn t2" data-a="decide" data-t="1">⟦check⟧ ${esc(B.names[1])}</button></div>`;
  } else {
    mid = who === "host" || B.hostPlays ? `${answerArea(B, who)}<p class="note" style="margin:0">من أجاب إجابة صحيحة؟</p><div class="dec"><button class="btn t1" data-a="decide" data-t="0">⟦check⟧ ${esc(B.names[0])}</button><button class="btn t2" data-a="decide" data-t="1">⟦check⟧ ${esc(B.names[1])}</button><button class="btn red" data-a="decide" data-t="-1">⟦x⟧ لا أحد</button></div><button class="btn line sm" data-a="reveal">⟦eye⟧ اكشف الجواب</button>` : `<button class="btn wide" data-a="reveal">⟦eye⟧ كشف الإجابة</button>`;
  }
  return `${who === "host" ? zoomAll(B) : zoomQ()}${qhead(B, c)}${c.ring || c.rev ? "" : barTag(c)}${qtext}<div data-timeup></div>${mid}
    <div class="row">${who === "host" && B.voice?.tv !== false ? `<button class="linkbtn" data-a="sayTV">⟦speak⟧ أعد القراءة على الشاشة</button>` : ""}<button class="linkbtn" data-a="other">⟦redo⟧ سؤال جديد</button>${gTimer(c) ? `<button class="linkbtn" data-a="retime">⟦timer⟧ أعد الوقت</button>` : ""}${c.rev && who === "host" ? `<button class="linkbtn" data-a="reveal">⟦eyeoff⟧ أخفِ الجواب</button>` : ""}<button class="linkbtn" data-a="close">إغلاق</button>${flagBtn(c.qi)}</div>`;
}
const WIDE_MQ = matchMedia("(min-width: 900px), (min-width: 700px) and (orientation: portrait)");
WIDE_MQ.addEventListener?.("change", () => render());
const wide = () => WIDE_MQ.matches;
function idleSide(B) { // العمود الجانبي لما ما فيه سؤال مفتوح
  if (B.win) return `<div class="qbox qside"><div class="win" style="font-size:28px">⟦trophy⟧ فاز فريق ${esc(B.names[B.win.team])}!</div><button class="btn green wide" data-a="round">تحدٍّ جديد ⟦arrow⟧</button></div>`;
  const first = B.started === false;
  return `<div class="qbox qside idle"><span class="art">⟦hex⟧<b>${first ? esc(B.letters[midCell(B.size)]) : "أ"}</b></span><h3>${first ? "البداية من الحرف اللي في الوسط" : B.bells ? "اختاروا حرفًا من اللوحة" : "دور " + esc(B.names[B.turn])}</h3><p class="note">${first ? "اضغط الحرف المحدد في وسط اللوحة ويطلع السؤال هنا." : "اضغط الحرف اللي يختارونه ويطلع السؤال هنا. وأي خلية ملوّنة تقدر تغيّر لونها بالضغط عليها."}</p></div>`;
}
function pageGridLocal() {
  if (!S || S.mode !== "grid") { location.hash = "#setup"; return ""; }
  const B = S;
  if (wide()) { // لابتوب أو آيباد: اللوحة جنب، والسؤال في عمود جانبي بدل نافذة تغطي اللوحة
    const side = B.cur ? `<div class="qbox qside">${gridQuestionBox(B, "local")}</div>` : idleSide(B);
    return `<div class="game split">${NAV(TITLES.grid, TOOLS(`${FRAMEBTN}<button data-a="toRemote" title="ربط شاشة عرض وأجراس">⟦qr⟧</button><button data-a="howModal" title="طريقة اللعب">⟦help⟧</button><button data-a="undo" title="تراجع">⟦undo⟧</button>`))}
    <div class="splitwrap"><div class="stage">${headline(B)}${B.cur ? "" : `<button class="btn line sm qrbtn" data-a="toRemote">⟦qr⟧ اربط شاشة عرض أو أجراس بالجوال</button>`}<div class="field">${teamCard(B, 0, true)}${teamCard(B, 1, true)}${frame(B, !B.win)}</div></div>
    <aside class="side">${side}${panels()}<div class="sidelinks"><button class="linkbtn" data-a="undo">⟦undo⟧ تراجع عن آخر حكم</button><button class="linkbtn" data-a="panel" data-p="names">⟦pen⟧ الأسماء والنقاط</button><button class="linkbtn" data-a="panel" data-p="gset">⟦cog⟧ الإعدادات والألوان</button><button class="linkbtn" data-a="round">⟦redo⟧ جولة جديدة</button></div></aside></div>${cellMenu()}</div>`;
  }
  const modal = B.cur ? `<div class="modal"><div class="qbox">${gridQuestionBox(B, "local")}</div></div>` : "";
  return `<div class="game">${NAV(TITLES.grid, TOOLS(`${FRAMEBTN}<button data-a="toRemote" title="ربط شاشة عرض وأجراس">⟦qr⟧</button><button data-a="howModal" title="طريقة اللعب">⟦help⟧</button><button data-a="undo" title="تراجع">⟦undo⟧</button>`))}
    <div class="arena">${headline(B)}${B.cur ? "" : `<button class="btn line sm qrbtn" data-a="toRemote">⟦qr⟧ اربط شاشة عرض أو أجراس بالجوال</button>`}
      <div class="field">${teamCard(B, 0, true)}${frame(B, !B.win)}${teamCard(B, 1, true)}</div>
      <div class="center">${B.win ? `<button class="btn green" data-a="round">تحدٍّ جديد ⟦arrow⟧</button>` : ""}<button class="linkbtn" data-a="undo">⟦undo⟧ تراجع عن آخر حكم</button><button class="linkbtn" data-a="panel" data-p="names">⟦pen⟧ الأسماء والنقاط</button><button class="linkbtn" data-a="panel" data-p="gset">⟦cog⟧ الإعدادات والألوان</button><a class="linkbtn" href="#setup">⟦redo⟧ لعبة جديدة</a></div>
      ${panels()}
    </div>${modal}${cellMenu()}</div>`;
}
function panels() {
  if (!S) return "";
  if (ui.panel === "names" && S.mode === "grid") {
    return `<div class="panel"><form id="names" class="form">
      <div class="pair"><label class="ink1">اسم الفريق الأول<input name="a" value="${esc(S.names[0])}" maxlength="18"></label><label class="ink2">اسم الفريق الثاني<input name="b" value="${esc(S.names[1])}" maxlength="18"></label></div>
      <div class="fld"><b>النقاط</b><div class="pair">${[0, 1].map((t) => `<div class="stepper"><button type="button" class="btn line sm" data-a="gscore" data-t="${t}" data-d="-1">−</button><b class="ink${t + 1}">${ar(S.score[t])}</b><button type="button" class="btn line sm" data-a="gscore" data-t="${t}" data-d="1">+</button></div>`).join("")}</div></div>
      <div class="fld"><b>الجولات اللي فاز فيها كل فريق ⟦trophy⟧</b><div class="pair">${[0, 1].map((t) => `<div class="stepper"><button type="button" class="btn line sm" data-a="grounds" data-t="${t}" data-d="-1">−</button><b class="ink${t + 1}">${ar(S.rounds[t])}</b><button type="button" class="btn line sm" data-a="grounds" data-t="${t}" data-d="1">+</button></div>`).join("")}</div></div>
      <p class="note">كل جواب صح يزيد نقطة تلقائيًا، وتقدر تعدّلها بيدك. ولتغيير لون أي خلية ملوّنة اضغط عليها.</p>
      <div class="pair"><button class="btn sm">حفظ الأسماء</button><button type="button" class="btn line sm" data-a="panel" data-p="">إغلاق</button></div></form></div>`;
  }
  if (ui.panel === "gset" && S.mode === "grid") {
    return `<div class="panel"><form id="gset" class="form">
      <h3>⟦cog⟧ إعدادات اللعبة</h3>
      <div class="pair"><label class="ink1">اسم الفريق الأول<input name="a" value="${esc(S.names[0])}" maxlength="18"></label><label class="ink2">اسم الفريق الثاني<input name="b" value="${esc(S.names[1])}" maxlength="18"></label></div>
      ${colorFields(S.colors || DEFC)}
      <div class="fld"><b>حجم اللوحة</b>${seg("size", [[4, "٤ × ٤", "١٦ خلية"], [5, "٥ × ٥", "٢٥ خلية"], [7, "٧ × ٧", "٤٩ خلية"]], S.size)}<small class="note">تغيير الحجم يبدأ جولة جديدة بلوحة جديدة.</small></div>
      <div class="fld"><b>شكل إطار اللوحة</b>${seg("frame", [["box", "⟦hex⟧ مستقيم", "الشكل الحالي"], ["zig", "⟦hex⟧ متصل بالخلايا", "الطرف يمشي مع حواف الحروف"]], S.frame || "box")}</div>
      ${secField(S.timer)}
      <div class="fld"><b>حجم خط السؤال</b><div class="secin"><input type="range" name="qsize" min="0.6" max="1.4" step="0.05" value="${S.qsize || 1}" id="qsizeIn"><span id="qsizeOut">${ar(Math.round((S.qsize || 1) * 100))}٪</span></div><small class="note">يتغير على كل الشاشات. وعلى شاشة العرض فيه زر أ− وأ+ لو تبي تضبطه عليها بس.</small></div>
      <label class="check"><input type="checkbox" name="bells"${S.bells ? " checked" : ""}> ⟦bell⟧ جرس لكل فريق</label>
      ${S.auto ? "" : `<label class="check"><input type="checkbox" name="hostPlays"${S.hostPlays ? " checked" : ""}> ⟦users⟧ المدير يلعب مع اللاعبين (ما يشوف الجواب، يكتبه ويتصحح)</label>`}
      ${role === "host" ? tvqField(S.show, S.voice) + (AUTO ? "" : showChips(S.show, undefined, true)) : ""}
      ${role === "host" ? "" : voiceChips(S.voice, S.show)}
      ${role === "host" ? `<label class="check"><input type="checkbox" name="auto"${S.auto ? " checked" : ""}> ⟦bot⟧ النمط التلقائي (بدون مدير: الأجراس تختار الحروف وتكتب الأجوبة)</label>` : ""}
      ${catChips(S.cats)}
      ${role === "host" ? `<div class="fld"><b>⟦crown⟧ مدير اللعبة</b><p class="note" style="margin:0">تبي شخص ثاني يصير المدير؟ يمسح الباركود أو يكتب الرمز <b dir="ltr">${room}</b> في الصفحة الرئيسية ← «ادخل كمدير اللعبة». آخر جهاز يدخل هو اللي يتحكم.</p><div class="row">${qrLink(link.host(room, "grid"), "مدير اللعبة")}<button type="button" class="linkbtn" data-a="copy" data-u="${esc(link.host(room, "grid"))}">⟦copy⟧ نسخ رابط المدير</button></div></div>` : ""}
      <div class="pair"><button class="btn sm">حفظ</button><button type="button" class="btn line sm" data-a="panel" data-p="">إغلاق</button></div></form></div>`;
  }
  if (ui.panel === "rset" && S.mode === "room") return `<div class="panel"><form id="rset" class="form"><label class="check"><input name="hostPlays" type="checkbox"${S.hostPlays ? " checked" : ""}> ⟦users⟧ المضيف يلعب معكم (ما يشوف الجواب)</label>${showChips(S.show, "جوالات اللاعبين")}<div class="pair"><button class="btn sm">حفظ</button><button type="button" class="btn line sm" data-a="panel" data-p="">إغلاق</button></div></form></div>`;
  return "";
}
function cellMenu() {
  if (ui.menu == null || !S) return "";
  const i = ui.menu;
  return `<div class="modal" data-a="menuClose"><div class="qbox sm" data-stop>
    <h3>خلية «${esc(S.letters[i])}»</h3><p class="note">غيّر لونها بيدك</p>
    <div class="form"><button class="btn t1" data-a="setCell" data-i="${i}" data-o="1">لـ${esc(S.names[0])}</button><button class="btn t2" data-a="setCell" data-i="${i}" data-o="2">لـ${esc(S.names[1])}</button><button class="btn line" data-a="setCell" data-i="${i}" data-o="0">فاضية</button><button class="linkbtn" data-a="menuClose">إلغاء</button></div>
  </div></div>`;
}

// ── تحدي الحروف: جوال مدير اللعبة ─────────────────────────────────────────
function pageGridHost() {
  const B = S, c = B.cur, tvOk = Date.now() - tvSeen < 20000, r = c?.ring;
  const panel = c ? `<div class="panel qpanel">${r ? `<div class="alertbar t${r.team + 1}">${BELL_SVG}<span><b>${esc(B.names[r.team])}</b> ${r.pass ? "— الفرصة لهم" : "ضغط أسرع" + (r.name ? " — " + esc(r.name) : "")}</span></div>` : ""}${gridQuestionBox(B, "host")}</div>`
    : `<div class="panel">${B.win ? `<div class="win" style="font-size:28px">⟦trophy⟧ فاز فريق ${esc(B.names[B.win.team])}!</div><button class="btn green wide" data-a="round">تحدٍّ جديد ⟦arrow⟧</button>` : `<b>دور ${esc(B.names[B.turn])} — اضغط الحرف اللي يختارونه</b><p class="note">اضغط بطاقة الفريق لتغيير الدور، وأي خلية ملوّنة لتغيير لونها.</p>`}</div>`;
  if (wide()) {
    const side = c ? `<div class="qbox qside">${r ? `<div class="alertbar t${r.team + 1}">${BELL_SVG}<span><b>${esc(B.names[r.team])}</b> ${r.pass ? "— الفرصة لهم" : "ضغط أسرع" + (r.name ? " — " + esc(r.name) : "")}</span></div>` : ""}${gridQuestionBox(B, "host")}</div>` : idleSide(B);
    return `<div class="game split">${NAV("مدير اللعبة", TOOLS(`${FRAMEBTN}<button data-a="link" title="الباركودات">⟦qr⟧</button>`))}
    <div class="splitwrap"><div class="stage"><div class="row" style="align-items:center;justify-content:center">${stat(tvOk, "شاشة العرض متصلة", "شاشة العرض مو متصلة")}<span class="note">· رمز <b dir="ltr">${room}</b> · الجولة ${ar(B.round)}</span></div><button class="btn line sm qrbtn" data-a="link">⟦qr⟧ باركودات شاشة العرض والأجراس</button>
      <div class="field">${teamCard(B, 0, true)}${teamCard(B, 1, true)}${frame(B, true)}</div></div>
    <aside class="side">${side}${panels()}<div class="sidelinks"><button class="linkbtn" data-a="undo">⟦undo⟧ تراجع</button><button class="linkbtn" data-a="panel" data-p="names">⟦pen⟧ الأسماء والنقاط</button><button class="linkbtn" data-a="panel" data-p="gset">⟦cog⟧ الإعدادات والألوان</button><button class="linkbtn" data-a="round">⟦redo⟧ جولة جديدة</button><button class="linkbtn" data-a="newGame">⟦plus⟧ لعبة جديدة</button><button class="linkbtn" data-a="link">⟦qr⟧ الباركودات</button><button class="linkbtn" data-a="logOpen" data-t="-1">⟦book⟧ سجل الأجوبة</button><button class="linkbtn" data-a="becomeTV">⟦tv⟧ هذا الجهاز شاشة العرض</button></div></aside></div>${cellMenu()}${ui.link ? linkModal() : ""}</div>`;
  }
  return `<div class="game ctl">${NAV("مدير اللعبة", TOOLS(`${FRAMEBTN}<button data-a="link" title="الباركودات">⟦qr⟧</button>`))}
    <div class="arena"><div class="row" style="align-items:center">${stat(tvOk, "شاشة العرض متصلة", "شاشة العرض مو متصلة")}<span class="note">· رمز <b dir="ltr">${room}</b> · الجولة ${ar(B.round)}</span></div>${c ? "" : `<button class="btn line sm qrbtn" data-a="link">⟦qr⟧ باركودات شاشة العرض والأجراس</button>`}
      ${c ? panel : ""}
      <div class="field">${teamCard(B, 0, true)}${frame(B, true)}${teamCard(B, 1, true)}</div>
      ${c ? "" : panel}
      <div class="center"><button class="linkbtn" data-a="undo">⟦undo⟧ تراجع</button><button class="linkbtn" data-a="panel" data-p="names">⟦pen⟧ الأسماء والنقاط</button><button class="linkbtn" data-a="panel" data-p="gset">⟦cog⟧ الإعدادات والألوان</button><button class="linkbtn" data-a="round">⟦redo⟧ جولة جديدة</button><button class="linkbtn" data-a="newGame">⟦plus⟧ لعبة جديدة</button><button class="linkbtn" data-a="link">⟦qr⟧ الباركودات</button><button class="linkbtn" data-a="logOpen" data-t="-1">⟦book⟧ سجل الأجوبة</button><button class="linkbtn" data-a="becomeTV">⟦tv⟧ هذا الجهاز شاشة العرض</button></div>
      ${panels()}
    </div>${cellMenu()}${ui.link ? linkModal() : ""}</div>`;
}
function linkModal() {
  const m = S?.mode || urlMode;
  const items = [["⟦tv⟧ شاشة العرض", link.tv(room, m)]];
  if (m === "grid") items.push([`⟦bell⟧ جرس ${esc(S?.names?.[0] || "الفريق الأول")}`, link.bell(0)], [`⟦bell⟧ جرس ${esc(S?.names?.[1] || "الفريق الثاني")}`, link.bell(1)]);
  if (m === "room") items.push(["⟦door⟧ انضمام اللاعبين", link.player()]);
  return `<div class="modal" data-a="linkClose"><div class="qbox" data-stop>
    <h3>ربط الأجهزة · الرمز <span class="bigcode sm">${room}</span></h3>
    <p class="note">امسح الباركود بكاميرا الجهاز الثاني، أو اضغط عليه يفتح هنا. أو من أي جهاز: افتح الموقع ⟦arrow⟧ «عندي رمز من جهاز ثاني» ⟦arrow⟧ اكتب الرمز.</p>
    <div class="linkgrid">${items.map(([l, u]) => `<div class="qrcard"><b>${l}</b>${qrLink(u, l)}<button class="linkbtn" data-a="copy" data-u="${esc(u)}">⟦copy⟧ نسخ الرابط</button></div>`).join("")}</div>
    <button class="btn line sm" data-a="linkClose">إغلاق</button>
  </div></div>`;
}

// ── تحدي الحروف: شاشة العرض ──────────────────────────────────────────────
function placeholder() { const p = prefs("grid"); return { frame: p.frame, size: p.size, names: p.names, colors: p.colors, letters: (placeholder.l ||= makeLetters(p.size)), owner: Array(p.size * p.size).fill(0), turn: 0, score: [0, 0], rounds: [0, 0], round: 1, bells: true, cur: null, win: null, show: defShow() }; }
function qrSide(B, waiting) {
  if (ui.hideQR && !waiting) return "";
  return `<aside class="qrs">
    ${B.auto ? "" : `<div class="qrcard host"><b>⟦crown⟧ مدير اللعبة</b>${qrLink(link.host(room, "grid"), "مدير اللعبة")}<small>امسحه بجوالك أو اضغط عليه</small></div>`}
    ${[0, 1].map((t) => `<div class="qrcard t${t + 1}"><b>⟦bell⟧ جرس ${esc(B.names[t])}</b>${qrLink(link.bell(t), "جرس " + B.names[t])}${B.auto && B.started === false ? (B.waitBells && !B.waitBells[t] ? `<small class="inwait">ننتظر جوال من الفريق</small>` : `<small class="inok">⟦check⟧ دخل جوال</small>`) : "<small>يقدر أكثر من شخص بالفريق</small>"}</div>`).join("")}
  </aside>`;
}
function pageGridTV() {
  const waiting = AUTO ? false : !V || V.mode !== "grid" || !V.host; // ما فيه جوال مدير للحين
  const B = !V || V.mode !== "grid" ? placeholder() : V, c = B.cur;
  let modal = "";
  if (c) {
    modal = `<div class="modal tvq" data-k="${curKey(B, c)}"><div class="qbox">
      ${zoomQ()}${ansRow(B)}${qhead(B, c)}${c.ring || c.rev ? "" : barTag(c)}
      ${isCut(B, c) ? cutMsg(B, c) : B.show.tv && textNow(B, c) ? `<div class="qtext">${esc(Q[c.qi][1])}</div>` : B.show.tv ? `<div class="qtext muted">⟦speak⟧ استمعوا للسؤال — يظهر مكتوب بعد القراءة</div>` : readsHere(B) ? `<div class="qtext muted">⟦speak⟧ استمعوا للسؤال — حرف «${esc(B.letters[c.cell])}»</div>` : `<div class="qtext muted">سؤال حرف «${esc(B.letters[c.cell])}» — يقرأه مدير اللعبة</div>`}${speakBtn(B)}
      <div data-timeup></div>${c.check ? `<div class="checkres ${c.check.ok ? "good" : "bad"}">${c.check.ok ? "⟦check⟧ صح" : "⟦x⟧ خطأ"} <span>«${esc(c.check.text)}»</span></div>` : ""}${c.rev ? solTag(c.qi) : ""}${ringCircle(B, true)}
    </div></div>`;
  }
  return `<div class="game tvgame">${NAV(TITLES.grid, TOOLS(`${AUTO ? `<button data-a="panel" data-p="gset" title="الإعدادات">⟦cog⟧</button>` : ""}${FRAMEBTN}<button data-a="qrToggle" title="إظهار/إخفاء الباركودات">⟦qr⟧</button>`))}${AUTO && ui.panel ? `<div class="modal" data-a="panel" data-p=""><div class="qbox setq" data-stop>${panels()}</div></div>` : ""}
    <div class="tvg${ui.hideQR && !waiting ? " noqr" : ""}">
      ${qrSide(B, waiting)}
      <div class="mid">${waiting ? `<h2>بانتظار مدير اللعبة</h2><small>امسح باركود «مدير اللعبة» بجوالك أو اضغط عليه · الرمز <b dir="ltr">${room}</b></small>` : B.bells ? `<div class="tophead">${ansBox(B, 0, B.last?.[0])}<div class="hl">${headline(B)}</div>${ansBox(B, 1, B.last?.[1])}</div>` : headline(B)}${frame(B, false)}</div>
      <aside class="teams">${teamCard(B, 0, false)}${teamCard(B, 1, false)}</aside>
    </div>${modal}<div class="roomtag">${room}</div></div>`;
}

// ── تحدي الحروف: جوال الجرس ───────────────────────────────────────────────
function bellAnswer(B, t) { // خانة كتابة الجواب: دايم موجودة، وتنقفل لين يجي دوركم
  const c = B.cur, r = c?.ring;
  let can, why = "", ph;
  if (B.win) { can = false; why = "انتهى التحدي"; }
  else if (!c) { can = true; ph = "اكتب أي شي — يظهر على الشاشة"; }
  else if (c.rev) { can = false; why = "انكشف الجواب"; }
  else if ((c.gave || []).includes(t)) { can = false; why = "قلتوا ما نعرف"; }
  else if (c.all) { can = true; ph = "الجواب مفتوح للجميع — اكتب جوابك"; }
  else if (r) { can = r.team === t; ph = "اكتبوا جوابكم"; if (!can) why = "الدور عند فريق " + B.names[r.team] + " — انتظروا"; }
  else if (c.tried.includes(t)) { can = false; why = "انتظروا دوركم"; }
  else { can = true; ph = "اكتب الجواب (يعتبر ضغطة جرس)"; }
  const a = c ? c.ans?.[t] : B.last?.[t];
  const res = a ? `<div class="myans${a.ok === true ? " good" : a.ok === false ? " bad" : ""}"><b>${who(B, t, a.name)}</b><span>${esc(a.text)}</span>${a.ok != null ? `<em>${a.ok ? "⟦check⟧ صح" : "⟦x⟧ خطأ"}</em>` : ""}</div>` : "";
  return `<form id="bans" class="answer checkform${can ? "" : " locked"}"><input name="text" placeholder="${esc(can ? ph : why)}" aria-label="الجواب" autocomplete="off" maxlength="120"${can ? " required" : " disabled"}><button class="btn t${t + 1}"${can ? "" : " disabled"}>${can ? "⟦send⟧" : "⟦lock⟧"} أرسل</button></form>${res}`;
}
function pageBell() {
  const B = V, t = bellTeam, nm = ls.get("abjad:myname") || "";
  if (!B || B.mode !== "grid") return `<div class="game bellpage">${NAV("جرس الحروف", TOOLS())}<section class="panel narrow bellwait"><h2>${t ? "الفريق الثاني" : "الفريق الأول"}</h2><p>${online ? "بانتظار اللعبة…" : "جارٍ ربط الجرس…"}</p><div class="loader"><i></i><i></i><i></i></div></section></div>`;
  const c = B.cur, r = c?.ring;
  let st, can = false, mine = false, tm = null;
  if (B.win) st = "انتهى التحدي";
  else if (!c && B.auto) st = B.autoNext?.same ? `سؤال جديد لنفس الحرف «${B.letters[B.autoNext.cell]}»` : B.autoNext ? `السؤال الجاي: حرف «${B.letters[B.autoNext.cell]}»` : B.started === false ? (B.waitBells ? (B.waitBells[1 - t] ? "جاري تسجيل جوالكم…" : `ننتظر فريق ${B.names[1 - t]} يدخل على جرسه`) : "السؤال الأول يبدأ بعد لحظات") : B.picker === t ? (B.pickerId && B.pickerId !== me ? `${B.pickerName || "اللي جاوب من فريقكم"} يختار الحرف الجاي` : "دورك: اختر الحرف الجاي تحت") : `فريق ${B.names[B.picker || 0]} يختار الحرف`;
  else if (!c) st = "بانتظار السؤال";
  else if (!B.bells) st = "الجرس مقفل في هذي اللعبة";
  else if (c.rev) st = "انكشف الجواب";
  else if ((c.gave || []).includes(t)) st = `قلتوا ما نعرف — ننتظر فريق ${B.names[1 - t]}`;
  else if (c.all) st = "الجواب مفتوح للجميع — اكتبوا جوابكم";
  else if (r) { mine = r.team === t; st = mine ? (r.pass ? "الفرصة انتقلت لكم — جاوبوا" : "جاوبوا الآن!") : (r.pass ? "الفرصة عند " : "سبقكم ") + B.names[r.team]; if (r.dur) tm = r; }
  else if (c.tried.includes(t)) st = "الفرصة للفريق الثاني";
  else if (remain(c) <= 0) st = "انتهى الوقت";
  else if (ui.rang === c.t0 && Date.now() - (ui.rangAt || 0) < 2500) st = "ضغطت! ننتظر…";
  else { st = "اضغط للإجابة"; can = true; tm = c; }
  return `<div class="game bellpage">${NAV("جرس الحروف", TOOLS())}
    <section class="panel narrow">
      <h2 class="ink${t + 1}">فريق ${esc(B.names[t])}</h2>${nm ? `<p class="meName">⟦users⟧ ${esc(nm)}</p>` : ""}
      ${c ? `<strong>حرف «${esc(B.letters[c.cell])}»</strong>${tm ? timeTag(tm) : ""}` : ""}
      <div class="bellbase t${t + 1}${can ? " live" : ""}${mine ? " won" : ""}"><button class="phoneBell t${t + 1}${mine ? " won" : ""}${can ? " live" : ""}${!can && !mine && c ? " off" : ""}" data-a="ring"${can ? "" : " aria-disabled=\"true\""}>${BELL_FILL}<span>${esc(st)}</span></button></div>
      ${B.auto && c && !c.rev && !B.win ? ((c.gave || []).includes(t) ? `<p class="gavenote">⟦flag⟧ قلتوا «ما نعرف» — إذا الفريق الثاني بعد ما عرف يجي سؤال جديد لنفس الحرف</p>` : `<button class="giveup" data-a="giveUp">⟦flag⟧ ما أعرف</button>`) : ""}
      ${c && B.show.bell ? `<div class="qtext">${esc(Q[c.qi][1])}</div>` : ""}
      ${canPick(B, t, me) ? pickerUI(B, t) : ""}
      ${bellAnswer(B, t)}
      ${c && c.rev && B.show.bell ? solTag(c.qi) : ""}
      <form id="myname" class="seat"><input name="n" value="${esc(nm)}" placeholder="اكتب اسمك" maxlength="20"><button class="btn line sm">${nm ? "تغيير الاسم" : "حفظ الاسم"}</button></form>
    </section>${pickConfirm(B, t)}</div>`;
}
// اختيار الحرف الجاي من جوال الجرس (النمط التلقائي): مربعات الحروف، وإذا فيه حروف مكررة تطلع اللوحة كاملة
function pickerUI(B, t) {
  const free = B.owner.map((o, i) => (o ? -1 : i)).filter((i) => i >= 0), cnt = {};
  free.forEach((i) => (cnt[B.letters[i]] = (cnt[B.letters[i]] || 0) + 1));
  const dup = Object.values(cnt).some((n) => n > 1);
  if (dup) return `<div class="picker"><b>⟦hex⟧ دوركم — اضغطوا الخلية اللي تبونها</b><div class="pickboard">${frame(B, true)}</div></div>`;
  const list = free.slice().sort((a, b) => LETTERS.indexOf(B.letters[a]) - LETTERS.indexOf(B.letters[b]));
  return `<div class="picker"><b>⟦hex⟧ دوركم — اختاروا الحرف الجاي</b><div class="ltiles">${list.map((i, k) => `<button class="ltile${k % 2 ? " alt" : ""}" data-a="pickL" data-i="${i}">${esc(B.letters[i])}</button>`).join("")}</div></div>`;
}
function pickConfirm(B, t) {
  if (ui.pickCell == null || !canPick(B, t, me) || B.owner[ui.pickCell]) return "";
  const i = ui.pickCell;
  return `<div class="modal" data-a="pickNo"><div class="qbox sm" data-stop><span class="pickhex t${t + 1}">${esc(B.letters[i])}</span><h3>تختارون حرف «${esc(B.letters[i])}»؟</h3><div class="pair"><button class="btn t${t + 1}" data-a="pickYes">⟦check⟧ تأكيد</button><button class="btn line" data-a="pickNo">رجوع</button></div></div></div>`;
}

// ── تحدي المجالس ─────────────────────────────────────────────────────────
function pageRoomSetup() {
  const p = prefs("room");
  return `<div class="page">${NAV(TITLES.room, TOOLS())}<div class="card"><span class="art">⟦users⟧</span><h2>${TITLES.room}</h2><p class="sub">${DESCS.room}</p>
    <form id="roomSetup" class="form">
      <label class="check"><input name="teams" type="checkbox"${p.teams ? " checked" : ""}> اللعب بفريقين</label>
      <label class="check"><input name="hostPlays" type="checkbox"${p.hostPlays ? " checked" : ""}> ⟦users⟧ المضيف يلعب معكم</label>
      <small class="note" style="margin-top:-12px">ما يظهر للمضيف الجواب؛ اللي يضغط الجرس يكتب جوابه بجواله والموقع يصححه تلقائيًا.</small>
      <div class="pair"><label>وقت السؤال${timerSel("seconds", p.seconds, [10, 15, 20, 30, 45, 60, 90])}</label><label>عدد الأسئلة<select name="total">${[5, 10, 15, 20].map((v) => `<option value="${v}"${+p.total === v ? " selected" : ""}>${ar(v)}</option>`).join("")}</select></label></div>
      ${showChips(p.show || defShow(), "جوالات اللاعبين")}
      ${catChips(p.cats)}
      <button class="btn wide">أنشئ مجلسًا ⟦arrow⟧</button>
      <a class="linkbtn" href="#join">انضم برمز المجلس</a>
    </form></div></div>`;
}
function pageJoin() {
  const code = (location.hash.split("/")[1] || "").toUpperCase();
  return `<div class="page">${NAV(TITLES.room, TOOLS())}<form id="join" class="card form"><span class="art">⟦users⟧</span><h2>انضم لمجلس</h2>
    <label>رمز المجلس<input class="codein" name="code" value="${esc(code)}" placeholder="ABCD" maxlength="6" autocapitalize="characters" required></label>
    <label>اسمك في اللعبة<input name="name" value="${esc(ls.get("abjad:myname") || "")}" maxlength="24" required></label>
    <label>فريقك في اللعب الجماعي<select name="team"><option value="0">الأزرق</option><option value="1">الأخضر</option></select></label>
    <button class="btn">دخول المجلس ⟦arrow⟧</button></form></div>`;
}
const pName = (X, id) => esc(X.players.find((p) => p.id === id)?.name || "لاعب");
function scoresBox(X, host) {
  if (!X.players.length) return "";
  let rows;
  if (X.teams) {
    rows = [0, 1].map((t) => ({ t, score: X.players.filter((p) => p.team === t).reduce((s, p) => s + p.score, 0) })).sort((a, b) => b.score - a.score)
      .map((r, i) => `<span class="ink${r.t + 1}">${ar(i + 1)} · فريق ${r.t ? "الأخضر" : "الأزرق"} <b>${ar(r.score)}</b></span>`).join("") + `<small>${X.players.map((p) => esc(p.name) + " (" + (p.team ? "أخضر" : "أزرق") + ")").join("، ")}</small>`;
  } else rows = [...X.players].sort((a, b) => b.score - a.score).map((p, i) => `<span>${ar(i + 1)} · ${esc(p.name)} <b>${ar(p.score)}</b>${host ? ` <button class="mini" data-a="rscore" data-id="${p.id}" data-d="-5">−</button><button class="mini" data-a="rscore" data-id="${p.id}" data-d="5">+</button>` : ""}</span>`).join("");
  let win = "";
  if (X.phase === "done") {
    const list = X.teams ? [0, 1].map((t) => ({ n: "فريق " + (t ? "الأخضر" : "الأزرق"), s: X.players.filter((p) => p.team === t).reduce((s, p) => s + p.score, 0) })) : X.players.map((p) => ({ n: p.name, s: p.score }));
    const top = Math.max(...list.map((x) => x.s));
    win = `<h2>${list.filter((x) => x.s === top).map((x) => esc(x.n)).join(" و ")} ⟦trophy⟧</h2>`;
  }
  return `<div class="scores">${win}${rows}</div>`;
}
function roomQ(X, who) {
  const qi = X.qs[X.index], q = Q[qi];
  const showText = who === "host" ? X.show.ctl : who === "tv" ? X.show.tv : X.show.bell;
  return `<div class="strip"><span>سؤال ${ar(X.index + 1)} من ${ar(X.total)}</span>${X.phase === "ask" ? timeTag(X) : ""}</div>
    <progress max="${X.total}" value="${X.index + 1}"></progress>
    <div class="letterhead"><strong>${q[0]}</strong><span>${CATS[q[3]]}</span></div>
    ${showText || X.phase === "shown" ? `<h3 class="prompt">${esc(q[1])}</h3>` : `<p class="note">${who === "host" ? "نص السؤال مخفي على جوالك حسب الإعدادات" : "اسمع السؤال من المضيف"}</p>`}`;
}
const TYPED = (X) => (X.typed ? `<div class="checkres ${X.typed.ok ? "good" : "bad"}">${X.typed.ok ? "⟦check⟧ صح" : "⟦x⟧ خطأ"} <span>${pName(X, X.typed.id)}: «${esc(X.typed.text)}»</span></div>` : "");
function pageRoomHost() {
  const X = S, tvOk = Date.now() - tvSeen < 20000;
  let body;
  if (X.phase === "lobby") {
    body = `<h2>بانتظار اللاعبين</h2>${qrLink(link.player(), "انضمام")}<p>امسح الرمز بجوالك أو افتح أبجد واختر «انضم لمجلس»</p><span class="bigcode">${room}</span>
      <div class="plist">${X.players.map((p) => `<span class="${X.teams ? "ink" + (p.team + 1) : ""}">${esc(p.name)} <button class="mini" data-a="kick" data-id="${p.id}" title="إخراج">⟦x⟧</button></span>`).join("") || `<small>ما انضم أحد للحين</small>`}</div>
      <button class="btn" data-a="rnext"${X.players.length ? "" : " disabled"}>ابدأ الجولة ⟦arrow⟧</button>`;
  } else if (X.phase !== "done") {
    const qi = X.qs[X.index];
    body = roomQ(X, "host");
    if (X.phase === "ask") body += `<div data-timeup></div><button class="btn${X.hostPlays ? " line" : ""}" data-a="rreveal">⟦eye⟧ كشف الإجابة${X.hostPlays ? " للجميع" : ""}</button><button class="linkbtn" data-a="rnext">تخطَّ السؤال ⟦arrow⟧</button>`;
    if (X.phase === "ask") body += TYPED(X);
    if (X.phase === "judge") body += `<div class="alertbar t1">${BELL_SVG}<span><b>${pName(X, X.buzz)}</b> سبق بالجرس</span></div>${X.hostPlays ? `<p class="note">ينتظر ${pName(X, X.buzz)} يكتب جوابه من جواله، والموقع يصححه تلقائيًا. أو احكم:</p>` : X.jr ? solTag(qi) : `<button class="btn" data-a="rjr">⟦eye⟧ كشف الإجابة للحكم</button>`}<div class="pair"><button class="btn green" data-a="rjudge" data-ok="1">⟦check⟧ صحيحة</button><button class="btn" data-a="rjudge" data-ok="0">⟦x⟧ خاطئة</button></div>`;
    if (X.phase === "shown") body += `${X.last ? `<b class="ok">إجابة صحيحة · ${pName(X, X.last.id)} +${ar(X.last.pts)}</b>` : ""}${solTag(qi)}<button class="btn" data-a="rnext">${X.index + 1 === X.total ? "النتيجة النهائية" : "السؤال التالي"} ⟦arrow⟧</button>`;
    body += flagBtn(qi);
  } else body = `<div class="win">⟦trophy⟧ نتيجة التحدي</div><button class="btn" data-a="newRoom">مجلس جديد</button>`;
  return `<div class="game">${NAV(TITLES.room, TOOLS(`<button data-a="link" title="الباركودات">⟦qr⟧</button>`))}<section class="wrap suite"><div class="panel session">
    <div class="strip"><b>رمز المجلس <bdi>${room}</bdi></b><a href="${esc(link.tv(room, "room"))}" target="_blank" rel="noopener">شاشة العرض ⟦max⟧</a>${stat(tvOk, "الشاشة متصلة", "الشاشة مو متصلة")}<button class="linkbtn" data-a="panel" data-p="rset">⟦cog⟧</button></div>
    ${panels()}${body}${scoresBox(X, true)}</div></section>${ui.link ? linkModal() : ""}</div>`;
}
function pageRoomTV() {
  const X = V;
  if (!X || X.mode !== "room") return `<div class="game">${NAV(TITLES.room, TOOLS())}<section class="wrap suite"><div class="panel session tv"><h2>بانتظار المضيف</h2><p>الرمز <span class="bigcode">${room}</span></p></div></section></div>`;
  let body;
  if (X.phase === "lobby") body = `<h2>بانتظار اللاعبين</h2><div class="tvjoin">${qrLink(link.player(), "انضمام")}<div><p>امسح الرمز بجوالك أو افتح أبجد واختر «انضم لمجلس»</p><span class="bigcode">${room}</span></div></div><div class="plist">${X.players.map((p) => `<span class="${X.teams ? "ink" + (p.team + 1) : ""}">${esc(p.name)}</span>`).join("")}</div>`;
  else if (X.phase !== "done") {
    const qi = X.qs[X.index];
    body = roomQ(X, "tv") + `<div data-timeup></div>` + TYPED(X);
    if (X.phase === "judge") body += `<div class="ringc big on t1"><div class="disc">${BELL_FILL}</div><b>${pName(X, X.buzz)}</b><small>سبق بالجرس</small></div>`;
    if (X.phase === "shown") body += `${X.last ? `<b class="ok">إجابة صحيحة · ${pName(X, X.last.id)} +${ar(X.last.pts)}</b>` : ""}${solTag(qi)}`;
  } else body = `<div class="win">⟦trophy⟧ نتيجة التحدي</div>`;
  return `<div class="game tvgame">${NAV(TITLES.room, TOOLS())}<section class="wrap suite"><div class="panel session tv">${body}${scoresBox(X, false)}</div></section><div class="roomtag">${room}</div></div>`;
}
function pagePlayer() {
  const X = V, mine = X?.players?.find((p) => p.id === me), saved = ls.get(`abjad:joined:${room}`);
  if (!X || X.mode !== "room") return `<div class="game">${NAV(TITLES.room, TOOLS())}<section class="panel narrow">${online ? "بانتظار المضيف…" : "جارٍ فتح المجلس…"}</section></div>`;
  if (!mine && !saved) return `<div class="game">${NAV(TITLES.room, TOOLS())}<form id="pjoin" class="card form"><h2>انضم للمجلس <bdi>${room}</bdi></h2><label>اسمك في اللعبة<input name="name" value="${esc(ls.get("abjad:myname") || "")}" maxlength="24" required></label>${X.teams ? `<label>فريقك<select name="team"><option value="0">الأزرق</option><option value="1">الأخضر</option></select></label>` : ""}<button class="btn">دخول المجلس ⟦arrow⟧</button></form></div>`;
  if (!mine && X.phase !== "done") { clearTimeout(pagePlayer.t); pagePlayer.t = setTimeout(() => pub("a", { t: "join", id: me, name: saved.name, team: saved.team }), 80); }
  let body = `<div class="strip"><b>رمز المجلس <bdi>${room}</bdi></b><span>${esc(mine?.name || saved?.name || "")}</span></div>`;
  if (X.phase === "lobby") body += `<h2>انضممت للمجلس</h2><p>انتظر المضيف ليبدأ الجولة</p>`;
  else if (X.phase !== "done") {
    const qi = X.qs[X.index];
    body += roomQ(X, "player");
    if (X.phase === "ask") { const bl = X.blocked.includes(me), left = remain(X) > 0, pressed = ui.rang === X.t0; body += `<button class="buzz" data-a="pbuzz"${!bl && left && !pressed ? "" : " disabled"}>${BELL_SVG}<span>${bl ? "انتظر الجولة التالية" : !left ? "انتهى الوقت" : pressed ? "ضغطت! ننتظر…" : "اضغط للإجابة"}</span></button>`; }
    body += TYPED(X);
    if (X.phase === "judge") body += `<h2 class="${X.buzz === me ? "ok" : ""}">${X.buzz === me ? "دورك، جاوب الآن" : pName(X, X.buzz) + " سبق بالجرس"}</h2>${X.buzz === me && X.hostPlays ? (ui.sent === X.index + ":" + X.t0 ? `<p class="note">انرسل جوابك… ننتظر التصحيح</p>` : `<form id="panswer" class="answer"><input name="text" placeholder="اكتب جوابك" aria-label="جوابك" autocomplete="off" maxlength="200" required autofocus><button class="btn">⟦check⟧ أرسل</button></form>`) : ""}`;
    if (X.phase === "shown") body += `${X.last ? `<b class="ok">إجابة صحيحة · ${pName(X, X.last.id)} +${ar(X.last.pts)}</b>` : ""}${solTag(qi)}`;
  } else body += `<div class="win">⟦trophy⟧ نتيجة التحدي</div>`;
  return `<div class="game">${NAV(TITLES.room, TOOLS())}<section class="wrap suite"><div class="panel session">${body}${scoresBox(X, false)}</div></section></div>`;
}

// ── سرعة البديهة ──────────────────────────────────────────────────────────
const LEVELS = [[1, "هادئ"], [2, "سريع · ضعف النقاط"], [3, "خاطف · ثلاثة أضعاف النقاط"]];
const secsFor = (lv) => [10, 15, 20, 30, 45, 60, 90].filter((o) => (lv === 1 && o >= 30) || (lv === 2 && o > 10 && o <= 20) || (lv === 3 && o === 10));
function pageSpeedSetup() {
  const p = prefs("speed"), lv = +(ui.lv || p.level), secs = secsFor(lv), sv = secs.includes(+p.seconds) ? p.seconds : [0, 30, 20, 10][lv];
  return `<div class="page">${NAV(TITLES.speed, TOOLS())}<div class="card"><span class="art">⟦zap⟧</span><h2>${TITLES.speed}</h2><p class="sub">${DESCS.speed}</p>
    <form id="speedSetup" class="form">
      <label>الصعوبة<select name="level" id="lvsel">${LEVELS.map(([v, l]) => `<option value="${v}"${lv === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="check"><input type="checkbox" name="self"${p.self ? " checked" : ""}> أكشف الإجابة وأقيّم نفسي</label>
      <div class="pair"><label>وقت السؤال<select name="seconds">${secs.map((o) => `<option value="${o}"${+sv === o ? " selected" : ""}>${ar(o)} ثانية</option>`).join("")}</select></label><label>عدد الأسئلة<select name="total">${[5, 10, 15, 20].map((v) => `<option value="${v}"${+p.total === v ? " selected" : ""}>${ar(v)}</option>`).join("")}</select></label></div>
      <button class="btn wide">ابدأ التحدي ⟦arrow⟧</button>
      <small class="note">بعد ما تبدأ تقدر تعرضها على شاشة ثانية من زر ⟦qr⟧.</small>
    </form></div></div>`;
}
function quizBody(X, interactive) {
  if (X.phase === "done") return quizDone(X, interactive);
  const qi = X.qs[X.index], q = Q[qi], last = X.results[X.results.length - 1];
  let b = `<div class="strip"><span>سؤال ${ar(X.index + 1)} من ${ar(X.total)}</span><b>${ar(X.score)} نقطة · ${ar(X.streak)} متتالية</b>${X.phase === "ask" ? timeTag(X) : ""}</div>
    <progress max="${X.total}" value="${X.index + 1}"></progress>
    <div class="letterhead"><strong>${q[0]}</strong><span>${CATS[q[3]]}</span></div>
    <h3 class="prompt">${esc(q[1])}</h3><div data-timeup></div>`;
  if (X.phase === "ask" && interactive) b += X.self ? `<button class="btn" data-a="qreveal">⟦eye⟧ كشف الإجابة</button>`
    : `<form id="qanswer" class="answer"><input name="text" placeholder="اكتب إجابتك" aria-label="إجابتك" autocomplete="off" maxlength="200" required><button class="btn">تحقّق</button><button type="button" class="linkbtn" data-a="qskip">تخطَّ السؤال</button></form>`;
  if (X.phase === "judge") {
    b += `${X.typed ? `<p>إجابتك: <b>${esc(X.typed)}</b></p>` : ""}${solTag(qi)}`;
    if (interactive) b += X.frozen > 0 || X.typed ? `<div class="pair"><button class="btn green" data-a="qjudge" data-ok="1">⟦check⟧ صحيحة</button><button class="btn" data-a="qjudge" data-ok="0">⟦x⟧ خاطئة</button></div>` : `<button class="btn" data-a="qjudge" data-ok="0">انتهى الوقت · متابعة</button>`;
  }
  if (X.phase === "shown") {
    b += `<b class="${last?.ok ? "ok" : ""}">${last?.ok ? "إجابة صحيحة · +" + ar(last.points) : "الإجابة الصحيحة"}</b>${solTag(qi)}`;
    if (interactive) b += `<button class="btn" data-a="qnext">${X.index + 1 === X.total ? "النتيجة النهائية" : "السؤال التالي"} ⟦arrow⟧</button>`;
  }
  if (interactive) b += flagBtn(qi);
  return b;
}
function quizDone(X, interactive) {
  const ok = X.results.filter((r) => r.ok).length, daily = X.mode === "daily";
  let b = `<div class="win">⟦trophy⟧ نتيجة التحدي</div><div class="won"><h2>${ar(X.score)} نقطة</h2></div><p>أجبت عن ${ar(ok)} من ${ar(X.total)} إجابة صحيحة</p>`;
  if (interactive) b += daily ? `<button class="btn" data-a="share">⟦share⟧ شارك نتيجتك</button>${dailyBox(true)}` : `<button class="btn" data-a="speedAgain">جولة أخرى</button>`;
  return b + X.results.map((r) => `<details><summary>${r.ok ? "⟦check⟧" : "⟦x⟧"} ${esc(Q[r.qi][1])}</summary><p>${r.text ? "إجابتك " + esc(r.text) + " · " : ""}${ar(r.points)} نقطة · ${ar(r.elapsed)} ث</p>${solTag(r.qi)}</details>`).join("");
}
function pageSpeedHost() {
  const tvOk = Date.now() - tvSeen < 20000;
  return `<div class="game">${NAV(TITLES.speed, TOOLS(`<button data-a="link" title="اعرضها على شاشة ثانية">⟦qr⟧</button>`))}<section class="wrap suite"><div class="panel session">${tvOk ? `<div class="row">${stat(true, "شاشة العرض متصلة", "")}</div>` : ""}${quizBody(S, true)}</div></section>${ui.link ? linkModal() : ""}</div>`;
}
function pageSpeedTV() {
  if (!V || V.mode !== "speed") return `<div class="game">${NAV(TITLES.speed, TOOLS())}<section class="wrap suite"><div class="panel session tv"><h2>بانتظار اللاعب</h2><span class="bigcode">${room}</span></div></section></div>`;
  return `<div class="game tvgame">${NAV(TITLES.speed, TOOLS())}<section class="wrap suite"><div class="panel session tv">${quizBody(V, false)}</div></section><div class="roomtag">${room}</div></div>`;
}

// ── تحدي اليوم ────────────────────────────────────────────────────────────
function dailyBox(done) {
  const s = dailySummary(), L = Object.values(leaders).sort((a, b) => b.score - a.score).slice(0, 20);
  return `<div class="history"><b>${s.today} · توقيت الرياض</b><p>أيام متتالية ${ar(s.streak)} · عدد المشاركات ${ar(s.hist.length)}</p>
    ${done ? `<button class="linkbtn" data-a="publish">⟦trophy⟧ أضف نتيجتك للترتيب</button>` : ""}
    ${s.hist.length ? `<details><summary>سجل التحديات</summary>${s.hist.slice().reverse().map(([d, v]) => `<p>${d} — ${ar(v.score)} نقطة</p>`).join("")}</details>` : ""}
    ${L.length ? `<details open><summary>متصدّرو اليوم</summary>${L.map((x, i) => `<p>${ar(i + 1)}. ${esc(x.name)} · ${ar(x.score)}</p>`).join("")}</details>` : ""}</div>`;
}
function pageDaily() {
  if (!D || D.date !== riyadhDate()) D = dailyState();
  if (D.phase === "intro") return `<div class="page">${NAV(TITLES.daily, TOOLS())}<div class="card"><span class="art">⟦cal⟧</span><h2>${TITLES.daily}</h2><p class="sub">${DESCS.daily}</p>${dailyBox(false)}<p style="text-align:center">لك ٤٥ ثانية لكل سؤال ومحاولة واحدة في هذا المتصفح</p><button class="btn wide" data-a="dstart">افتح تحدي اليوم ⟦arrow⟧</button></div></div>`;
  return `<div class="game">${NAV(TITLES.daily, TOOLS())}<section class="wrap suite"><div class="panel session">${quizBody(D, true)}</div></section></div>`;
}
let dmq = null;
function dailyNet() {
  if (dmq) return; const date = riyadhDate();
  dmq = netConnect((c) => c.subscribe(`abjad2/daily/${date}/+`, { qos: 0 }), (topic, m) => { if (m && m.name) { leaders[topic.split("/").pop()] = m; if (location.hash === "#daily") render(); } });
}

// ── بنك الأسئلة ───────────────────────────────────────────────────────────
function bankList() {
  const f = ui.bank, nq = norm(f.q.trim());
  const rows = Q.filter((q) => (!f.L || q[0] === f.L) && (f.cat < 0 || q[3] === f.cat) && (f.type < 0 || q[4] === f.type) && (!nq || norm(q[1] + " " + q[2]).includes(nq)));
  const shown = rows.slice(0, f.limit);
  return `<p class="count">${ar(rows.length)} سؤال${rows.length > shown.length ? ` — يظهر أول ${ar(shown.length)}` : ""}</p>
    <div class="qlist">${shown.map((q) => `<div class="qi"><span class="lt">${q[0]}</span><div class="q">${esc(q[1])}</div><div class="a${f.hide ? " hid" : ""}" data-a="unhide">${esc(q[2])}</div><div class="meta">${CATS[q[3]]} · ${TYPES[q[4]]} · ${q[5]}</div></div>`).join("")}</div>
    ${rows.length > shown.length ? `<div class="center" style="margin-top:16px"><button class="btn line" data-a="more">عرض المزيد</button></div>` : ""}`;
}
function pageBank() {
  const f = ui.bank, reps = ls.get("abjad:reports") || [];
  const mailBody = encodeURIComponent(reps.map((r) => `${r.id} (${r.letter}) — ${r.reason}\n${r.q}\nالجواب: ${r.a}${r.correction ? "\nالتصحيح: " + r.correction : ""}${r.text ? "\n" + r.text : ""}`).join("\n\n"));
  return `<div class="page">${NAV("بنك الأسئلة", TOOLS())}<div class="bank">
    <h1>بنك الأسئلة</h1>
    <p class="lead">اصنع لعبتك أو جهّز مسابقتك من ١٬٦٨٠ سؤالًا وجوابًا موزّعة على حروف الهجاء.</p>
    <div class="letters"><button data-a="bL" data-l="" class="${f.L ? "" : "on"}">الكل</button>${LETTERS.map((l) => `<button data-a="bL" data-l="${l}" class="${f.L === l ? "on" : ""}">${l}</button>`).join("")}</div>
    <div class="filters">
      <input id="bq" type="search" placeholder="ابحث في الأسئلة والأجوبة…" value="${esc(f.q)}">
      <select id="bcat"><option value="-1">كل الفئات</option>${CATS.map((c, i) => `<option value="${i}"${f.cat === i ? " selected" : ""}>${c}</option>`).join("")}</select>
      <select id="btype"><option value="-1">كل الأنواع</option>${TYPES.map((c, i) => `<option value="${i}"${f.type === i ? " selected" : ""}>${c}</option>`).join("")}</select>
      <div class="chips"><label><input type="checkbox" id="bhide"${f.hide ? " checked" : ""}>إخفاء الأجوبة</label></div>
    </div>
    <div id="blist">${bankList()}</div>
    <h2 class="h2s">شروط الاستخدام</h2>
    <p class="note">يمكنك استخدام أسئلة أبجد ومشاركتها مجانًا للأغراض غير التجارية دون الحاجة إلى إذن مسبق.</p>
    <p class="note">إذا رغبت في استخدام الأسئلة كلها أو بعضها لأغراض تجارية، مثل إدراجها في لعبة مدفوعة أو تطبيق يحقق دخلًا من الإعلانات، فيلزم الحصول على موافقة كتابية مسبقة. لطلب الإذن، أرسل نبذة عن مشروعك وطريقة استخدام الأسئلة إلى <a class="ink1" href="mailto:${MAIL}?subject=${encodeURIComponent("طلب إذن لاستخدام أسئلة أبجد تجاريًا")}">${MAIL}</a></p>
    <h2 class="h2s">تحميل الأسئلة</h2>
    <div class="dl"><a class="btn line sm" href="Abjad-Questions.json" download>للبرمجة وأدوات الذكاء الاصطناعي JSON ⟦dl⟧</a><a class="btn line sm" href="Abjad-Questions.csv" download>للتعديل في إكسل وجداول البيانات CSV ⟦dl⟧</a></div>
    <p class="note">تحتوي كل صيغة على الأسئلة نفسها. أُعدّت الأسئلة قبل نحو عشرين عامًا وصُنّفت آليًا، فراجع المعلومات التي قد تتغيّر بمرور الوقت.</p>
    ${reps.length ? `<h2 class="h2s">بلاغاتك (${ar(reps.length)})</h2><div class="qlist">${reps.map((r) => `<div class="qi"><span class="lt">${esc(r.letter)}</span><div class="q">${esc(r.q)}</div><div class="meta">${esc(r.reason)}${r.correction ? " · التصحيح: " + esc(r.correction) : ""}${r.text ? " · " + esc(r.text) : ""}</div></div>`).join("")}</div><a class="btn line sm" style="margin-top:10px" href="mailto:${MAIL}?subject=${encodeURIComponent("بلاغات عن أسئلة أبجد")}&body=${mailBody}">⟦mail⟧ أرسلها بالإيميل</a>` : ""}
  </div>${FOOT}</div>`;
}

// ── نوافذ عامة ───────────────────────────────────────────────────────────
function reportModal() {
  if (ui.report == null) return "";
  const q = Q[ui.report];
  return `<div class="modal top" data-a="reportClose"><form id="report" class="qbox form" data-stop><h2>بلاغ عن سؤال</h2>
    <div class="excerpt">${esc(q[1])}</div>
    <label>سبب البلاغ<select name="reason" required><option value="" disabled selected>اختر السبب</option>${REASONS.map((r) => `<option>${r}</option>`).join("")}</select></label>
    <label>التصحيح المقترح (اختياري)<input name="correction" maxlength="1500" placeholder="اكتب الصواب إن كنت تعرفه"></label>
    <label>ملاحظات إضافية (اختياري)<textarea name="text" maxlength="1500" placeholder="اكتب ملاحظتك هنا"></textarea></label>
    <small>يُحفظ البلاغ على هذا الجهاز، وتقدر ترسله بالإيميل من بنك الأسئلة. يستمر وقت السؤال أثناء كتابة البلاغ.</small>
    <button class="btn">حفظ البلاغ</button><button type="button" class="linkbtn" data-a="reportClose">إلغاء</button></form></div>`;
}
const howModal = () => (ui.how ? `<div class="modal top" data-a="howClose"><div class="qbox" data-stop><h2>طريقة اللعب</h2>${STEPS}<p class="note">${HOWNOTE}</p><button class="btn" data-a="howClose">تمام</button></div></div>` : "");

// ── التوجيه والرسم ─────────────────────────────────────────────────────────
function route() {
  if (role === "tv") { const m = V?.mode || urlMode; return m === "room" ? pageRoomTV() : m === "speed" ? pageSpeedTV() : pageGridTV(); }
  if (role === "bell") return pageBell();
  if (role === "player") return pagePlayer();
  if (AUTO) { // شاشة النمط التلقائي: تدير اللعبة وتعرضها
    if (!S) {
      const waiting = !online || Date.now() - connectedAt < 3200;
      if (!waiting) { S = create("grid", { ...GRID_DEFAULTS(), ...prefs("grid"), auto: true, bells: true }); setTimeout(commit, 0); return ""; }
      return `<div class="page">${NAV(TITLES.grid, TOOLS())}<div class="card center-card"><span class="art">⟦hex⟧<b>أ</b></span><h2>جاري تجهيز النمط التلقائي…</h2><div class="loader"><i></i><i></i><i></i></div></div></div>`;
    }
    V = S; return pageGridTV();
  }
  if (role === "host") {
    if (!S) {
      if (urlMode === "room") return `<div class="page">${NAV(TITLES.room, TOOLS())}<div class="card"><p>جارٍ فتح المجلس…</p><a class="btn line sm" href="${base}#room">إعداد مجلس جديد</a></div></div>`;
      if (urlMode === "speed") return `<div class="page">${NAV(TITLES.speed, TOOLS())}<div class="card"><p>جارٍ فتح الجولة…</p><a class="btn line sm" href="${base}#speed">جولة جديدة</a></div></div>`;
      applyColors(prefs("grid").colors);
      const waiting = !online || Date.now() - connectedAt < 3200 || (Date.now() - tvSeen < 15000 && Date.now() - connectedAt < 9000); // لو فيه شاشة عرض متصلة ننتظرها ترسل لعبتها
      if (!waiting) { S = create("grid", GRID_DEFAULTS()); setTimeout(commit, 0); return ""; } // ما فيه لعبة → نفتح لعبة بالإعدادات الافتراضية على طول
      if (waiting) return `<div class="page">${NAV("مدير اللعبة", TOOLS())}<div class="card center-card"><span class="art">⟦crown⟧</span><h2>جاري فتح اللعبة…</h2><p class="sub">الرمز <b dir="ltr">${room}</b> — ثواني وتصير مدير اللعبة</p><div class="loader"><i></i><i></i><i></i></div></div></div>`;
      return `<div class="page">${NAV("مدير اللعبة", TOOLS(`<button data-a="link">⟦qr⟧</button>`))}<div class="card"><h2>إعداد التحدي</h2><p class="sub">ما لقينا لعبة شغالة بالرمز <b dir="ltr">${room}</b>، جهّز لعبة جديدة</p>${gridForm(prefs("grid"), true)}</div>${ui.link ? linkModal() : ""}</div>`;
    }
    return S.mode === "room" ? pageRoomHost() : S.mode === "speed" ? pageSpeedHost() : pageGridHost();
  }
  const h = location.hash.split("/")[0];
  if (h === "#bank") return pageBank();
  if (h === "#setup") return pageGridSetup();
  if (h === "#screens") return pageScreens();
  if (h === "#board") return pageGridLocal();
  if (h === "#speed") return pageSpeedSetup();
  if (h === "#room") return pageRoomSetup();
  if (h === "#join") return pageJoin();
  if (h === "#daily") { dailyNet(); return pageDaily(); }
  return pageHome();
}
function render() {
  const X = role === "host" || role === "local" ? S : V;
  applyColors(X?.mode === "grid" ? X.colors : role === "local" ? prefs("grid").colors : DEFC);
  const qsz = (X?.qsize || 1) * (ls.get("abjad:qzoom") || 1); // حجم خط السؤال: من إعدادات المدير × تكبير هذا الجهاز
  document.documentElement.style.setProperty("--qs", String(Math.max(0.5, Math.min(1.8, qsz))));
  if (isTV || (role === "local" && location.hash === "#board")) speakCheck(X);
  const html = route();
  if (!html) return;
  const y = scrollY, ae = document.activeElement, focus = ae?.name || ae?.id, val = ae?.value;
  document.body.classList.toggle("tv", isTV);
  const gate = (isTV || (role === "local" && location.hash === "#board")) && !audioOn() && !muted ? `<button class="sndgate" data-a="sndOn">⟦vol⟧ اضغط هنا لتشغيل الصوت</button>` : "";
  const out = icons(html + (X?.mode === "grid" ? flashTag(X) + logModal(X) : "") + voicesModal() + gate + reportModal() + howModal());
  syncOverlay(X); if (X?.mode === "grid" && X.cur) preImg(X.cur.qi);
  if (out === render.last) { tick(); return; } // ما تغيّر شي → ما نعيد الرسم (أسلس وما يرمش)
  render.last = out;
  const keep = new Set([...$app.querySelectorAll(".modal[data-k]")].map((e) => e.dataset.k));
  $app.innerHTML = out;
  $app.querySelectorAll(".modal[data-k]").forEach((e) => { if (keep.has(e.dataset.k)) e.classList.add("still"); }); // نفس السؤال مفتوح → بدون حركة الفتح من جديد (ما يرمش)
  if (role !== "local" || ["#board", "#daily"].includes(location.hash)) scrollTo(0, y);
  if (focus && ae?.tagName === "INPUT" && ae.type !== "radio" && ae.type !== "checkbox") { const el = document.querySelector(`input[name="${CSS.escape(focus)}"],input#${CSS.escape(focus)}`); if (el) { el.focus(); if (val && !el.value) el.value = val; } }
  tick();
}
let timeUpFor = null, beepFor = null;
function tick() {
  let x = null, ctx = null;
  if (["tv", "bell", "player"].includes(role)) ctx = V; else if (role === "host") ctx = S; else if (location.hash === "#board") ctx = S; else if (location.hash === "#daily") ctx = D;
  if (!ctx) return;
  if (ctx.mode === "grid") x = gTimer(ctx.cur);
  else if (ctx.phase === "ask") x = ctx;
  if (!x || !x.dur) return;
  const left = remain(x), n = Math.ceil(left);
  document.querySelectorAll("[data-timer]").forEach((e) => { e.innerHTML = icons(left > 0 ? `⟦timer⟧ ${ar(n)}` : "⟦timer⟧ انتهى الوقت"); e.classList.toggle("urgent", left <= 5); });
  document.querySelectorAll("[data-bar]").forEach((e) => (e.style.width = `${Math.min(100, (left / x.dur) * 100)}%`));
  const key = `${x.t0}:${ctx.index ?? ""}:${ctx.cur?.ring?.team ?? ""}`;
  if (left <= 0) {
    document.querySelectorAll("[data-timeup]").forEach((e) => (e.innerHTML = `<p class="urgent timeup">انتهى الوقت</p>`));
    if (timeUpFor !== key) {
      timeUpFor = key; beep(200, 0.6);
      if (ctx.mode === "grid" && (role === "host" || role === "local")) {
        const typing = document.activeElement?.closest?.("#gcheck") && document.activeElement.value?.trim();
        if (typing) { timeUpFor = null; return; } // المدير يكتب الجواب → ننتظره
        if (ctx.cur?.ring && (!ctx.cur.ring.pass || ctx.auto)) { buzzMe([200]); G.pass(ctx); commit(); toast("خلص الوقت — الفرصة للفريق الثاني"); } // انتقال تلقائي
        else render();
      }
      if ((ctx.mode === "speed" && role === "host") || (ctx.mode === "daily" && role === "local")) { // انتهى الوقت = كشف أو إجابة فاضية
        if (ctx.phase === "ask") { if (ctx.self) SP.reveal(ctx); else SP.answer(ctx, ""); if (ctx === D) { saveDaily(); render(); } else commit(); }
      }
    }
  } else if (left < 3.5 && beepFor !== key + n) { beepFor = key + n; beep(560, 0.08); }
}
setInterval(tick, 200);

function confetti() {
  const d = document.createElement("div"); d.className = "conf";
  for (let i = 0; i < 60; i++) { const x = document.createElement("i"); x.style.left = `${(i * 37) % 100}%`; x.style.animationDelay = `${i * 0.05}s`; d.appendChild(x); }
  document.body.appendChild(d); setTimeout(() => d.remove(), 4000);
}
function fullscreen() {
  const d = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
  else { const p = (d.requestFullscreen || d.webkitRequestFullscreen)?.call(d); p?.catch?.(() => {}); }
}
const go = (url) => { location.href = url; };
function startRemote(mode, p, asTV) { const c = newCode(); ls.set("abjad:pending", { room: c, mode, p }); go(asTV === "auto" ? link.auto(c) : asTV ? link.tv(c, mode) : link.host(c, mode)); }

// ── الأحداث ──────────────────────────────────────────────────────────────
document.addEventListener("click", (e) => {
  const cellEl = e.target.closest("[data-cell]");
  if (cellEl && role === "bell" && V?.mode === "grid" && !e.target.closest(".modal")) { const i = +cellEl.dataset.cell; if (canPick(V, bellTeam, me) && !V.owner[i]) { ui.pickCell = i; render(); } return; }
  if (cellEl && (role === "local" || role === "host") && S?.mode === "grid" && !e.target.closest(".modal")) {
    const i = +cellEl.dataset.cell;
    if (S.auto) { if (!S.cur && !S.autoNext && !S.win && S.started !== false && !S.owner[i] && !ansActive(S)) { S.autoNext = { cell: i, at: Date.now() + 2500 }; commit(); } return; }
    if (S.cur) return;
    if (S.owner[i] || S.win) { ui.menu = i; render(); return; }
    if (S.started === false && i !== midCell(S.size)) { toast(`البداية من حرف «${S.letters[midCell(S.size)]}» اللي في الوسط`); return; }
    G.open(S, i); commit(); return;
  }
  const el = e.target.closest("[data-a]");
  if (!el) return;
  const stop = e.target.closest("[data-stop]");
  if (stop && !stop.contains(el)) return;
  const a = el.dataset.a, d = el.dataset;
  switch (a) {
    case "home": go(base); return;
    case "mute": muted = !muted; ls.set("abjad:mute", muted ? 1 : 0); render(); return;
    case "full": fullscreen(); return;
    case "voices": ui.voices = true; TTS.pick(); render(); return;
    case "voicesClose": ui.voices = false; render(); return;
    case "voicePick": ls.set("abjad:voice", d.v); TTS.pick(); { const X = role === "tv" ? V : S; playQ(X?.cur ? X.cur.qi : 0, true); } render(); return;
    case "voiceTest": { const X = role === "tv" ? V : S; playQ(X?.cur ? X.cur.qi : 0, true); return; }
    case "pickL": ui.pickCell = +d.i; render(); return;
    case "pickNo": ui.pickCell = null; render(); return;
    case "pickYes": if (ui.pickCell != null && V) { pub("a", { t: "pick", team: bellTeam, cell: ui.pickCell, id: me }); buzzMe([40]); toast(`اخترتوا حرف «${V.letters[ui.pickCell]}»`); ui.pickCell = null; render(); } return;
    case "logOpen": ui.log = +d.t; render(); return;
    case "logClose": ui.log = null; render(); return;
    case "sayTV": if (S?.cur) { S.sayReq = rid(); commit(); toast("شاشة العرض تعيد قراءة السؤال"); } return;
    case "sndOn": unlockAudio(); beep(660, 0.15); setTimeout(render, 350); return;
    case "speakQ": { const X = role === "tv" ? V : S; if (X?.cur) playQ(X.cur.qi, true); return; }
    case "frameSwap": {
      const B = role === "tv" ? V : S; if (!B || B.mode !== "grid") return;
      const nf = frameOf(B) === "zig" ? "box" : "zig", name = nf === "zig" ? "الإطار المتصل بالخلايا" : "الإطار المستقيم";
      if (role === "tv") { ls.set("abjad:tvframe", { f: nf, base: B.frame || "box" }); render(); }
      else { G.settings(S, { frame: nf }); commit(); }
      toast(name); return;
    }
    case "giveUp": if (role === "bell") { pub("a", { t: "giveup", team: bellTeam, id: me }); buzzMe([60]); } return;
    case "qrToggle": ui.hideQR = !ui.hideQR; ls.set("abjad:hideqr", ui.hideQR ? 1 : 0); render(); return;
    case "howModal": e.preventDefault(); ui.how = true; render(); return;
    case "howClose": ui.how = false; render(); return;
    case "report": ui.report = +d.q; render(); return;
    case "reportClose": ui.report = null; render(); return;
    case "copy": navigator.clipboard?.writeText(d.u).then(() => toast("انتسخ الرابط"), () => prompt("انسخ الرابط", d.u)); return;
    case "link": ui.link = true; render(); return;
    case "linkClose": ui.link = false; render(); return;
    case "panel": ui.panel = ui.panel === d.p || !d.p ? null : d.p; render(); if (ui.panel) setTimeout(() => document.querySelector(`#${ui.panel === "names" ? "names" : ui.panel}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 30); return;
    case "menuClose": ui.menu = null; render(); return;
    case "qsizeAll": if (S) { S.qsize = Math.max(0.6, Math.min(1.6, Math.round(((S.qsize || 1) + +d.d) * 10) / 10)); G.settings(S, { qsize: S.qsize }); commit(); } return;
    case "qzoom": { const z = Math.max(0.6, Math.min(1.6, Math.round(((ls.get("abjad:qzoom") || 1) + +d.d) * 10) / 10)); ls.set("abjad:qzoom", z); toast("حجم خط السؤال " + ar(Math.round(z * 100)) + "٪"); render(); return; }
    case "setsec": { const fm = el.closest("form"); fm.querySelector('input[name="timer"]').value = d.v; fm.querySelectorAll('[data-a="setsec"]').forEach((b) => b.classList.toggle("on", b === el)); return; }
    case "preset": { const [c1, c2] = d.c.split(","); const f = el.closest("form"); for (const [n, c] of [["c1", c1], ["c2", c2]]) { const r = f.querySelector(`input[name="${n}"][value="${c}"]`); if (r) r.checked = true; f.querySelector(`input[name="${n}_x"]`).value = c.toLowerCase(); ui.custom = { ...(ui.custom || {}), [n]: false }; } applyColors([c1, c2]); return; }
    // تحدي الحروف
    case "decide": G.decide(S, +d.t); if (S.win) confetti(); commit(); return;
    case "reveal": case "other": case "retime": case "close": case "undo": case "pass": case "nobody": G[a](S); commit(); return;
    case "ringLocal": if (G.ring(S, +d.t, "", Date.now())) { ding(); commit(); } return;
    case "round": if (!S.win && S.owner.some(Boolean) && !confirm("تبي تبدأ جولة جديدة؟ اللوحة الحالية بتنمسح.")) return; G.round(S); commit(); return;
    case "turn": if (S && !S.cur && !S.win) { G.turn(S, +d.t); commit(); } return;
    case "gscore": G.score(S, +d.t, +d.d); commit(); return;
    case "grounds": G.rounds(S, +d.t, +d.d); commit(); return;
    case "setCell": G.setCell(S, +d.i, +d.o); ui.menu = null; commit(); return;
    case "newGame": if (confirm("تبي تبدأ لعبة جديدة بإعدادات جديدة؟")) { S = null; ls.del(HKEY); pub("s", { reset: 1 }, true); render(); } return;
    case "toRemote": { // اللعبة اللي على هذا الجهاز تصير لعبة بباركود: هذا الجهاز مدير، وتطلع باركودات الشاشة والأجراس
      if (!S || S.mode !== "grid") return;
      const c = newCode(); ls.set(`abjad:host:${c}`, { ...S, host: me, rev: (S.rev || 0) + 1 });
      go(link.host(c, "grid") + "#link"); return;
    }
    case "becomeTV": go(link.tv(room, S?.mode || urlMode)); return;
    // الجرس: نرسل وقت الضغطة بساعة جهاز المدير عشان يعرف مين الأسبق فعلًا
    case "ring": {
      if (Date.now() - (ui.downAt || 0) < 900) return; // انضغط أصلًا من أول لمسة
      if (!V?.cur || el.getAttribute("aria-disabled")) return;
      const at = Date.now() - clockOff;
      ui.rang = V.cur.t0; ui.rangAt = Date.now(); setTimeout(render, 2600); buzzMe([60]); beep(460, 0.15);
      pub("a", { t: "ring", team: bellTeam, name: ls.get("abjad:myname") || "", id: me, at });
      render(); return;
    }
    // المجالس
    case "rnext": R.next(S); commit(); return;
    case "rreveal": R.reveal(S); commit(); return;
    case "rjr": S.jr = true; commit(); return;
    case "rjudge": R.judge(S, d.ok === "1"); commit(); return;
    case "kick": R.kick(S, d.id); commit(); return;
    case "rscore": R.score(S, d.id, +d.d); commit(); return;
    case "newRoom": if (S?.phase !== "done" && !confirm("تبي تنهي المجلس الحالي؟")) return; ls.del(HKEY); go(base + "#room"); return;
    case "pbuzz": { if (Date.now() - (ui.downAt || 0) < 900) return; const at = Date.now() - clockOff; ui.rang = V.t0; buzzMe([60]); beep(460, 0.15); pub("a", { t: "buzz", id: me, at }); render(); return; }
    // سرعة البديهة وتحدي اليوم
    case "qreveal": case "qskip": case "qjudge": case "qnext": {
      const X = role === "host" ? S : D;
      if (a === "qreveal") SP.reveal(X); else if (a === "qskip") SP.answer(X, ""); else if (a === "qjudge") SP.judge(X, d.ok === "1"); else SP.next(X);
      if (X === D) { saveDaily(); render(); } else commit(); return;
    }
    case "speedAgain": ls.del(HKEY); go(base + "#speed"); return;
    case "dstart": D.phase = "ask"; D.t0 = Date.now(); saveDaily(); render(); return;
    case "share": { const ok = D.results.filter((r) => r.ok).length; const t = "تحدي أبجد اليوم " + D.results.map((r) => (r.ok ? "🟩" : "⬜")).join("") + " " + ok + "/5 " + base + "#daily"; if (navigator.share) navigator.share({ text: t }).catch(() => {}); else prompt("انسخ النتيجة", t); return; }
    case "publish": { const n = prompt("اسمك في ترتيب اليوم", ls.get("abjad:myname") || ""); if (!n) return; ls.set("abjad:myname", n.trim()); if (dmq?.connected) { dmq.publish(`abjad2/daily/${D.date}/${me}`, JSON.stringify({ name: n.trim().slice(0, 24), score: D.score }), { qos: 1, retain: true }); toast("انضافت نتيجتك للترتيب"); } else toast("ما فيه اتصال، جرّب بعد شوي"); return; }
    // بنك الأسئلة
    case "bL": ui.bank.L = d.l; ui.bank.limit = 50; render(); return;
    case "more": ui.bank.limit += 50; document.getElementById("blist").innerHTML = bankList(); return;
    case "unhide": el.classList.remove("hid"); return;
  }
});
// الجرس يستجيب من أول لمسة (قبل ما يكتمل الضغط)، ويبان إنه انضغط على طول
document.addEventListener("pointerdown", (e) => {
  const b = e.target.closest('[data-a="ring"],[data-a="pbuzz"]');
  if (!b || b.disabled || b.getAttribute("aria-disabled")) return;
  e.preventDefault(); ui.downAt = Date.now();
  b.classList.add("pressed"); const sp = b.querySelector("span"); if (sp) sp.textContent = "ضغطت!";
  const at = Date.now() - clockOff; buzzMe([50]); beep(880, 0.12);
  if (b.dataset.a === "ring") { if (!V?.cur) return; ui.rang = V.cur.t0; ui.rangAt = Date.now(); setTimeout(render, 2600); pub("a", { t: "ring", team: bellTeam, name: ls.get("abjad:myname") || "", id: me, at }); }
  else { ui.rang = V?.t0; pub("a", { t: "buzz", id: me, at }); }
  setTimeout(render, 250);
}, { passive: false });
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const id = e.target.id, f = new FormData(e.target);
  if (id === "gridSetup") {
    const p = readGrid(f);
    if (role === "host") { S = create("grid", p); commit(); return; }
    const where = f.get("where") || "one"; ls.set("abjad:where", where);
    if (where === "two") return startRemote("grid", p, true);
    if (where === "auto") return startRemote("grid", { ...p, auto: true, bells: true, hostPlays: false }, "auto");
    S = create("grid", p); commit(); location.hash = "#board";
  } else if (id === "roomSetup") {
    const cats = f.getAll("cat").map(Number);
    startRemote("room", { teams: f.has("teams"), seconds: +f.get("seconds"), total: +f.get("total"), cats: cats.length ? cats : [0, 1, 2, 3, 4], show: readShow(f), hostPlays: f.has("hostPlays") }, false);
  } else if (id === "speedSetup") {
    startRemote("speed", { level: +f.get("level"), self: f.has("self"), seconds: +f.get("seconds"), total: +f.get("total") }, false);
  } else if (id === "join" || id === "join2") {
    const code = String(f.get("code") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < 4) return toast("اكتب الرمز اللي ظاهر على الشاشة");
    if (id === "join") { const name = String(f.get("name")).trim(); ls.set("abjad:myname", name); ls.set(`abjad:joined:${code}`, { name, team: +f.get("team") }); return go(link.player(code)); }
    const as = e.submitter?.value || "tv";
    go(as === "tv" ? link.tv(code, "") : as === "host" ? link.host(code, "") : as === "player" ? link.player(code) : link.bell(as === "bell1" ? 1 : 0, code));
  } else if (id === "pjoin") {
    const name = String(f.get("name")).trim(); ls.set("abjad:myname", name); const team = +(f.get("team") || 0);
    ls.set(`abjad:joined:${room}`, { name, team }); pub("a", { t: "join", id: me, name, team }); render();
  } else if (id === "names") { G.names(S, String(f.get("a")).trim(), String(f.get("b")).trim()); ui.panel = null; commit(); toast("انحفظت"); }
  else if (id === "gset") {
    const cats = f.getAll("cat").map(Number), p = readGrid(f);
    const o = { frame: f.get("frame") === "zig" ? "zig" : "box", qsize: +f.get("qsize") || 1, timer: Math.max(0, Math.min(60, Math.round(+f.get("timer") || 0))), bells: f.has("bells"), hostPlays: f.has("hostPlays"), cats: cats.length ? cats : S.cats, colors: p.colors };
    o.show = role === "host" ? { ...readShow(f), ...(AUTO ? { ctl: S.show.ctl, bell: S.show.bell } : {}) } : { ...S.show, one: f.has("sh_one") }; o.voice = readVoice(f);
    if (role === "host") { o.auto = f.has("auto"); if (o.auto) o.bells = true; if (o.auto && !S.auto) { o.bells = true; o.picker = S.turn || 0; o.autoNext = null; } }
    const newSize = +f.get("size") || S.size;
    if (newSize !== S.size && S.owner.some(Boolean) && !S.win && !confirm("تغيير الحجم يمسح اللوحة الحالية ويبدأ جولة جديدة. تكمل؟")) return;
    G.settings(S, o); G.names(S, String(f.get("a") || "").trim(), String(f.get("b") || "").trim());
    if (newSize !== S.size) { S.size = newSize; S.owner = Array(newSize * newSize).fill(0); G.round(S); S.round--; const pp = prefs("grid"); pp.size = newSize; ls.set("abjad:prefs:grid", pp); }
    ui.panel = null; commit(); toast("انحفظت الإعدادات");
  } else if (id === "rset") { S.show = readShow(f); S.hostPlays = f.has("hostPlays"); const p = prefs("room"); p.show = S.show; ls.set("abjad:prefs:room", p); ui.panel = null; commit(); }
  else if (id === "gcheck") {
    if (!S?.cur) return; const c = S.cur, text = String(f.get("text") || "").trim();
    if (c.ring) { // فيه فريق ضغط الجرس → الحكم فوري لفريقه (بدون انتظار يتعارض مع انتهاء الوقت)
      const ok = G.answer(S, c.ring.team, text, "", "host"); if (ok) { beep(880); if (S.win) confetti(); } else { beep(300); buzzMe([120]); }
      ui.flashUntil = Date.now() + 3500; setTimeout(render, 3600); commit(); return;
    }
    const ok = matches(text, c.qi); c.check = { text, ok }; if (ok) beep(880); else { beep(300); buzzMe([120]); } commit();
  }
  else if (id === "panswer") { pub("a", { t: "answer", id: me, text: String(f.get("text") || "").trim() }); ui.sent = V?.index + ":" + V?.t0; render(); }
  else if (id === "bans") { const text = String(f.get("text") || "").trim(); if (!text || !V) return; pub("a", { t: "ganswer", team: bellTeam, text, name: ls.get("abjad:myname") || "", id: me }); buzzMe([40]); beep(520, 0.1); e.target.reset(); toast("انرسل جوابكم"); }
  else if (id === "myname") { ls.set("abjad:myname", String(f.get("n")).trim()); toast("انحفظ اسمك"); render(); }
  else if (id === "qanswer") { const X = role === "host" ? S : D; SP.answer(X, f.get("text")); if (X === D) { saveDaily(); render(); } else commit(); }
  else if (id === "report") {
    const q = Q[ui.report], reps = ls.get("abjad:reports") || [];
    reps.push({ id: q[5], letter: q[0], q: q[1], a: q[2], reason: f.get("reason"), correction: String(f.get("correction") || ""), text: String(f.get("text") || ""), at: Date.now() });
    ls.set("abjad:reports", reps); ui.report = null; render(); toast("حُفظ البلاغ على هذا الجهاز");
  }
});
document.addEventListener("input", (e) => {
  const t = e.target, id = t.id, b = ui.bank;
  if (t.name === "where" && t.form?.id === "gridSetup") { t.form.className = `form w-${t.value}`; ls.set("abjad:where", t.value); return; } // نعرض بس الخيارات اللي تهم هذي الطريقة
  if (id === "lvsel") { ui.lv = +t.value; render(); return; }
  if (id === "rateIn") { ls.set("abjad:rate", +t.value); document.getElementById("rateOut").textContent = ar(Math.round(+t.value * 100)) + "٪"; return; }
  if (id === "qsizeIn") { document.getElementById("qsizeOut").textContent = ar(Math.round(+t.value * 100)) + "٪"; document.documentElement.style.setProperty("--qs", String(+t.value * (ls.get("abjad:qzoom") || 1))); return; }
  if (t.name === "c1" || t.name === "c2" || t.name === "c1_x" || t.name === "c2_x") { // معاينة الألوان مباشرة
    const n = t.name.slice(0, 2), f = t.form;
    if (t.type === "color") { ui.custom = { ...(ui.custom || {}), [n]: true }; f.querySelectorAll(`input[name="${n}"]`).forEach((r) => (r.checked = false)); }
    else { ui.custom = { ...(ui.custom || {}), [n]: false }; f.querySelector(`input[name="${n}_x"]`).value = t.value.toLowerCase(); }
    const col = (k) => (ui.custom?.[k] ? f.querySelector(`input[name="${k}_x"]`).value : f.querySelector(`input[name="${k}"]:checked`)?.value || f.querySelector(`input[name="${k}_x"]`).value);
    applyColors([col("c1"), col("c2")]); return;
  }
  if (id === "bq") b.q = t.value; else if (id === "bcat") b.cat = +t.value; else if (id === "btype") b.type = +t.value; else if (id === "bhide") b.hide = t.checked; else return;
  b.limit = 50; document.getElementById("blist").innerHTML = bankList();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && (ui.menu != null || ui.link || ui.report != null || ui.how)) { ui.menu = null; ui.link = false; ui.report = null; ui.how = false; render(); } });
addEventListener("hashchange", () => {
  const h = location.hash;
  if (h === "#games" || h === "#how") { if (!document.getElementById("games")) render(); document.getElementById(h.slice(1))?.scrollIntoView({ behavior: "smooth" }); return; }
  ui.panel = null; ui.custom = null; render(); scrollTo(0, 0);
});

// ── البداية ──────────────────────────────────────────────────────────────
{
  const p = ls.get("abjad:pending");
  if (p && p.room === room && (role === "host" || role === "tv")) {
    ls.del("abjad:pending");
    const X = create(p.mode, p.p);
    if (role === "host") { S = X; save(); }
    else { // شاشة العرض تجهّز اللعبة، وأول جوال يمسح باركود المدير يستلمها
      X.rev = 1; V = X; ls.set(HKEY, X);
      const first = () => { if (mq?.connected) mq.publish(`${T}/s`, JSON.stringify(X), { qos: 1, retain: true }); else setTimeout(first, 400); };
      setTimeout(first, 300);
    }
  }
  if (role === "tv" && !V) { const c = ls.get(HKEY); if (c?.v === 2) V = c; }
}
if (role === "host" && location.hash === "#link") { ui.link = true; history.replaceState(null, "", location.pathname + location.search); }
if (role === "bell") addEventListener("pagehide", () => { try { pub("a", { t: "bye", role, id: me, team: bellTeam }); } catch { /* */ } });
if (isTV) { const wl = () => { try { navigator.wakeLock?.request("screen").catch(() => {}); } catch { /* */ } }; wl(); document.addEventListener("visibilitychange", () => !document.hidden && wl()); }
render();
connect();
if (location.hash === "#games" || location.hash === "#how") setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView(), 50);
