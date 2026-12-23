// Checks the planner's rules on many random task lists: node training/check.js
'use strict';
const assert = require('assert');
const W = require('../week.js');
const now = new Date(2026, 11, 21, 15, 10); // a Monday
const day = (n) => { const d = new Date(2026, 11, 21 + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const T = (id, title, cat, date, time) => ({ id, title, cat, date, time: time || '', done: false });
const prefs = { from: '16:00', to: '20:00', perDay: 120, off: [] };

const cats = ['homework', 'project', 'research', 'activity'], r = (n) => Math.floor(Math.random() * n);
for (let k = 0; k < 3000; k++) {
  const tasks = Array.from({ length: r(14) }, (_, i) => T('t' + i, pick(['Algebra', 'Math test', 'Essay', 'Poster']), pick(cats), r(5) ? day(r(12) - 2) : '', r(2) ? W.toTime(480 + r(48) * 15) : ''));
  const p = { from: '16:00', to: W.toTime(1080 + r(16) * 15), perDay: 45 + r(5) * 45, off: r(3) ? [] : [0, 6] };
  const out = W.schedule(tasks, p, now), load = {};
  out.blocks.forEach((b, i) => {
    const t = tasks.find((x) => x.id === b.taskId), s = W.toMin(b.start), late = t.date && (t.date < day(0) || (t.date === day(0) && t.time && W.toMin(t.time) <= 910));
    assert(s >= W.toMin(p.from) && s + b.mins <= W.toMin(p.to), 'inside study hours');
    assert(b.date >= day(0) && b.date <= day(6));
    assert(!p.off.includes(new Date(b.date + 'T12:00').getDay()), 'day off respected');
    if (t.date && !late) { assert(b.date <= t.date, 'before the deadline'); if (b.date === t.date && t.time) assert(s + b.mins <= W.toMin(t.time)); }
    load[b.date] = (load[b.date] || 0) + b.mins;
    out.blocks.slice(0, i).filter((x) => x.date === b.date).forEach((x) => assert(Math.abs(W.toMin(x.start) - s) >= 60, 'break between blocks'));
    tasks.filter((x) => x.cat === 'activity' && x.date === b.date && x.time).forEach((x) => { const a = W.toMin(x.time); assert(s + b.mins <= a || s >= a + 90, 'clubs stay free'); });
  });
  Object.values(load).forEach((m) => assert(m <= p.perDay, 'daily limit'));
  const want = tasks.filter((t) => !out.later.includes(t)).reduce((n, t) => n + W.blocksFor(t), 0);
  assert.strictEqual(out.blocks.length + out.missed.reduce((n, m) => n + m.blocks, 0), want, 'nothing dropped silently');
}
function pick(a) { return a[r(a.length)]; }

const when = (s) => { const w = W.parseWhen(s, now); return [w.title, w.date, w.time].join('|'); };
assert.strictEqual(when('Essay plan tomorrow 18:00'), 'Essay plan|' + day(1) + '|18:00');
assert.strictEqual(when('SAT practice sat'), 'SAT practice|' + day(5) + '|');
assert.strictEqual(when('Club at 6pm'), 'Club|' + day(0) + '|18:00');
assert.strictEqual(when('контрольная по физике в пятницу в 9:00'), 'контрольная по физике|' + day(4) + '|09:00');
assert.strictEqual(when('доклад послезавтра'), 'доклад|' + day(2) + '|');
assert.strictEqual(when('реферат на 5 января'), 'реферат|2027-01-05|');
assert.strictEqual(when('History 31.02'), 'History 31.02||');
assert.deepStrictEqual(W.parseLimits('plan my week but not on Sunday and Friday, 2 hours a day'), { off: [0, 5], perDay: 120 });
assert.deepStrictEqual(W.parseLimits('составь план без выходных после 17:00'), { off: [6, 0], from: '17:00' });
assert.deepStrictEqual(W.parseLimits('план без воскресенья, 3 часа в день, до 21'), { off: [0], perDay: 180, to: '21:00' });
assert.deepStrictEqual(W.parseLimits('распредели задачи'), { off: [] });
const list = [T('a', 'Algebra worksheet', 'homework', ''), T('b', 'Реферат по истории', 'research', ''), T('c', 'Алгебра', 'homework', ''), T('d', 'Science poster', 'project', '')];
const f = (s) => W.findTasks(s, list).map((t) => t.id).join('');
assert.strictEqual(f('move algebra to friday'), 'a');
assert.strictEqual(f('перенеси алгебру на субботу'), 'c');
assert.strictEqual(f('разбей реферат на шаги'), 'b');
assert.strictEqual(f('move the thing'), '');
W.splitTask(T('d', 'Science poster', 'project', day(5)), 'en', now).forEach((s) => assert(s.date >= day(0) && s.date <= day(5)));
console.log('planner checks passed');
console.log(W.schedule([T('a', 'Algebra', 'homework', day(0), '23:00'), T('b', 'History ch 5', 'homework', day(-1)), T('c', 'Science poster', 'project', day(4)), T('d', 'Debate', 'activity', day(1), '16:00'), T('e', 'Bio quiz', 'homework', day(3))], prefs, now).blocks.map((b) => b.date.slice(8) + ' ' + b.start + ' ' + b.taskId).join(', '));
