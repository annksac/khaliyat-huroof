/**
 * كلمات — لعبة كلمات عربية على لوحة 15×15 (حتى 4 لاعبين/مجموعات + شاشة عرض).
 * القواعد مطابقة لملف «مسابقة سكرابل العربية»:
 *  - اللوحة وتوزيع الحروف وقيمها كما في جدول اللوحة.
 *  - القرعة: كل لاعب يسحب حرفاً، والأقل ترتيباً أبجدياً يبدأ، ثم يكمل إلى 7.
 *  - الكلمة تُبنى بخط مستقيم وتُقرأ من أي اتجاه، وتُحسب نقاط حروف الكلمة فقط.
 *  - الفراغ: مربع بلا حرف (0 نقطة) يفصل كلمتين في نفس الدور أو يحجز مربعاً.
 *  - التحدي: يحكم فيه المنظم بالمعجم؛ الكلمة الخاطئة تُحذف، والتحدي الخاطئ يضيّع دور المتحدي.
 * دوال نقية بدون عشوائية خارجية (البذرة داخل الحالة).
 */

export const meta = { game: "كلمات", minPlayers: 1, maxPlayers: 40 };

const N = 15;
const MAXP = 4;
// الحرف: [العدد، القيمة] — من جدول «توزيع الأحرف» المطبوع على اللوحة (المجموع 100)
const TILES = {
  "ا": [8, 1], "ب": [4, 2], "ت": [4, 2], "ث": [3, 3], "ج": [4, 1], "ح": [3, 1], "خ": [3, 1],
  "د": [3, 2], "ذ": [3, 2], "ر": [3, 2], "ز": [3, 2], "س": [3, 2], "ش": [3, 2],
  "ص": [3, 4], "ض": [3, 4], "ط": [2, 4], "ظ": [2, 5], "ع": [3, 4], "غ": [2, 8],
  "ف": [3, 3], "ق": [3, 3], "ك": [3, 4], "ل": [4, 1], "م": [3, 1], "ن": [3, 1],
  "ه": [3, 1], "و": [3, 1], "ي": [3, 1], "ء": [3, 8], "أ": [3, 10], "ؤ": [3, 10], "ئ": [2, 6],
  "?": [2, 0],
};
export const VALUES = Object.fromEntries(Object.entries(TILES).map(([k, v]) => [k, v[1]]));
const ALPHA = "اأءؤئبتثجحخدذرزسشصضطظعغفقكلمنهوي";
const alphaRank = (ch) => {
  const i = ALPHA.indexOf(ch);
  return i < 0 ? 99 : i;
};

// مربعات اللوحة (بالمسافة عن المركز). النجمة مربع بداية فقط بدون مضاعفة.
const PREM = {};
function putPrem(kind, list) {
  for (const [a, b] of list) PREM[a + "," + b] = kind;
}
putPrem("TW", [[7, 7], [7, 0], [0, 7]]);
putPrem("DW", [[6, 6], [5, 5], [4, 4], [3, 3]]);
putPrem("TL", [[2, 6], [6, 2], [2, 2]]);
putPrem("DL", [[4, 7], [7, 4], [1, 5], [5, 1], [0, 4], [4, 0], [1, 1]]);

