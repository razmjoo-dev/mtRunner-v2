// Double Top Reversal Setups [tradewsamet] — تبدیل‌شدهٔ اسکریپت Pine (tradewsamet، «فقط برای آموزش»).
//
// منطق: دابل تاپ (و دابل باتم، آینهٔ آن) را وقتی شکل می‌گیرد پیدا می‌کند و هر الگو را از «کاندید» تا
// «تأیید» یا «شکست» دنبال می‌کند. ورود روی کلوزی است که خط گردن (neckline) را می‌شکند.
//   · سقف اول: سوینگ بالا با pivotLen کندل پایین‌تر در هر طرف، پس از pivotLen کندل تأیید می‌شود.
//     خط گردن: پایین‌ترین سوینگ پایین پس از سقف اول. عمق الگو (سقف تا گردن) باید حداقل minDepth ATR باشد.
//   · سقف دوم: حداقل minSep کندل بعد از سقف اول، قیمت تا tolAtr ATR به سقف اول برمی‌گردد → کاندید.
//   · شکست: کلوز زیر گردن (در دابل باتم: بالای گردن). ورود همان کلوز است.
//     حد ضرر (ابطال): بالاترین دو سقف + invBuf ATR. ریسک باید بین 0.3 و 6 ATR باشد، وگرنه معامله نمی‌شود.
//   · خروج‌ها: Runner (پیش‌فرض: پس از trailR از بهترین قیمت، کلوز زیر سطح trail)، Fixed R (هدف ثابت)،
//     Measured Move (هدف ارتفاع الگو، دست‌کم ۱R). همه با خروج زمانی (maxHold کندل) تمام می‌شوند.
//   · ترتیب در هر کندل: ابتدا معاملهٔ زنده (ابطال، سپس هدف یا trail، سپس زمان)، بعد پیووت‌ها، کاندیدها،
//     شکست گردن. معامله‌ای که همان کندل بسته شود، یک معاملهٔ تازه در همان کندل را مانع نمی‌شود.
//   · یک الگو در هر لحظه: شکست گردن وقتی معامله‌ای زنده است، «رد شده» (SKIPPED) حساب می‌شود.
//
// بافرهایی که بک‌تست می‌خواند (همه ۰/۱ یا عدد یا null):
//   entryLong / entryShort  ۱ روی کندل ورود (خرید یا فروش)
//   entryPx                 قیمت ورود؛ stopPx ابطال؛ tgtPx هدف (null در Runner)
//   exitFlag                ۱ روی کندل بستن معامله؛ exitPx قیمت خروج؛ exitRes نوع خروج (۱ هدف، ۲ ابطال، ۳ trail، ۴ زمان)
//
// تفاوت‌های جزئی با Pine: جدول «ستون‌های» دیگر و برچسب‌های ریز کنار هم حذف شده‌اند؛ داشبورد، الگوها،
// معامله‌ها، خط‌های trail و هشدارها هستند. رنگ‌ها ثابت‌اند (تم تیره). «ATR» همان ta.atr اپ است.

const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

const LONG = '#3fc1ff';
const SHORT = '#ffb020';
const WIN = '#26d68a';
const LOSS = '#ff5c6c';
const INK = '#0b0d12';
const TEXT = '#eef2f8';
const MUTED = '#7f8a9d';
const DIM = '#3b4252';
const FRAME = '#252c3b';
const PANEL = '#0c0f15';

