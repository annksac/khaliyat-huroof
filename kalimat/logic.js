/**
 * كلمات — لعبة كلمات عربية على لوحة 15×15 (حتى 4 لاعبين + شاشة عرض).
 * القواعد كلها هنا: دوال نقية بدون عشوائية خارجية (البذرة داخل الحالة).
 */

export const meta = { game: "كلمات", minPlayers: 1, maxPlayers: 40 };

const N = 15;
const MAXP = 4;
// الحرف: [العدد، القيمة]
const TILES = {
  "ا": [12, 1], "ل": [7, 1], "م": [5, 1], "ن": [5, 1], "ي": [6, 1], "و": [5, 1], "ر": [5, 1],
  "ب": [4, 1], "ت": [4, 1], "د": [4, 1], "ه": [3, 2], "س": [3, 2], "ع": [3, 2], "ف": [3, 2],
  "ق": [3, 2], "ك": [3, 2], "ح": [3, 2], "ة": [3, 2], "ج": [2, 3], "ش": [2, 3], "ص": [2, 3],
  "خ": [2, 3], "ى": [2, 3], "ط": [2, 4], "ز": [2, 4], "ء": [2, 4], "ث": [1, 5], "ذ": [1, 5],
  "ض": [1, 6], "غ": [1, 6], "ظ": [1, 8], "?": [2, 0],
};
const PREM = {};
function putPrem(kind, list) {
  for (const [a, b] of list) PREM[a + "," + b] = kind;
}
putPrem("TW", [[7, 7], [7, 2], [2, 7]]);
putPrem("DW", [[0, 0], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6]]);
putPrem("TL", [[1, 5], [5, 1], [0, 3], [3, 0], [6, 3], [3, 6]]);
putPrem("DL", [[0, 6], [6, 0], [1, 1], [2, 4], [4, 2], [4, 7], [7, 4]]);

function prem(x, y) {
  return PREM[Math.abs(x - 7) + "," + Math.abs(y - 7)] || null;
}
function val(cell) {
  if (!cell || cell[0] === "*") return 0;
  return TILES[cell][1];
}
function letterOf(cell) {
  return cell[0] === "*" ? cell.slice(1) : cell;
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
    order: [],
    names: {},
    scores: {},
    racks: {},
    bag: [],
    board: null,
    turn: 0,
    pending: null,
    idle: 0,
    seed: hash(String(players[0] || "x")),
    last: null,
    log: [],
    opts: { vote: true },
    moveNo: 0,
    winners: [],
  };
}