export function prem(x, y) {
  return PREM[Math.abs(x - 7) + "," + Math.abs(y - 7)] || null;
}
function val(cell) {
  if (!cell || cell === "_" || cell === "?") return 0;
  return TILES[cell][1];
}
function rnd(seed) {
  const t = (seed + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), 1 | t);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return [t, (r ^ (r >>> 14)) >>> 0];
}
function shuffle(list, seed) {
  const arr = [...list];
  let s = seed;
  for (let i = arr.length - 1; i > 0; i--) {
    const [ns, v] = rnd(s);
    s = ns;
    const j = v % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return [arr, s];
}
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
function isInt(v) {
  return Number.isInteger(v);
}
const bad = (error) => ({ ok: false, error });

export function setup(players) {
  return {
    phase: "lobby",
    order: [], // ترتيب الدخول — أول واحد هو المنظم
    seq: [], // ترتيب اللعب بعد القرعة
    names: {},
    scores: {},
    racks: {},
    bag: [],
    board: null,
    turn: 0,
    idle: 0,
    seed: hash(String(players[0] || "x")),
    last: null,
    log: [],
    draw: null,
    undo: null,
    dispute: null,
    skip: {},
    moveNo: 0,
    winners: [],
  };
}

/**
 * يفحص الحركة ويحسب الكلمات والنقاط. تُستخدم في السيرفر وفي معاينة الجوال.
 * opt: { dir: "h"|"v" لحرف واحد، cut: [من البداية، من النهاية]، rev: قراءة معكوسة }
 */
export function evaluate(board, rack, tiles, opt) {
  const o = opt || {};
  if (!Array.isArray(tiles) || tiles.length < 1 || tiles.length > 7) return bad("حط حرف واحد على الأقل");
  const placed = new Map();
  const used = new Set();
  for (const t of tiles) {
    if (!t || !isInt(t.x) || !isInt(t.y) || !isInt(t.i)) return bad("حركة غير صالحة");
    if (t.x < 0 || t.x >= N || t.y < 0 || t.y >= N) return bad("خارج اللوحة");
    if (t.i < 0 || t.i >= rack.length || used.has(t.i)) return bad("حرف غير موجود عندك");
    const k = t.y * N + t.x;
    if (board[k] || placed.has(k)) return bad("الخانة مشغولة");
    used.add(t.i);
    placed.set(k, { x: t.x, y: t.y, i: t.i, c: rack[t.i] === "?" ? "_" : rack[t.i] });
  }
  const list = [...placed.values()];
  const started = board.some((c) => c && c !== "_");
  const at = (x, y) => {
    if (x < 0 || x >= N || y < 0 || y >= N) return null;
    const k = y * N + x;
    return board[k] || (placed.has(k) ? placed.get(k).c : null);
  };
  // الفراغ لحاله: حجز مربع (بعد ما تبدأ اللعبة)
  if (list.length === 1 && list[0].c === "_") {
    if (!started) return bad("ابدأ بكلمة تمر بالنجمة أول");
    return { ok: true, words: [], score: 0, placed: list };
  }
  const sameY = list.every((t) => t.y === list[0].y);
  const sameX = list.every((t) => t.x === list[0].x);
  if (!sameY && !sameX) return bad("الحروف لازم تكون بخط مستقيم، مو متعرجة");
  let horiz = sameY;
  if (list.length === 1) {
    const t = list[0];
    const hN = Boolean(at(t.x - 1, t.y) || at(t.x + 1, t.y));
    const vN = Boolean(at(t.x, t.y - 1) || at(t.x, t.y + 1));
    horiz = o.dir === "h" ? true : o.dir === "v" ? false : hN || !vN;
  }
  if (!started) {
    if (!placed.has(7 * N + 7)) return bad("أول كلمة لازم تمر بالنجمة في الوسط");
  } else {
    const touches = list.some((t) =>
      [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const x = t.x + dx;
        const y = t.y + dy;
        return x >= 0 && x < N && y >= 0 && y < N && board[y * N + x];
      }),
    );
    if (!touches) return bad("لازم الكلمة تتصل بحروف موجودة على اللوحة");
  }
  const [dx, dy] = horiz ? [1, 0] : [0, 1];
  let x = list[0].x;
  let y = list[0].y;
  while (at(x - dx, y - dy)) {
    x -= dx;
    y -= dy;
  }
  const run = [];
  while (at(x, y)) {
    const k = y * N + x;
    run.push({ x, y, c: at(x, y), fresh: placed.has(k) });
    x += dx;
    y += dy;
  }
  if (run.filter((c) => c.fresh).length !== list.length) return bad("الحروف لازم تكون متصلة بدون خانات فاضية");
  // الفراغ يفصل الكلمات
  const segs = [];
  let cur = [];
  for (const c of run) {
    if (c.c === "_") {
      segs.push(cur);
      cur = [];
    } else cur.push(c);
  }
  segs.push(cur);
  const mine = segs.filter((s) => s.some((c) => c.fresh));
  if (!mine.length) return bad("حط حروف مع الفراغ عشان تكوّن كلمة");
  const cut = Array.isArray(o.cut) ? o.cut : [0, 0];
  const a = isInt(cut[0]) && cut[0] > 0 ? cut[0] : 0;
  const b = isInt(cut[1]) && cut[1] > 0 ? cut[1] : 0;
  if (a) {
    const s = mine[0];
    if (a >= s.length || s.slice(0, a).some((c) => c.fresh)) return bad("ما تقدر تقص أكثر");
    mine[0] = s.slice(a);
  }
  if (b) {
    const s = mine[mine.length - 1];
    if (b >= s.length || s.slice(s.length - b).some((c) => c.fresh)) return bad("ما تقدر تقص أكثر");
    mine[mine.length - 1] = s.slice(0, s.length - b);
  }
  const words = [];
  let score = 0;
  for (const s of mine) {
    if (s.length < 2) return bad("كل كلمة لازم تكون حرفين أو أكثر");
    let sum = 0;
    let mult = 1;
    let text = "";
    for (const c of s) {
      let v = val(c.c);
      if (c.fresh) {
        const p = prem(c.x, c.y);
        if (p === "DL") v *= 2;
        else if (p === "TL") v *= 3;
        else if (p === "DW") mult *= 2;
        else if (p === "TW") mult *= 3;
      }
      sum += v;
      text += c.c;
    }
    words.push(o.rev ? [...text].reverse().join("") : text);
    score += sum * mult;
  }
  return { ok: true, words, score, placed: list };
}
const optOf = (a) => ({ dir: a.dir, cut: a.cut, rev: a.rev === true });