const rgba = (hex, alpha) => {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${alpha})`;
};
const fmtR = (r) => `${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(1)}R`;
const fmtPx = (v) => (v == null ? '—' : v.toFixed(2));
const RES = { 1: 'TARGET', 2: 'INVALIDATED', 3: 'TRAILED', 4: 'TIME EXIT' };

/** A pattern: the two tops, the neckline and the state of the search. dir: -1 double top (short), 1 double bottom (long). */
function newPat(dir, st = 0, i1 = -1, p1 = null) {
  return { dir, st, i1, p1, nb: -1, nk: null, it: -1, p2: null, p2b: -1, tolA: null, endBar: -1, why: 0 };
}

/**
 * The engine, bar by bar over the whole history. It returns the setups (closed ones and the live one), the
 * patterns that ended, the candidates still open, and the buffers the backtest reads.
 */
function runEngine(bars, inp, atr) {
  const n = bars.length;
  const { high, low, open, close, time } = bars;
  const L = Math.max(2, Math.floor(inp.pivLen));
  const minSep = Math.max(2, Math.floor(inp.minSep));
  const maxSep = Math.max(10, Math.floor(inp.maxSep));
  const maxConf = Math.max(5, Math.floor(inp.maxConf));
  const maxHold = Math.max(10, Math.floor(inp.maxHold));
  const { tolAtr, minDepth, invBuf, trailR, fixedR, exitModel, side } = inp;
  const MIN_RISK = 0.3;
  const MAX_RISK = 6;
  const MM_MIN = 1;
  const sideOn = (d) => side === 'Both' || (side === 'Double Tops' && d === -1) || (side === 'Double Bottoms' && d === 1);

  const buf = () => new Array(n).fill(null);
  const flag = () => new Array(n).fill(0);
  const B = {
    entryLong: flag(), entryShort: flag(), entryPx: buf(), stopPx: buf(), tgtPx: buf(),
    exitFlag: flag(), exitPx: buf(), exitRes: buf(), exitR: buf(),
    topCand: flag(), bottomCand: flag(), failFlag: flag(),
  };
  const setups = [];
  const ends = [];
  const recR = [];
  const recT = [];
  const cfT = [];
  const flT = [];
  let totalR = 0;
  let lPHb = -1;
  let lPH = null;
  let lPLb = -1;
  let lPL = null;
  const sd = [newPat(-1), newPat(1)];
  let live = null;

  for (let i = 0; i < n; i++) {
    const a = atr[i];
    if (a == null || !(a > 0)) continue;

    // pivots confirmed on this bar: the pivot is L bars back
    let phOk = false;
    let plOk = false;
    if (i >= 2 * L) {
      const p = i - L;
      let hMax = -Infinity;
      let lMin = Infinity;
      for (let k = i - 2 * L; k <= i; k++) {
        if (high[k] > hMax) hMax = high[k];
        if (low[k] < lMin) lMin = low[k];
      }
      let hLeft = -Infinity;
      let lLeft = Infinity;
      for (let k = p - L; k <= p - 1; k++) {
        if (high[k] > hLeft) hLeft = high[k];
        if (low[k] < lLeft) lLeft = low[k];
      }
      phOk = high[p] === hMax && high[p] > hLeft;
      plOk = low[p] === lMin && low[p] < lLeft;
    }

    // ── 1 · the live setup: invalidation first, then target or trail on the close, then time ──
    if (live) {
      let done = false;
      let r = 0;
      let res = 0;
      let px = null;
      const d = live.dir;
      if (d === 1 ? low[i] <= live.inval : high[i] >= live.inval) {
        px = d === 1 ? Math.min(open[i], live.inval) : Math.max(open[i], live.inval);
        r = ((px - live.entry) * d) / live.risk;
        done = true;
        res = 2;
      } else {
        live.bestR = Math.max(live.bestR, (((d === 1 ? high[i] : low[i]) - live.entry) * d) / live.risk);
        if (d === 1 ? high[i] > live.mark : low[i] < live.mark) {
          live.mark = d === 1 ? high[i] : low[i];
          live.markBar = i;
        }
        if (exitModel !== 'Runner') {
          if (live.bestR >= live.tR) {
            px = live.tgt;
            r = live.tR;
            done = true;
            res = 1;
          }
        } else if (live.bestR >= trailR) {
          const lvR = live.bestR - trailR;
          live.stop = live.entry + d * lvR * live.risk;
          const cR = ((close[i] - live.entry) * d) / live.risk;
          if (cR <= lvR) {
            px = close[i];
            r = cR;
            done = true;
            res = 3;
          }
        }
        if (!done && i - live.e0 >= maxHold) {
          px = close[i];
          r = ((close[i] - live.entry) * d) / live.risk;
          done = true;
          res = 4;
        }
      }
      live.pathK.push(i);
      live.pathS.push(live.stop);
      if (done) {
        live.exitBar = i;
        live.exitPx = px;
        live.r = r;
        live.res = res;
        setups.push(live);
        recR.push(r);
        recT.push(live.entTime);
        totalR += r;
        B.exitFlag[i] = 1;
        B.exitPx[i] = px;
        B.exitRes[i] = res;
        B.exitR[i] = r;
        live = null;
      }
    }

    // ── 2 · swings: a new swing high starts a double top, a new swing low a double bottom ──
    if (phOk) {
      lPHb = i - L;
      lPH = high[i - L];
      if (sd[0].st <= 1) sd[0] = newPat(-1, 1, lPHb, lPH);
    }
    if (plOk) {
      lPLb = i - L;
      lPL = low[i - L];
      if (sd[1].st <= 1) sd[1] = newPat(1, 1, lPLb, lPL);
    }
    const sT = sd[0];
    if (sT.st === 1 && lPLb > sT.i1 && (sT.nk === null || lPL < sT.nk)) {
      sT.nk = lPL;
      sT.nb = lPLb;
    }
    const sB = sd[1];
    if (sB.st === 1 && lPHb > sB.i1 && (sB.nk === null || lPH > sB.nk)) {
      sB.nk = lPH;
      sB.nb = lPHb;
    }

    // ── 3 · second top, failure, expiry and the neckline break ──
    for (let j = 0; j < 2; j++) {
      const s = sd[j];
      const dr = s.dir;
      if (s.st === 0) continue;
      if (s.st === 1 && i - s.i1 > maxSep) {
        sd[j] = newPat(dr);
        continue;
      }
      if (s.st === 1 && s.nk !== null && (s.p1 - s.nk) * -dr >= minDepth * a) {
        const ext = dr === -1 ? high[i] : low[i];
        if (i - s.i1 >= minSep && (ext - (s.p1 + dr * tolAtr * a)) * -dr >= 0 && i > s.nb) {
          s.st = 2;
          s.it = i;
          s.p2 = ext;
          s.p2b = i;
          s.tolA = tolAtr * a;
          if (dr === -1) B.topCand[i] = sideOn(dr) ? 1 : 0;
          else B.bottomCand[i] = sideOn(dr) ? 1 : 0;
        }
      }
      if (s.st === 2) {
        const ext = dr === -1 ? high[i] : low[i];
        if (dr === -1 ? ext > s.p2 : ext < s.p2) {
          s.p2 = ext;
          s.p2b = i;
        }
        const lim = s.p1 + -dr * s.tolA;
        if ((close[i] - lim) * -dr > 0) {
          s.why = 2;
          s.endBar = i;
          ends.push(s);
          flT.push(time[i]);
          B.failFlag[i] = sideOn(dr) ? 1 : 0;
          sd[j] = newPat(dr);
          continue;
        }
        if (i - s.it > maxConf) {
          s.why = 3;
          s.endBar = i;
          ends.push(s);
          sd[j] = newPat(dr);
          continue;
        }
        if ((close[i] - s.nk) * -dr < 0 && i > s.it) {
          let took = false;
          if (!live && sideOn(dr)) {
            const e = close[i];
            const top = dr === -1 ? Math.max(s.p1, s.p2) : Math.min(s.p1, s.p2);
            const iv = top + -dr * invBuf * a;
            const risk = (e - iv) * dr;
            if (risk >= MIN_RISK * a && risk <= MAX_RISK * a) {
              const tR = exitModel === 'Fixed R' ? fixedR : exitModel === 'Measured Move' ? Math.max(((s.nk + dr * Math.abs(top - s.nk) - e) * dr) / risk, MM_MIN) : 0;
              live = {
                dir: dr, entry: e, inval: iv, stop: iv, risk, tR,
                tgt: exitModel === 'Runner' ? null : e + dr * tR * risk,
                e0: i, entTime: time[i], pat: s,
                bestR: 0, mark: e, markBar: i,
                pathK: [], pathS: [], exitBar: -1, exitPx: null, r: null, res: 0,
              };
              took = true;
              if (dr === 1) B.entryLong[i] = 1;
              else B.entryShort[i] = 1;
              B.entryPx[i] = e;
              B.stopPx[i] = iv;
              B.tgtPx[i] = live.tgt;
            }
          }
          s.why = took ? 4 : 5;
          s.endBar = i;
          ends.push(s);
          if (sideOn(dr)) cfT.push(time[i]);
          sd[j] = newPat(dr);
        }
      }
    }
  }

  return { B, setups, ends, recR, recT, cfT, flT, totalR, sd, live, lPHb, lPLb };
}

/**
 * بک‌تست داخلی: پول معامله‌های بسته‌شدهٔ موتور (به ترتیب). هر معامله «ریسک٪ از بالانس» را می‌برد:
 * حجم = پول ریسک ÷ (فاصلهٔ ریسک × اندازهٔ قرارداد)، پایین‌گرد به ۰٫۰۱ لات. اسپرد و کمیسیون کم می‌شوند.
 * معامله‌ای که حجمش به ۰٫۰۱ نمی‌رسد رد می‌شود. معامله‌ی زندهٔ پایان بازه جدا و شناور نشان داده می‌شود.
 */
function simulateMoney(setups, live, lastClose, cfg) {
  let balance = cfg.capital;
  let peak = balance;
  let maxDD = 0;
  let skipped = 0;
  let wins = 0;
  let sumWin = 0;
  let sumLoss = 0;
  let sumR = 0;
  let closed = 0;
  for (const t of setups) {
    const lots = Math.floor(((balance * cfg.riskPct) / 100) / (t.risk * cfg.contract) / 0.01 + 1e-9) * 0.01;
    if (lots < 0.01 || balance <= 0) {
      skipped += 1;
      continue;
    }
    const gross = (t.exitPx - t.entry) * t.dir * cfg.contract * lots;
    const cost = cfg.spread * cfg.contract * lots + cfg.commission * lots;
    const net = gross - cost;
    balance += net;
    closed += 1;
    sumR += t.r;
    if (net >= 0) {
      wins += 1;
      sumWin += net;
    } else {
      sumLoss += -net;
    }
    if (balance > peak) peak = balance;
    if (peak > 0) maxDD = Math.max(maxDD, ((peak - balance) / peak) * 100);
  }
  let floating = null;
  if (live) {
    const lots = Math.floor(((balance * cfg.riskPct) / 100) / (live.risk * cfg.contract) / 0.01 + 1e-9) * 0.01;
    if (lots >= 0.01) floating = (lastClose - live.entry) * live.dir * cfg.contract * lots;
    else skipped += 1;
  }
  return {
    balance,
    closed,
    wins,
    skipped,
    net: balance - cfg.capital,
    returnPct: ((balance - cfg.capital) / cfg.capital) * 100,
    avgR: closed > 0 ? sumR / closed : 0,
    profitFactor: sumLoss > 0 ? sumWin / sumLoss : sumWin > 0 ? Infinity : 0,
    maxDD,
    floating,
  };
}

defineIndicator({
  id: 'doubleTopRev',
  name: 'Double Top Reversal Setups',
  shortName: 'DT REV',
  placement: 'overlay',
  timeframes: [],
  inputs: {
    InpSide: { default: 'Both', options: [{ value: 'Both', label: 'هر دو' }, { value: 'Double Tops', label: 'فقط دابل تاپ (شورت)' }, { value: 'Double Bottoms', label: 'فقط دابل باتم (لانگ)' }], label: 'الگوها' },
    InpPivLen: { default: 5, kind: 'int', min: 2, max: 20, label: 'طول سوینگ (کندل هر طرف)' },
    InpTolAtr: { default: 0.5, kind: 'number', min: 0.05, max: 2, step: 0.05, label: 'تلورانس سقف دوم (ATR)' },
    InpMinDepth: { default: 1.5, kind: 'number', min: 0, max: 10, step: 0.25, label: 'حداقل عمق الگو (ATR)' },
    InpMinSep: { default: 8, kind: 'int', min: 2, max: 100, label: 'حداقل فاصلهٔ دو سقف (کندل)' },
    InpMaxSep: { default: 150, kind: 'int', min: 10, max: 1000, label: 'حداکثر فاصلهٔ دو سقف (کندل)' },
    InpMaxConf: { default: 60, kind: 'int', min: 5, max: 500, label: 'پنجرهٔ شکست گردن (کندل)' },
    InpInvBuf: { default: 0.25, kind: 'number', min: 0, max: 2, step: 0.05, label: 'بافر ابطال (ATR)' },
    InpExitModel: { default: 'Runner', options: [{ value: 'Runner', label: 'Runner (دنبال‌کردن)' }, { value: 'Fixed R', label: 'هدف ثابت (R)' }, { value: 'Measured Move', label: 'حرکت اندازه‌گیری‌شده' }], label: 'مدل خروج' },
    InpTrailR: { default: 4, kind: 'number', min: 1, max: 10, step: 0.5, label: 'Runner: trail (R)' },
    InpFixedR: { default: 3, kind: 'number', min: 0.5, max: 10, step: 0.25, label: 'هدف ثابت (R)' },
    InpMaxHold: { default: 50, kind: 'int', min: 10, max: 2000, label: 'خروج زمانی (کندل)' },
    InpShowPosBox: { default: true, label: 'جعبهٔ پوزیشن' },
    InpShowRunner: { default: true, label: 'خط trail (Runner)' },
    InpShowFailed: { default: true, label: 'الگوهای ناموفق (کم‌رنگ)' },
    InpShowSteps: { default: true, label: 'برچسب مرحله‌ها (آخرین الگو)' },
    InpShowTags: { default: true, label: 'برچسب‌های زنده' },
    InpShowPanel: { default: true, label: 'داشبورد' },
    InpBtOn: { default: true, label: 'بک‌تست داخلی (جدول پایین راست)' },
    InpBtCapital: { default: 1000, kind: 'number', min: 1, label: 'بک‌تست: سرمایهٔ اولیه (دلار)' },
    InpBtRisk: { default: 1, kind: 'number', min: 0.01, max: 100, step: 0.1, label: 'بک‌تست: ریسک هر معامله (٪ بالانس)' },
    InpBtContract: { default: 100, kind: 'number', min: 1, label: 'بک‌تست: اندازهٔ قرارداد (طلا ۱۰۰)' },
    InpBtSpread: { default: 0, kind: 'number', min: 0, label: 'بک‌تست: اسپرد (پوینت)' },
    InpBtCommission: { default: 0, kind: 'number', min: 0, label: 'بک‌تست: کمیسیون به ازای هر لات (دلار)' },
    InpPanelPos: { default: 'top-right', options: [{ value: 'top-right', label: 'بالا راست' }, { value: 'bottom-right', label: 'پایین راست' }, { value: 'top-left', label: 'بالا چپ' }, { value: 'bottom-left', label: 'پایین چپ' }], label: 'موقعیت داشبورد' },
  },
  plots: [
    { key: 'bg', title: 'پس‌زمینه', kind: 'background', color: '#000000' },
    { key: 'longMark', title: 'ورود لانگ', kind: 'markers', shape: 'triangleUp', position: 'belowBar', color: LONG, size: 9 },
    { key: 'shortMark', title: 'ورود شورت', kind: 'markers', shape: 'triangleDown', position: 'aboveBar', color: SHORT, size: 9 },
  ],
  alertConditions: [
    { key: 'topCand', title: 'کاندید دابل تاپ', message: 'دابل تاپ: سقف دوم نزدیک سقف اول' },
    { key: 'bottomCand', title: 'کاندید دابل باتم', message: 'دابل باتم: کف دوم نزدیک کف اول' },
    { key: 'entryLong', title: 'ورود لانگ', message: 'ورود لانگ: شکست گردن به بالا' },
    { key: 'entryShort', title: 'ورود شورت', message: 'ورود شورت: شکست گردن به پایین' },
    { key: 'failFlag', title: 'الگو شکست خورد', message: 'الگو شکست خورد' },
    { key: 'exitFlag', title: 'معامله بسته شد', message: 'معامله زنده بسته شد' },
  ],

  calculate({ bars, inputs, ta, chart }) {
    const n = bars.length;
    const { high, low, close } = bars;
    const atr = ta.atr(bars, 14);
    const eng = runEngine(bars, {
      pivLen: inputs.InpPivLen, tolAtr: inputs.InpTolAtr, minDepth: inputs.InpMinDepth, minSep: inputs.InpMinSep,
      maxSep: inputs.InpMaxSep, maxConf: inputs.InpMaxConf, invBuf: inputs.InpInvBuf, trailR: inputs.InpTrailR,
      fixedR: inputs.InpFixedR, maxHold: inputs.InpMaxHold, exitModel: inputs.InpExitModel, side: inputs.InpSide,
    }, Array.from({ length: n }, (_, i) => num(atr[i])));

    const drawings = [];
    if (n < 2) {
      return { bg: new Array(n).fill(null), longMark: new Array(n).fill(null), shortMark: new Array(n).fill(null), ...eng.B, drawings };
    }
    const last = n - 1;
    const period = bars.time[last] - bars.time[last - 1];
    const T = (b) => bars.time[Math.max(0, Math.min(last, b))];
    const TF = (k) => bars.time[last] + k * period;
    const cOf = (dir) => (dir === 1 ? LONG : SHORT);
    const EXT = 8;
    const RAIL = 3;
    const name = (dir) => (dir === -1 ? 'DOUBLE TOP' : 'DOUBLE BOTTOM');

    /** The box, the M (or W) path, the neckline and the tops of a pattern, from the first top to x2. */
    const patternShapes = (p, x2, opt) => {
      const c = cOf(p.dir);
      const top = p.dir === -1 ? Math.max(p.p1, p.p2) : Math.min(p.p1, p.p2);
      const hi = Math.max(top, p.nk);
      const lo = Math.min(top, p.nk);
      const fade = opt.fade === true;
      drawings.push({
        kind: 'box', from: { time: T(p.i1), value: hi }, to: { time: x2, value: lo },
        color: fade ? rgba(c, 0.3) : opt.dashed ? rgba(c, 0.55) : rgba(c, 0.6), width: 1,
        lineStyle: opt.dashed ? 'dashed' : 'solid', fill: fade ? rgba(c, 0.04) : rgba(c, 0.12), behind: true,
      });
      const pts = [{ time: T(p.i1), value: p.p1 }, { time: T(p.nb), value: p.nk }, { time: T(p.p2b), value: p.p2 }];
      if (opt.endPoint) pts.push(opt.endPoint);
      drawings.push({ kind: 'polyline', points: pts, color: fade ? rgba(c, 0.4) : c, width: fade ? 1 : 2 });
      if (fade) return;
      drawings.push({ kind: 'line', from: { time: T(p.i1), value: p.p1 }, to: { time: x2, value: p.p1 }, color: rgba(c, 0.25), width: 1, lineStyle: 'dotted' });
      drawings.push({ kind: 'line', from: { time: T(p.i1), value: p.nk }, to: { time: x2, value: p.nk }, color: c, width: 2 });
      drawings.push({
        kind: 'label', at: { time: T(Math.round((p.i1 + (opt.endBar ?? p.p2b)) / 2)), value: p.dir === -1 ? hi : lo },
        text: name(p.dir), position: p.dir === -1 ? 'above' : 'below', style: 'bubble', color: c, textColor: INK, size: 9, align: 'center', bold: true, italic: false,
      });
    };

    /** A setup: the position box (red risk, green reward), the path of the trade, and its result chip. */
    const setupShapes = (t, live) => {
      const c = cOf(t.dir);
      const xR = live ? T(last) : T(t.exitBar);
      const bestPx = t.mark;
      const hit = t.tgt != null && (t.dir === 1 ? bestPx >= t.tgt : bestPx <= t.tgt);
      const lock = live && (t.dir === 1 ? t.stop > t.entry : t.stop < t.entry);
      if (inputs.InpShowPosBox) {
        drawings.push({
          kind: 'box', from: { time: T(t.e0), value: Math.max(t.entry, lock ? t.stop : t.inval) }, to: { time: xR, value: Math.min(t.entry, lock ? t.stop : t.inval) },
          color: rgba(lock ? WIN : LOSS, 0.5), width: 1, lineStyle: 'solid', fill: rgba(lock ? WIN : LOSS, 0.3), behind: true,
        });
        if (t.tgt != null && !hit) {
          drawings.push({ kind: 'box', from: { time: T(t.e0), value: Math.max(t.entry, t.tgt) }, to: { time: xR, value: Math.min(t.entry, t.tgt) }, color: rgba(WIN, 0.3), width: 1, lineStyle: 'solid', fill: rgba(WIN, 0.1), behind: true });
        }
        const reach = t.tgt != null && hit ? t.tgt : bestPx;
        if ((t.dir === 1 ? reach > t.entry : reach < t.entry)) {
          drawings.push({ kind: 'box', from: { time: T(t.e0), value: Math.max(t.entry, reach) }, to: { time: xR, value: Math.min(t.entry, reach) }, color: rgba(WIN, 0.4), width: 1, lineStyle: t.tgt == null ? 'dotted' : 'solid', fill: rgba(WIN, 0.25), behind: true });
        }
      }
      if (live) {
        const endPx = t.pathK.length ? close[last] : t.entry;
        drawings.push({ kind: 'line', from: { time: T(t.e0), value: t.entry }, to: { time: T(last), value: endPx }, color: rgba(TEXT, 0.5), width: 1, lineStyle: 'dashed' });
        if (inputs.InpShowRunner && t.tgt == null && t.pathK.length) {
          const pts = [];
          for (let j = 0; j < t.pathK.length; j++) {
            const k = t.pathK[j];
            const sv = t.pathS[j];
            pts.push({ time: T(k - 1), value: sv }, { time: T(k), value: sv });
          }
          drawings.push({ kind: 'polyline', points: pts, color: rgba(lock ? WIN : LOSS, 0.8), width: 1 });
        }
        return;
      }
      const r = t.r;
      const cR = r >= 0 ? WIN : LOSS;
      drawings.push({ kind: 'line', from: { time: T(t.e0), value: t.entry }, to: { time: T(t.exitBar), value: t.exitPx }, color: rgba(cR, 0.8), width: 1, lineStyle: 'dashed' });
      drawings.push({
        kind: 'label', at: { time: T(t.exitBar), value: t.exitPx }, text: `${RES[t.res]} ${fmtR(r)}`, position: 'right', style: 'bubble',
        color: cR, textColor: INK, size: 9, align: 'center', bold: true, italic: false,
      });
      const bestR = ((t.mark - t.entry) * t.dir) / t.risk;
      if (bestR >= 1 && t.markBar > t.e0) {
        drawings.push({
          kind: 'label', at: { time: T(t.markBar), value: t.mark }, text: `BEST ${fmtR(bestR)}`, position: t.dir === 1 ? 'above' : 'below', style: 'bubble',
          color: PANEL, textColor: WIN, size: 8, align: 'center', bold: true, italic: false,
        });
      }
    };

    // ── closed setups, and the patterns that failed or expired (the newest ones only) ──
    for (const t of eng.setups.slice(-20)) {
      patternShapes(t.pat, T(t.e0), { endBar: t.e0 });
      setupShapes(t, false);
    }
    if (inputs.InpShowFailed) {
      for (const p of eng.ends.filter((x) => x.why !== 4).slice(-20)) {
        if (!(inputs.InpSide === 'Both' || (inputs.InpSide === 'Double Tops' && p.dir === -1) || (inputs.InpSide === 'Double Bottoms' && p.dir === 1))) continue;
        patternShapes(p, T(p.endBar), { fade: true, endBar: p.endBar });
        const tag = p.why === 2 ? 'FAILED' : p.why === 3 ? 'EXPIRED' : 'SKIPPED';
        drawings.push({ kind: 'label', at: { time: T(p.endBar), value: p.dir === -1 ? Math.max(p.p1, p.p2 ?? p.p1) : Math.min(p.p1, p.p2 ?? p.p1) }, text: tag, position: p.dir === -1 ? 'above' : 'below', style: 'text', color: p.why === 2 ? LOSS : MUTED, textColor: p.why === 2 ? LOSS : MUTED, size: 8, align: 'center', bold: true, italic: false });
      }
    }

    // ── the live setup, or the newest candidate ──
    const live = eng.live;
    let fPat = null;
    let fMode = 0;
    if (live) {
      fPat = live.pat;
      fMode = 3;
      patternShapes(live.pat, T(live.e0), { endBar: live.e0 });
      setupShapes(live, true);
    } else {
      for (const s of eng.sd) {
        if (s.st === 2) {
          fPat = s;
          fMode = 2;
        }
      }
      if (!fPat) {
        for (const s of eng.sd) {
          if (s.st === 1 && s.nk !== null) {
            fPat = s;
            fMode = 1;
          }
        }
      }
    }
    if (!live) {
      for (const s of eng.sd) {
        if (s.st !== 2 || (inputs.InpSide === 'Double Tops' && s.dir !== -1) || (inputs.InpSide === 'Double Bottoms' && s.dir !== 1)) continue;
        const c = cOf(s.dir);
        const xe = TF(EXT);
        const top = s.dir === -1 ? Math.max(s.p1, s.p2) : Math.min(s.p1, s.p2);
        drawings.push({ kind: 'box', from: { time: T(s.i1), value: Math.max(top, s.nk) }, to: { time: xe, value: Math.min(top, s.nk) }, color: rgba(c, 0.6), width: 1, lineStyle: 'dashed', fill: rgba(c, 0.08), behind: true });
        drawings.push({ kind: 'line', from: { time: T(s.nb), value: s.nk }, to: { time: xe, value: s.nk }, color: rgba(c, 0.6), width: 1, lineStyle: 'dashed' });
        drawings.push({ kind: 'label', at: { time: xe, value: s.nk }, text: `${name(s.dir)} · CANDIDATE`, position: 'right', style: 'bubble', color: rgba(INK, 0.9), textColor: c, size: 9, align: 'center', bold: true, italic: false });
        if (inputs.InpShowTags) {
          const inv = top + -s.dir * inputs.InpInvBuf * (atr[last] ?? 0);
          const lim = s.p1 + -s.dir * s.tolA;
          const tags = [
            [s.nk, `CLOSE ${s.dir === -1 ? 'BELOW' : 'ABOVE'} ${fmtPx(s.nk)}`, c],
            [lim, `FAILS ON A CLOSE ${s.dir === -1 ? 'ABOVE' : 'BELOW'} ${fmtPx(lim)}`, MUTED],
            [inv, `INVALIDATION ≈ ${fmtPx(inv)}`, LOSS],
          ];
          for (const [v, text, col] of tags) drawings.push({ kind: 'label', at: { time: TF(RAIL), value: v }, text, position: 'right', style: 'text', color: col, textColor: col, size: 8, align: 'left', bold: true, italic: false });
        }
      }
    }
    if (live && inputs.InpShowTags) {
      const d = live.dir;
      const c = cOf(d);
      const rLive = ((close[last] - live.entry) * d) / live.risk;
      const trail = d === 1 ? live.stop > live.inval : live.stop < live.inval;
      const tags = [[live.entry, `ENTRY ${d === 1 ? '▲' : '▼'} ${fmtPx(live.entry)}`, TEXT]];
      if (live.tgt != null) tags.push([live.tgt, `TARGET ${fmtR(live.tR)} ${fmtPx(live.tgt)}`, WIN]);
      else if (live.bestR > 0) tags.push([live.mark, `BEST ${fmtR(live.bestR)} ${fmtPx(live.mark)}`, WIN]);
      tags.push([close[last], `LIVE ${fmtR(rLive)}`, c]);
      if (trail) tags.push([live.stop, `TRAIL ON CLOSE ${fmtPx(live.stop)}`, WIN]);
      else tags.push([live.inval, `INVALIDATION ${fmtPx(live.inval)}`, LOSS]);
      for (const [v, text, col] of tags) drawings.push({ kind: 'label', at: { time: TF(RAIL), value: v }, text, position: 'right', style: 'text', color: col, textColor: col, size: 8, align: 'left', bold: true, italic: false });
    }

    // ── the steps of the newest pattern ──
    if (inputs.InpShowSteps && fPat && fMode >= 2) {
      const p = fPat;
      const up = p.dir === -1;
      const w = up ? 'TOP' : 'BOTTOM';
      drawings.push({ kind: 'label', at: { time: T(p.i1), value: p.p1 }, text: `① FIRST ${w}`, position: up ? 'above' : 'below', style: 'bubble', color: cOf(p.dir), textColor: INK, size: 9, align: 'center', bold: true, italic: false });
      if (p.p2b > p.i1) drawings.push({ kind: 'label', at: { time: T(p.p2b), value: p.p2 }, text: `② SECOND ${w}`, position: up ? 'above' : 'below', style: 'bubble', color: cOf(p.dir), textColor: INK, size: 9, align: 'center', bold: true, italic: false });
    }

    // ── the dashboard: the live step timeline, the patterns and the gross R of the last 12 months ──
    if (inputs.InpShowPanel) {
      const up = fPat ? fPat.dir === -1 : true;
      const w = up ? 'TOP' : 'BOTTOM';
      let phase = 'WAITING FOR A NEW PATTERN';
      if (live) phase = `${live.dir === 1 ? 'LONG' : 'SHORT'} · ${inputs.InpExitModel === 'Runner' ? 'RUNNER' : 'SETUP'} · LIVE`;
      else if (fMode === 2) phase = `SECOND ${w} · AWAITING THE BREAK`;
      else if (fMode === 1) phase = `FIRST ${w} · WATCHING FOR A SECOND`;
      const phaseColor = live ? TEXT : fMode >= 1 ? TEXT : MUTED;
      const modelTxt = inputs.InpExitModel === 'Runner' ? `trails ${inputs.InpTrailR.toFixed(1)}R` : inputs.InpExitModel === 'Fixed R' ? `target ${inputs.InpFixedR.toFixed(2)}R` : 'measured move ≥ 1R';
      const steps = [
        [`① FIRST ${w}`, fPat ? `${fmtPx(fPat.p1)} · neckline ${fmtPx(fPat.nk)}` : `swing ${inputs.InpPivLen} · depth ≥ ${inputs.InpMinDepth.toFixed(1)} ATR`],
        [`② SECOND ${w}`, fPat && fPat.p2 != null && fMode >= 2 ? `${fmtPx(fPat.p2)} · ${(Math.abs(fPat.p2 - fPat.p1) / (atr[last] || 1)).toFixed(2)} ATR from the first` : `back within ${inputs.InpTolAtr.toFixed(2)} ATR of the first`],
        ['③ NECKLINE BREAK', fPat && fMode >= 2 ? `close ${fPat.dir === -1 ? 'below' : 'above'} ${fmtPx(fPat.nk)}` : 'close through the neckline'],
        [inputs.InpExitModel === 'Runner' ? '④ RUNNER' : '④ TARGET', live ? `${fmtR(((close[last] - live.entry) * live.dir) / live.risk)} · ${modelTxt}` : modelTxt],
      ];
      const rows = [];
      rows.push([{ text: 'DOUBLE TOP REVERSAL', bold: true, size: 12, textColor: TEXT }, { text: `${chart?.symbol ?? ''} · ${chart?.timeframe ?? ''}`, textColor: MUTED, align: 'right', size: 9 }]);
      rows.push([{ text: phase, bold: true, textColor: phaseColor, columnSpan: 2, align: 'center', size: 9, color: live ? (live.dir === 1 ? LONG : SHORT) : FRAME }]);
      for (const [cap, val] of steps) {
        rows.push([{ text: cap, bold: true, textColor: TEXT, size: 9 }, { text: val, textColor: MUTED, size: 8, align: 'left' }]);
      }
      const tS = (() => {
        const d = new Date(bars.time[last]);
        d.setUTCMonth(d.getUTCMonth() - 12);
        return Math.max(d.getTime(), bars.time[0]);
      })();
      let nC = 0;
      for (const t of eng.cfT) if (t >= tS) nC += 1;
      let nF = 0;
      for (const t of eng.flT) if (t >= tS) nF += 1;
      let rW = 0;
      let nW = 0;
      let bW = null;
      for (let j = 0; j < eng.recR.length; j++) {
        if (eng.recT[j] < tS) continue;
        rW += eng.recR[j];
        nW += 1;
        bW = bW == null ? eng.recR[j] : Math.max(bW, eng.recR[j]);
      }
      rows.push([{ text: 'PATTERNS', bold: true, textColor: MUTED, size: 9 }, { text: `✓ ${nC}   ✕ ${nF}`, textColor: TEXT, size: 9, bold: true, align: 'left' }]);
      rows.push([{ text: 'GROSS R · 12 MONTHS', bold: true, textColor: MUTED, size: 9 }, { text: `${fmtR(rW)} · ${nW} setup${nW === 1 ? '' : 's'}${bW == null ? '' : ` · best ${fmtR(bW)}`}`, bold: true, textColor: rW >= 0 ? WIN : LOSS, size: 9, align: 'left' }]);
      const cells = [];
      rows.forEach((row, r) => {
        let col = 0;
        for (const cell of row) {
          cells.push({ column: col, row: r, size: cell.size ?? 9, align: cell.align ?? 'left', ...cell });
          col += cell.columnSpan ?? 1;
        }
      });
      drawings.push({
        kind: 'table', position: inputs.InpPanelPos, columns: 2, rows: rows.length, cells,
        background: rgba(PANEL, 0.9), frameColor: FRAME, borderColor: FRAME,
      });
    }

    if (inputs.InpBtOn) {
      const bt = simulateMoney(eng.setups, eng.live, close[last], {
        capital: inputs.InpBtCapital,
        riskPct: inputs.InpBtRisk,
        contract: inputs.InpBtContract,
        spread: inputs.InpBtSpread * (chart?.point ?? 0),
        commission: inputs.InpBtCommission,
      });
      const cells = [];
      let row = 0;
      const pair = (name, value, color) => {
        cells.push({ column: 0, row, text: name, align: 'right', size: 9 });
        cells.push({ column: 1, row, text: value, align: 'left', textColor: color ?? TEXT, bold: true, size: 9 });
        row++;
      };
      cells.push({ column: 0, row, text: 'بک‌تست داخلی · Double Top', columnSpan: 2, align: 'center', bold: true, size: 9, textColor: TEXT });
      row++;
      const money = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`;
      pair('سرمایه → پایان', `${inputs.InpBtCapital.toFixed(2)} → ${bt.balance.toFixed(2)}`);
      pair('خالص', `${money(bt.net)} (${bt.returnPct.toFixed(1)}%)`, bt.net >= 0 ? WIN : LOSS);
      pair('معامله‌ها', `${bt.closed} (برد ${bt.wins})`);
      pair('نرخ برد', bt.closed ? `${((bt.wins / bt.closed) * 100).toFixed(0)}%` : '—');
      pair('میانگین R', bt.closed ? `${fmtR(bt.avgR)}` : '—', bt.avgR >= 0 ? WIN : LOSS);
      pair('ضریب سود', Number.isFinite(bt.profitFactor) ? bt.profitFactor.toFixed(2) : '∞');
      pair('افت از قله', `${bt.maxDD.toFixed(1)}%`, bt.maxDD > 20 ? LOSS : undefined);
      pair('ریسک هر معامله', `${inputs.InpBtRisk}% بالانس`, MUTED);
      if (bt.floating != null) pair('زنده (شناور)', money(bt.floating), bt.floating >= 0 ? WIN : LOSS);
      if (bt.skipped > 0) pair('ردشده (حجم کمتر از ۰٫۰۱)', `${bt.skipped}`, MUTED);
      drawings.push({
        kind: 'table', position: 'bottom-right', columns: 2, rows: row, cells,
        background: rgba(PANEL, 0.9), frameColor: FRAME, borderColor: FRAME,
      });
    }

    return {
      bg: new Array(n).fill(null),
      longMark: eng.B.entryLong.map((v) => (v ? true : null)),
      shortMark: eng.B.entryShort.map((v) => (v ? true : null)),
      ...eng.B,
      drawings,
    };
  },
});