/** يفحص الحركة ويحسب الكلمات والنقاط. */
function evalPlay(state, pid, tiles) {
  const rack = state.racks[pid] || [];
  const board = state.board;
  if (!Array.isArray(tiles) || tiles.length < 1 || tiles.length > 7) return bad("حط حرف واحد على الأقل");
  const placed = new Map();
  const used = new Set();
  for (const t of tiles) {
    if (!t || !isInt(t.x) || !isInt(t.y) || !isInt(t.i)) return bad("حركة غير صالحة");
    if (t.x < 0 || t.x >= N || t.y < 0 || t.y >= N) return bad("خارج اللوحة");
    if (t.i < 0 || t.i >= rack.length || used.has(t.i)) return bad("حرف غير موجود عندك");
    const k = t.y * N + t.x;
    if (board[k] || placed.has(k)) return bad("الخانة مشغولة");
    let cell = rack[t.i];
    if (cell === "?") {
      if (typeof t.as !== "string" || t.as === "?" || !TILES[t.as]) return bad("اختر حرف للبلاطة الفاضية");
      cell = "*" + t.as;
    }
    used.add(t.i);
    placed.set(k, { x: t.x, y: t.y, i: t.i, c: cell });
  }
  const list = [...placed.values()];
  const at = (x, y) => {
    if (x < 0 || x >= N || y < 0 || y >= N) return null;
    const k = y * N + x;
    return board[k] || (placed.has(k) ? placed.get(k).c : null);
  };
  const sameY = list.every((t) => t.y === list[0].y);
  const sameX = list.every((t) => t.x === list[0].x);
  if (!sameY && !sameX) return bad("الحروف لازم تكون بصف واحد أو عمود واحد");
  let horiz = sameY;
  if (list.length === 1) {
    const t = list[0];
    horiz = Boolean(at(t.x - 1, t.y) || at(t.x + 1, t.y));
  }
  const empty = board.every((c) => !c);
  if (empty) {
    if (list.length < 2) return bad("أول كلمة لازم حرفين أو أكثر");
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
  const wordAt = (x0, y0, dx, dy) => {
    let x = x0;
    let y = y0;
    while (at(x - dx, y - dy)) {
      x -= dx;
      y -= dy;
    }
    let text = "";
    let sum = 0;
    let mult = 1;
    let fresh = 0;
    let len = 0;
    while (at(x, y)) {
      const c = at(x, y);
      const k = y * N + x;
      let v = val(c);
      if (placed.has(k)) {
        fresh++;
        const p = prem(x, y);
        if (p === "DL") v *= 2;
        else if (p === "TL") v *= 3;
        else if (p === "DW") mult *= 2;
        else if (p === "TW") mult *= 3;
      }
      sum += v;
      text += letterOf(c);
      len++;
      x += dx;
      y += dy;
    }
    return { text, score: sum * mult, fresh, len };
  };
  const [dx, dy] = horiz ? [1, 0] : [0, 1];
  const main = wordAt(list[0].x, list[0].y, dx, dy);
  if (main.fresh !== list.length) return bad("الحروف لازم تكون متصلة بدون فراغات");
  const words = [];
  let score = 0;
  if (main.len >= 2) {
    words.push(main.text);
    score += main.score;
  }
  for (const t of list) {
    const cross = wordAt(t.x, t.y, dy, dx);
    if (cross.len >= 2) {
      words.push(cross.text);
      score += cross.score;
    }
  }
  if (!words.length) return bad("لازم تكوّن كلمة من حرفين أو أكثر");
  if (list.length === 7) score += 50;
  return { ok: true, words, score, placed: list };
}

export function validateAction(state, pid, a) {
  if (!a || typeof a !== "object" || typeof a.t !== "string") return bad("حركة غير صالحة");
  const seated = state.order.includes(pid);
  const host = state.order[0] === pid;
  const myTurn = state.phase === "play" && state.order[state.turn] === pid && !state.pending;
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
    case "opt":
      if (!host || state.phase !== "lobby") return bad("المنظم بس يغيّر الإعدادات");
      return typeof a.vote === "boolean" ? { ok: true } : bad("إعداد غير صالح");
    case "start":
      if (!host || state.phase !== "lobby") return bad("المنظم بس يبدأ اللعبة");
      if (state.order.length < 2) return bad("تحتاج لاعبين على الأقل");
      return isInt(a.seed) ? { ok: true } : bad("حركة غير صالحة");
    case "play": {
      if (!myTurn) return bad("مو دورك");
      const res = evalPlay(state, pid, a.tiles);
      return res.ok ? { ok: true } : res;
    }
    case "swap": {
      if (!myTurn) return bad("مو دورك");
      if (state.bag.length < 7) return bad("الكيس ما فيه حروف كفاية للتبديل");
      const rack = state.racks[pid];
      if (!Array.isArray(a.idx) || a.idx.length < 1 || a.idx.length > rack.length) return bad("اختر حروف للتبديل");
      if (new Set(a.idx).size !== a.idx.length) return bad("حركة غير صالحة");
      if (!a.idx.every((i) => isInt(i) && i >= 0 && i < rack.length)) return bad("حركة غير صالحة");
      return { ok: true };
    }
    case "pass":
      return myTurn ? { ok: true } : bad("مو دورك");
    case "vote":
      if (state.phase !== "play" || !state.pending) return bad("ما فيه تصويت الحين");
      if (!seated || state.pending.by === pid) return bad("ما تقدر تصوّت");
      if (state.pending.votes[pid] !== undefined) return bad("صوّتت قبل");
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
function advance(state) {
  return { ...state, turn: (state.turn + 1) % state.order.length, pending: null };
}
function finish(state, outPid) {
  const scores = { ...state.scores };
  let bonus = 0;
  for (const id of state.order) {
    const left = state.racks[id].reduce((s, c) => s + val(c), 0);
    scores[id] -= left;
    bonus += left;
  }
  if (outPid) scores[outPid] += bonus;
  const top = Math.max(...state.order.map((id) => scores[id]));
  return {
    ...state,
    scores,
    phase: "end",
    pending: null,
    winners: state.order.filter((id) => scores[id] === top),
  };
}
function idleCheck(state) {
  return state.idle >= state.order.length * 2 ? finish(state, null) : state;
}
function commit(state, pid, res) {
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
    idle: 0,
  };
  next = pushLog(next, {
    by: pid,
    kind: "play",
    words: res.words,
    score: res.score,
    cells: res.placed.map((t) => t.y * N + t.x),
  });
  if (!rack.length && !bag.length) return finish(next, pid);
  return advance(next);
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
    case "opt":
      return { ...state, opts: { ...state.opts, vote: a.vote } };
    case "start": {
      const all = [];
      for (const [ch, [count]] of Object.entries(TILES)) for (let i = 0; i < count; i++) all.push(ch);
      let seed = (state.seed ^ (a.seed >>> 0)) >>> 0;
      const [bag, s2] = shuffle(all, seed);
      const [s3, pick] = rnd(s2);
      seed = s3;
      const racks = {};
      const scores = {};
      for (const id of state.order) {
        racks[id] = bag.splice(bag.length - 7, 7);
        scores[id] = 0;
      }
      return {
        ...state,
        phase: "play",
        bag,
        racks,
        scores,
        board: Array(N * N).fill(null),
        turn: pick % state.order.length,
        pending: null,
        idle: 0,
        seed,
        last: null,
        log: [],
        moveNo: state.moveNo + 1,
        winners: [],
      };
    }
    case "play": {
      const res = evalPlay(state, pid, a.tiles);
      if (state.opts.vote) {
        return {
          ...state,
          moveNo: state.moveNo + 1,
          pending: { by: pid, tiles: res.placed, words: res.words, score: res.score, votes: {} },
        };
      }
      return commit(state, pid, res);
    }
    case "vote": {
      const p = state.pending;
      const votes = { ...p.votes, [pid]: a.ok };
      const others = state.order.length - 1;
      const yes = Object.values(votes).filter(Boolean).length;
      const no = Object.values(votes).length - yes;
      if (no * 2 > others) {
        let next = { ...state, idle: state.idle + 1 };
        next = pushLog(next, { by: p.by, kind: "rejected", words: p.words, score: 0, cells: [] });
        return idleCheck(advance(next));
      }
      if (yes * 2 >= others) {
        return commit({ ...state, pending: null }, p.by, { placed: p.tiles, words: p.words, score: p.score });
      }
      return { ...state, pending: { ...p, votes } };
    }
    case "swap": {
      const gone = new Set(a.idx);
      const rack = state.racks[pid].filter((_, i) => !gone.has(i));
      const back = state.racks[pid].filter((_, i) => gone.has(i));
      const bag = [...state.bag];
      while (rack.length < 7 && bag.length) rack.push(bag.pop());
      const [mixed, seed] = shuffle([...bag, ...back], state.seed);
      let next = { ...state, bag: mixed, seed, racks: { ...state.racks, [pid]: rack }, idle: state.idle + 1 };
      next = pushLog(next, { by: pid, kind: "swap", words: [], score: 0, cells: [], n: back.length });
      return idleCheck(advance(next));
    }
    case "pass": {
      const next = pushLog({ ...state, idle: state.idle + 1 }, { by: pid, kind: "pass", words: [], score: 0, cells: [] });
      return idleCheck(advance(next));
    }
    case "stop":
      return finish(state, null);
    case "again":
      return {
        ...state,
        phase: "lobby",
        board: null,
        racks: {},
        bag: [],
        pending: null,
        last: null,
        log: [],
        idle: 0,
        moveNo: state.moveNo + 1,
      };
    default:
      return state;
  }
}

export function isGameOver() {
  return { over: false };
}

export function viewFor(state, pid) {
  const p = state.pending;
  return {
    phase: state.phase,
    host: state.order[0] || null,
    seated: state.order.includes(pid),
    players: state.order.map((id) => ({
      id,
      name: state.names[id],
      score: state.scores[id] || 0,
      tiles: (state.racks[id] || []).length,
    })),
    board: state.board,
    turn: state.phase === "play" ? state.order[state.turn] : null,
    bag: state.bag.length,
    pending: p
      ? {
          by: p.by,
          tiles: p.tiles.map((t) => ({ x: t.x, y: t.y, c: t.c, i: t.i })),
          words: p.words,
          score: p.score,
          yes: Object.values(p.votes).filter(Boolean).length,
          no: Object.values(p.votes).filter((v) => !v).length,
          voted: p.votes[pid] !== undefined,
        }
      : null,
    last: state.last,
    log: state.log,
    opts: state.opts,
    moveNo: state.moveNo,
    winners: state.winners,
    rack: state.racks[pid] || null,
  };
}