export function validateAction(state, pid, a) {
  if (!a || typeof a !== "object" || typeof a.t !== "string") return bad("حركة غير صالحة");
  const seated = state.order.includes(pid);
  const host = state.order[0] === pid;
  const judge = host || String(pid).startsWith("tv-");
  const myTurn = state.phase === "play" && state.seq[state.turn] === pid && !state.dispute;
  switch (a.t) {
    case "sit": {
      if (typeof a.name !== "string" || !a.name.trim() || a.name.trim().length > 14) return bad("اكتب اسمك (حتى 14 حرف)");
      if (seated) return { ok: true };
      if (state.phase !== "lobby") return bad("اللعبة بدأت، انتظر الجولة الجاية");
      if (state.order.length >= MAXP) return bad("اللعبة ممتلئة (4 لاعبين)");
      return { ok: true };
    }
    case "leave":
      return seated && state.phase === "lobby" ? { ok: true } : bad("ما تقدر تطلع الحين");
    case "start":
      if (!host || state.phase !== "lobby") return bad("المنظم بس يبدأ اللعبة");
      if (state.order.length < 2) return bad("تحتاج لاعبين على الأقل");
      return isInt(a.seed) ? { ok: true } : bad("حركة غير صالحة");
    case "play": {
      if (!myTurn) return bad(state.dispute ? "فيه تحدي — انتظر قرار المنظم" : "مو دورك");
      const res = evaluate(state.board, state.racks[pid], a.tiles, optOf(a));
      return res.ok ? { ok: true } : res;
    }
    case "swap": {
      if (!myTurn) return bad("مو دورك");
      const rack = state.racks[pid];
      if (!Array.isArray(a.idx) || a.idx.length < 1 || a.idx.length > rack.length) return bad("اختر حروف للتبديل");
      if (state.bag.length < a.idx.length) return bad("الحقيبة ما فيها حروف كفاية للتبديل");
      if (new Set(a.idx).size !== a.idx.length) return bad("حركة غير صالحة");
      if (!a.idx.every((i) => isInt(i) && i >= 0 && i < rack.length)) return bad("حركة غير صالحة");
      return { ok: true };
    }
    case "pass":
      return myTurn ? { ok: true } : bad("مو دورك");
    case "challenge":
      if (!state.undo || state.dispute) return bad("ما فيه كلمة تتحداها الحين");
      if (!seated || state.undo.by === pid) return bad("ما تقدر تتحدى");
      return { ok: true };
    case "judge":
      if (!state.dispute) return bad("ما فيه تحدي");
      if (!judge) return bad("القرار للمنظم (بعد الرجوع للمعجم)");
      return typeof a.ok === "boolean" ? { ok: true } : bad("حركة غير صالحة");
    case "stop":
      return host && state.phase === "play" ? { ok: true } : bad("المنظم بس ينهي اللعبة");
    case "again":
      return host && state.phase === "end" ? { ok: true } : bad("المنظم بس يبدأ جولة جديدة");
    default:
      return bad("حركة غير معروفة");
  }
}

