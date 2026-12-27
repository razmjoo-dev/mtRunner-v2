// The saved bars on the phone: packing, merging, reading back in pages, trading days. node test/archive.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformWithOxc } from 'vite';
const { code } = await transformWithOxc(readFileSync(new URL('../src/archiveSeries.ts', import.meta.url), 'utf8'), 'archiveSeries.ts');
const S = await import(`data:text/javascript,${encodeURIComponent(code)}`);

const MIN = 60_000;
const T0 = Date.parse('2026-12-01T00:00:00Z');
const bar = (i, close = 4000 + i) => ({ time: T0 + i * 5 * MIN, open: close - 1, high: close + 2, low: close - 3, close, volume: 10 + i });

// Packing sorts and keeps one bar per time (the later one wins).
const packed = S.pack([bar(3), bar(1), bar(2), bar(1, 9999)]);
assert.equal(packed.time.length, 3);
assert.deepEqual([...packed.time], [bar(1).time, bar(2).time, bar(3).time]);
assert.equal(S.barAt(packed, 0).close, 9999, 'the later bar wins');
assert.deepEqual(S.barAt(packed, 2), bar(3));

// Merging puts bars in: a bar with the same time is replaced, others are added in order.
const merged = S.merge(packed, [bar(4), bar(1, 1)]);
assert.equal(merged.time.length, 4);
assert.equal(S.barAt(merged, 0).close, 1);
assert.equal(S.barAt(merged, 3).time, bar(4).time);

// Reading back in pages: the newest `count` bars strictly before `before`.
const big = S.pack(Array.from({ length: 1000 }, (_, i) => bar(i)));
const newest = S.barsBefore(big, 5);
assert.deepEqual(newest.map((b) => b.time), [995, 996, 997, 998, 999].map((i) => bar(i).time));
const page = S.barsBefore(big, 3, bar(500).time);
assert.deepEqual(page.map((b) => b.time), [497, 498, 499].map((i) => bar(i).time), 'before is exclusive');
assert.equal(S.barsBefore(big, 3, bar(0).time).length, 0, 'nothing before the first bar');
assert.equal(S.barsBefore(big, 5000).length, 1000, 'never more than held');

// Trading days by Iran's clock (+03:30): 00:00 Iran is 20:30 UTC the day before.
const dayA = S.tradingDay(Date.parse('2026-12-01T20:29:00Z'));
const dayB = S.tradingDay(Date.parse('2026-12-01T20:31:00Z'));
assert.equal(dayB, dayA + 1, 'the day changes at 00:00 Iran time');
// Ten days of one bar an hour: ten trading days.
const iranMidnight = Date.parse('2026-11-30T20:30:00Z');
const days = S.pack(Array.from({ length: 240 }, (_, i) => ({ ...bar(0), time: iranMidnight + i * 3_600_000 })));
assert.equal(S.tradingDays(days.time), 10);

// Span.
assert.equal(S.span(S.pack([])), null);
assert.deepEqual(S.span(big), { from: bar(0).time, to: bar(999).time });
console.log('archive: ok');
