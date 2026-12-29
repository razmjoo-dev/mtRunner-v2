// The page over a real hidden MetaTrader, without a phone: it does what TradeActivity does, over HTTP.
// With no account to log in to, the connection and the trades are made up here; prices are MetaTrader's own.
// node test/bridge-server.mjs <terminal's MQL5/Files/bridge> <port>
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const [dir, port = '4180'] = process.argv.slice(2);
// Answers of an earlier run can have the numbers of this one's.
for (const name of readdirSync(join(dir, 'out'))) if (name.endsWith('.res')) unlinkSync(join(dir, 'out', name));
const dist = new URL('../dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const SHIM = `
const ask = (path, body) => { const x = new XMLHttpRequest(); x.open('POST', path, false); x.send(body); return x.responseText; };
window.Mt5Native = { post: (t) => ask('/t/post', t), state: () => ask('/t/state'), connect: (r) => ask('/t/connect', r), stop: () => ask('/t/stop'), openPrograms() {} };
new EventSource('/t/events').onmessage = (e) => { const [kind, payload] = JSON.parse(e.data); window.__mt5?.(kind, payload); };`;

const state = { phase: 'stopped', terminals: [{ key: 'a', name: 'MetaTrader 5', path: '' }], terminal: 'a', login: '', server: '', problem: '', journal: [] };
const clients = new Set();
const answers = new Map();
const trades = { positions: [], orders: [], deals: [], next: 1000, log: [] };
let refuse = null;
let id = Math.floor(Date.now() / 1000) % 1e7;
const tell = (kind, payload) => clients.forEach((c) => c.write(`data: ${JSON.stringify([kind, payload])}\n\n`));
const quotes = new Map();

function live() {
  const l = JSON.parse(readFileSync(join(dir, 'out/live.json'), 'utf8'));
  for (const q of l.quotes) quotes.set(q[0], q);
  for (const p of trades.positions) {
    const q = quotes.get(p.symbol);
    if (q) { p.price = p.side === 'buy' ? q[1] : q[2]; p.profit = +((p.price - p.open) * (p.side === 'buy' ? 1 : -1) * p.volume * 100000).toFixed(2); }
  }
  const profit = trades.positions.reduce((s, p) => s + p.profit, 0);
  return JSON.stringify({ ...l, connected: true, account: { ...l.account, login: '5001234', server: 'Test-Demo', company: 'Test', currency: 'USD', digits: 2, hedging: true, leverage: 100, balance: 10000, equity: 10000 + profit, profit, margin: 100 * trades.positions.length, free: 9900, level: 5000 }, positions: trades.positions, orders: trades.orders });
}

function trade(f) {
  trades.log.push(f);
  if (refuse) { const r = refuse; refuse = null; return r; }
  const q = quotes.get(f.symbol) ?? [...quotes.values()][0];
  const ok = { ok: true, order: String(++trades.next), deal: '1', price: q?.[1] ?? 0, volume: +f.volume || 0 };
  const position = trades.positions.find((p) => p.ticket === f.ticket);
  const order = trades.orders.find((o) => o.ticket === f.ticket);
  if (f.op === 'order' && f.type === 'market') trades.positions.push({ ticket: ok.order, symbol: f.symbol, side: f.side, volume: +f.volume, open: f.side === 'buy' ? q[2] : q[1], price: q[1], sl: +f.sl || 0, tp: +f.tp || 0, profit: 0, swap: 0, time: 0 });
  else if (f.op === 'order') trades.orders.push({ ticket: ok.order, symbol: f.symbol, side: f.side, type: f.type, volume: +f.volume, initial: +f.volume, price: +f.price, limit: +f.limit || 0, sl: +f.sl || 0, tp: +f.tp || 0, time: 0 });
  else if (f.op === 'protect' && position) { if (f.sl) position.sl = +f.sl; if (f.tp) position.tp = +f.tp; }
  else if (f.op === 'close' && position) { const v = +f.volume || position.volume; position.volume = +(position.volume - v).toFixed(2); if (position.volume <= 0) trades.positions.splice(trades.positions.indexOf(position), 1); }
  else if (f.op === 'reverse' && position) position.side = position.side === 'buy' ? 'sell' : 'buy';
  else if (f.op === 'modify' && order) { for (const k of ['price', 'limit', 'sl', 'tp']) if (f[k]) order[k] = +f[k]; }
  else if (f.op === 'cancel' && order) trades.orders.splice(trades.orders.indexOf(order), 1);
  else return { ok: false, code: 'gone', error: 'Gone.' };
  return ok;
}

/** A new terminal has symbols of its own, whose prices stand still: only the made-up market is offered. */
const only = (text) => { const answer = JSON.parse(text); if (Array.isArray(answer.symbols)) answer.symbols = answer.symbols.filter(([name]) => name === 'TESTFX'); return JSON.stringify(answer); };

let last = '';
setInterval(() => {
  if (state.phase !== 'running') return;
  try { const now = live(); if (now !== last) { last = now; tell('live', now); } } catch {}
  for (const [n, done] of answers) if (!done && existsSync(join(dir, `out/${n}.res`))) { answers.set(n, true); tell('res', n); }
}, 60);

const body = (req) => new Promise((r) => { let t = ''; req.on('data', (d) => (t += d)); req.on('end', () => r(t)); });
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  const text = req.method === 'POST' ? await body(req) : '';
  if (path === '/t/events') { res.writeHead(200, { 'content-type': 'text/event-stream' }); clients.add(res); req.on('close', () => clients.delete(res)); return; }
  if (path === '/t/state') return res.end(JSON.stringify(state));
  if (path === '/t/connect') { Object.assign(state, { ...JSON.parse(text), password: undefined, phase: 'starting' }); tell('state', JSON.stringify(state)); setTimeout(() => { state.phase = 'running'; last = ''; tell('state', JSON.stringify(state)); }, 800); return res.end(); }
  if (path === '/t/stop') { state.phase = 'stopped'; tell('state', JSON.stringify(state)); return res.end(); }
  if (path === '/t/refuse') { refuse = JSON.parse(text); return res.end(); }
  if (path === '/t/log') return res.end(JSON.stringify(trades));
  if (path === '/t/post') {
    const n = String(++id).padStart(8, '0');
    const f = Object.fromEntries(text.trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    if (['order', 'modify', 'cancel', 'protect', 'close', 'reverse'].includes(f.op)) { answers.set(n, trade(f)); setTimeout(() => tell('res', n), 40); }
    else { answers.set(n, false); writeFileSync(join(dir, `in/${n}.tmp`), text); renameSync(join(dir, `in/${n}.tmp`), join(dir, `in/${n}.req`)); }
    return res.end(n);
  }
  const m = /^\/bridge\/(\d{8})\.res$/.exec(path);
  if (m) { const a = answers.get(m[1]); answers.delete(m[1]); return res.end(typeof a === 'object' ? JSON.stringify(a) : only(readFileSync(join(dir, `out/${m[1]}.res`), 'utf8'))); }
  if (path === '/shim.js') { res.setHeader('content-type', 'text/javascript'); return res.end(SHIM); }
  const file = join(dist, normalize(path === '/' ? '/index.html' : path));
  if (!existsSync(file)) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
  res.end(path === '/' ? readFileSync(file, 'utf8').replace('<title>', '<script src="/shim.js"></script><title>') : readFileSync(file));
}).listen(+port, '0.0.0.0');