function pushLog(state, entry) {
  return { ...state, last: entry, log: [...state.log, entry].slice(-12), moveNo: state.moveNo + 1 };
}
/** ينقل الدور للي بعده، ويتخطى اللي عليه عقوبة تحدي خاطئ. */
function advance(state, from) {
  let s = state;
  let turn = from === undefined ? s.turn : from;
  for (let n = 0; n < s.seq.length; n++) {
    turn = (turn + 1) % s.seq.length;
    const id = s.seq[turn];
    if (!s.skip[id]) break;
    const skip = { ...s.skip };
    delete skip[id];
    s = pushLog({ ...s, skip, idle: s.idle + 1 }, { by: id, kind: "skip", words: [], score: 0, cells: [] });
  }
  return { ...s, turn };
}
/** نهاية اللعبة: تُخصم نقاط الحروف المتبقية من كل لاعب (إلا إذا أنهاها المنظم). */
function finish(state, deduct) {
  const scores = { ...state.scores };
  if (deduct) for (const id of state.seq) scores[id] -= state.racks[id].reduce((s, c) => s + val(c), 0);
  const top = Math.max(...state.seq.map((id) => scores[id]));
  return { ...state, scores, phase: "end", dispute: null, winners: state.seq.filter((id) => scores[id] === top) };
}
function idleCheck(state) {
  return state.idle >= state.seq.length * 2 ? finish(state, true) : state;
}

export function applyAction(state, pid, a) {
  switch (a.t) {
    case "sit": {
      const name = a.name.trim();
      if (state.order.includes(pid)) return { ...state, names: { ...state.names, [pid]: name } };
      return { ...state, order: [...state.order, pid], names: { ...state.names, [pid]: name } };
    }
    case "leave":
      return { ...state, order: state.order.filter((id) => id !== pid) };
    case "start": {
      const all = [];
      for (const [ch, [count]] of Object.entries(TILES)) for (let i = 0; i < count; i++) all.push(ch);
      const [bag, seed] = shuffle(all, (state.seed ^ (a.seed >>> 0)) >>> 0);
      // القرعة: كل لاعب يسحب حرفاً، والأقل ترتيباً أبجدياً يبدأ (الفراغ آخر شي)
      const draw = {};
      for (const id of state.order) draw[id] = bag.pop();
      const seq = [...state.order].sort((p, q) => alphaRank(draw[p]) - alphaRank(draw[q]));
      const racks = {};
      const scores = {};
      for (const id of seq) {
        racks[id] = [draw[id], ...bag.splice(bag.length - 6, 6)];
        scores[id] = 0;
      }
      return {
        ...state,
        phase: "play",
        seq,
        bag,
        racks,
        scores,
        board: Array(N * N).fill(null),
        turn: 0,
        idle: 0,
        seed,
        last: null,
        log: [],
        draw,
        undo: null,
        dispute: null,
        skip: {},
        moveNo: state.moveNo + 1,
        winners: [],
      };
    }
    case "play": {
      const res = evaluate(state.board, state.racks[pid], a.tiles, optOf(a));
      const board = [...state.board];
      for (const t of res.placed) board[t.y * N + t.x] = t.c;
      const gone = new Set(res.placed.map((t) => t.i));
      const rack = state.racks[pid].filter((_, i) => !gone.has(i));
      const bag = [...state.bag];
      while (rack.length < 7 && bag.length) rack.push(bag.pop());
      let next = {
        ...state,
        board,
        bag,
        racks: { ...state.racks, [pid]: rack },
        scores: { ...state.scores, [pid]: state.scores[pid] + res.score },
        idle: res.words.length ? 0 : state.idle + 1,
        // لقطة قبل الحركة عشان التحدي يقدر يحذف الكلمة
        undo: res.words.length ? { by: pid, words: res.words, snap: { ...state, undo: null, dispute: null } } : null,
      };
      next = pushLog(next, {
        by: pid,
        kind: res.words.length ? "play" : "reserve",
        words: res.words,
        score: res.score,
        cells: res.placed.map((t) => t.y * N + t.x),
      });
      if (!rack.length && !bag.length) return finish(next, true);
      return idleCheck(advance(next));
    }
    case "challenge":
      return { ...state, moveNo: state.moveNo + 1, dispute: { by: pid, player: state.undo.by, words: state.undo.words } };
    case "judge": {
      const d = state.dispute;
      if (a.ok) {
        // الكلمة صحيحة: يتخطى دور المتحدي
        let next = { ...state, dispute: null, undo: null, skip: { ...state.skip, [d.by]: true } };
        next = pushLog(next, { by: d.by, kind: "lost", words: d.words, score: 0, cells: [] });
        if (next.phase === "play" && next.seq[next.turn] === d.by) {
          next = idleCheck(advance(next, (next.turn - 1 + next.seq.length) % next.seq.length));
        }
        return next;
      }
      // الكلمة خاطئة: تُحذف ويضيع دور صاحبها
      const snap = state.undo.snap;
      const [bag, seed] = shuffle(snap.bag, state.seed);
      let next = { ...snap, bag, seed, idle: snap.idle + 1, undo: null, dispute: null, moveNo: state.moveNo };
      next = pushLog(next, { by: d.player, kind: "void", words: d.words, score: 0, cells: [] });
      return idleCheck(advance(next, next.seq.indexOf(d.player)));
    }
    case "swap": {
      const gone = new Set(a.idx);
      const rack = state.racks[pid].filter((_, i) => !gone.has(i));
      const back = state.racks[pid].filter((_, i) => gone.has(i));
      const bag = [...state.bag];
      while (rack.length < 7 && bag.length) rack.push(bag.pop());
      const [mixed, seed] = shuffle([...bag, ...back], state.seed);
      let next = { ...state, bag: mixed, seed, racks: { ...state.racks, [pid]: rack }, idle: state.idle + 1, undo: null };
      next = pushLog(next, { by: pid, kind: "swap", words: [], score: 0, cells: [], n: back.length });
      return idleCheck(advance(next));
    }
    case "pass": {
      const next = pushLog({ ...state, idle: state.idle + 1, undo: null }, { by: pid, kind: "pass", words: [], score: 0, cells: [] });
      return idleCheck(advance(next));
    }
    case "stop":
      return finish({ ...state, undo: null }, false);
    case "again":
      return {
        ...state,
        phase: "lobby",
        seq: [],
        board: null,
        racks: {},
        bag: [],
        last: null,
        log: [],
        draw: null,
        undo: null,
        dispute: null,
        skip: {},
        idle: 0,
        moveNo: state.moveNo + 1,
      };
    default:
      return state;
  }
}

/** النهاية تُدار داخل الحالة (phase) عشان نقدر نبدأ جولة جديدة بنفس الغرفة. */
export function isGameOver() {
  return { over: false };
}

export function viewFor(state, pid) {
  const ids = state.phase === "lobby" ? state.order : state.seq;
  return {
    phase: state.phase,
    host: state.order[0] || null,
    seated: state.order.includes(pid),
    judge: state.order[0] === pid || String(pid).startsWith("tv-"),
    players: ids.map((id) => ({
      id,
      name: state.names[id],
      score: state.scores[id] || 0,
      tiles: (state.racks[id] || []).length,
      drew: state.draw ? state.draw[id] : null,
      skip: Boolean(state.skip[id]),
    })),
    board: state.board,
    turn: state.phase === "play" ? state.seq[state.turn] : null,
    bag: state.bag.length,
    canChallenge: Boolean(state.undo) && !state.dispute && state.order.includes(pid) && state.undo.by !== pid,
    dispute: state.dispute,
    lastPlay: state.undo ? { by: state.undo.by, words: state.undo.words } : null,
    last: state.last,
    log: state.log,
    moveNo: state.moveNo,
    winners: state.winners,
    rack: state.racks[pid] || null,
  };
}
