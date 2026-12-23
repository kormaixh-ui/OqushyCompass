// W.E.E.K: reads a request, works out what is being asked, and lays out study blocks.
// The small network in week-model.js picks the intent. Dates, task names and the schedule are plain code.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WEEK = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DIM = 2048;
  var BLOCK = 45, GAP = 15, CLUB = 90, HORIZON = 7;

  function normalize(text) {
    return String(text).toLowerCase().replace(/ё/g, 'е').replace(/\d+([:.\/]\d+)*/g, ' 0 ')
      .replace(/[^a-zа-яәғқңөұүһі0' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0) % DIM;
  }
  // Words, word pairs and 4-letter pieces, so a typo or a Russian ending still lands near the right words.
  function features(text) {
    var words = normalize(text).split(' ').filter(Boolean), seen = {};
    words.forEach(function (w, i) {
      seen[hash('w:' + w)] = 1;
      seen[hash('b:' + (words[i - 1] || '^') + ' ' + w)] = 1;
      var p = '<' + w + '>';
      for (var k = 0; k + 4 <= p.length; k++) seen[hash('c:' + p.substr(k, 4))] = 1;
    });
    if (words.length) seen[hash('b:' + words[words.length - 1] + ' $')] = 1;
    var idx = Object.keys(seen).map(Number);
    return { idx: idx, value: idx.length ? 1 / Math.sqrt(idx.length) : 0 };
  }

  var net = null;
  function decode(b64) {
    var bin = atob(b64), out = new Int8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) << 24 >> 24;
    return out;
  }
  function loadModel(m) {
    net = { labels: m.labels, hidden: m.hidden, w1: decode(m.w1), s1: m.s1, b1: m.b1, w2: decode(m.w2), s2: m.s2, b2: m.b2 };
  }
  function classify(text) {
    var f = features(text), H = net.hidden, C = net.labels.length, h = net.b1.slice(), i, j;
    f.idx.forEach(function (x) { for (j = 0; j < H; j++) h[j] += net.w1[x * H + j] * net.s1 * f.value; });
    var out = net.b2.slice(), max = -Infinity, sum = 0, best = 0;
    for (j = 0; j < H; j++) if (h[j] > 0) for (i = 0; i < C; i++) out[i] += h[j] * net.w2[j * C + i] * net.s2;
    for (i = 0; i < C; i++) if (out[i] > max) { max = out[i]; best = i; }
    for (i = 0; i < C; i++) sum += Math.exp(out[i] - max);
    return { intent: net.labels[best], sure: 1 / sum };
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(now, n) { return new Date(now.getFullYear(), now.getMonth(), now.getDate() + n); }
  function toMin(t) { var p = t.split(':'); return p[0] * 60 + Number(p[1]); }
  function toTime(m) { return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }

  var DAYS = [
    'sunday|sun|воскресенье|воскресенья|воскресеньям|вс', 'monday|mon|понедельник|понедельника|понедельникам|пн',
    'tuesday|tues|tue|вторник|вторника|вторникам|вт', 'wednesday|wed|среда|среду|среды|средам|ср',
    'thursday|thurs|thur|thu|четверг|четверга|четвергам|чт', 'friday|fri|пятница|пятницу|пятницы|пятницам|пт',
    'saturday|sat|суббота|субботу|субботы|субботам|сб'
  ];
  var DAY_RE = DAYS.join('|');
  var MONTHS = ['jan|янв', 'feb|фев', 'mar|мар', 'apr|апр', 'may|мая', 'jun|июн', 'jul|июл', 'aug|авг', 'sep|сен', 'oct|окт', 'nov|ноя', 'dec|дек'];
  function dayIndex(word) {
    word = word.toLowerCase();
    for (var i = 0; i < 7; i++) if (DAYS[i].split('|').indexOf(word) >= 0) return i;
    return -1;
  }
  var LEAD = '(?:\\s(?:due|by|on|for|to|до|к|ко|на|в|во))?\\s';

  // Pulls a date and a time out of a line; what is left over is the title.
  function parseWhen(text, now) {
    var s = ' ' + text + ' ';
    function grab(re, read) {
      var found = null;
      s = s.replace(re, function (all) {
        if (found !== null) return all;
        var r = read.apply(null, arguments);
        if (r == null) return all;
        found = r;
        return ' ';
      });
      return found || '';
    }
    function calendar(d, m) {
      if (m < 1 || m > 12 || d < 1 || d > 31) return null;
      var when = new Date(now.getFullYear(), m - 1, d);
      if (when.getDate() !== d) return null;
      if (dateStr(when) < dateStr(now)) when = new Date(now.getFullYear() + 1, m - 1, d);
      return dateStr(when);
    }
    var date = grab(new RegExp(LEAD + '(today|tonight|tomorrow|tmrw|tmr|сегодня|завтра|послезавтра)(?=\\s)', 'gi'), function (all, w) {
      w = w.toLowerCase();
      return dateStr(addDays(now, w === 'послезавтра' ? 2 : /^(tod|ton|сег)/.test(w) ? 0 : 1));
    }) || grab(new RegExp(LEAD + '(?:(?:next|this|следующий|следующую|следующее|эту|этот)\\s)?(' + DAY_RE + ')(?=\\s)', 'gi'), function (all, w) {
      if (w.length === 3 && w === w.toUpperCase()) return null; // "SAT" is the exam, not Saturday
      return dateStr(addDays(now, (dayIndex(w) - now.getDay() + 7) % 7));
    }) || grab(new RegExp(LEAD + '(\\d{1,2})[./](\\d{1,2})(?=\\s)', 'g'), function (all, d, m) {
      return calendar(Number(d), Number(m));
    }) || grab(new RegExp(LEAD + '(\\d{1,2})\\s(' + MONTHS.join('|') + ')[a-zа-я]*(?=\\s)', 'gi'), function (all, d, w) {
      for (var i = 0; i < 12; i++) if (MONTHS[i].split('|').indexOf(w.toLowerCase()) >= 0) return calendar(Number(d), i + 1);
      return null;
    });
    var time = grab(/(?:\s(?:at|by|в|к|до))?\s([01]?\d|2[0-3]):([0-5]\d)(?=\s)/gi, function (all, h, m) {
      return pad(Number(h)) + ':' + m;
    }) || grab(/(?:\s(?:at|by))?\s(1[0-2]|0?[1-9])(?::([0-5]\d))?\s?(am|pm)(?=\s)/gi, function (all, h, m, ap) {
      return pad(Number(h) % 12 + (/pm/i.test(ap) ? 12 : 0)) + ':' + (m || '00');
    });
    if (time && !date) date = dateStr(now);
    return { title: s.replace(/\s+/g, ' ').trim(), date: date, time: time };
  }

  // "not on Sunday", "after 17", "2 hours a day"
  function parseLimits(text) {
    var s = ' ' + text.toLowerCase().replace(/ё/g, 'е').replace(/[,!?;]|\.(?=\s|$)/g, ' ').replace(/\s+/g, ' ') + ' ', out = { off: [] }, m;
    var re = new RegExp('\\s(?:not|no|except|without|skip|free|кроме|без|не)\\s(?:on\\s|в\\s|во\\s|study\\s|work\\s)*((?:(?:' + DAY_RE + '|weekends?|выходных|выходные)s?(?:\\s(?:and|or|и|или|в|on)\\s|\\s)?)+)', 'g');
    while ((m = re.exec(s))) {
      m[1].trim().split(/\s+/).forEach(function (w) {
        if (/^(weekend|выходн)/.test(w)) { out.off.push(6, 0); return; }
        var i = dayIndex(w); if (i < 0) i = dayIndex(w.replace(/s$/, ''));
        if (i >= 0) out.off.push(i);
      });
    }
    if ((m = /\s(?:after|from|после|с)\s(\d{1,2})(?::(\d\d))?\s?(pm)?(?=\s)/.exec(s))) {
      var h = Number(m[1]); if (m[3] && h < 12) h += 12;
      if (h < 24) out.from = pad(h) + ':' + (m[2] || '00');
    }
    if ((m = /\s(?:before|until|till|до)\s(\d{1,2})(?::(\d\d))?\s?(pm)?(?=\s)/.exec(s))) {
      var e = Number(m[1]); if (m[3] && e < 12) e += 12;
      if (e < 24) out.to = pad(e) + ':' + (m[2] || '00');
    }
    if ((m = /\s(\d{1,2}(?:\.5)?|an|one|two|three|час|один|два|три)\s?(?:h|hours?|hrs?|ч|час|часа|часов)?\s(?:a|per|each|every|в|каждый)\s(?:day|день)/.exec(s))) {
      var n = { an: 1, one: 1, two: 2, three: 3, 'час': 1, 'один': 1, 'два': 2, 'три': 3 }[m[1]] || Number(m[1]);
      if (n > 0 && n <= 12) out.perDay = n * 60;
    }
    return out;
  }

  var STOP = {};
  ('the my for and with add move done split plan task tasks into step steps please mark finished finish did break reschedule put что как мой моя мою мое на по для и в с до ' +
    'перенеси разбей добавь готово сделал сделала задачу задача задание шаги пожалуйста закончил закончила отметь').split(' ').forEach(function (w) { STOP[w] = 1; });
  function stems(text) {
    return normalize(text).split(' ').filter(function (w) { return w.length > 1 && !STOP[w]; })
      .map(function (w) { return w.slice(0, w.length > 6 ? 5 : 4); });
  }
  // Tasks whose title shares the most words with the request; two on a tie means "which one?"
  function findTasks(text, tasks) {
    var said = stems(text), best = 0, hits = [];
    tasks.forEach(function (t) {
      var words = stems(t.title), n = words.filter(function (w) { return said.indexOf(w) >= 0; }).length;
      if (!n) return;
      var score = n + n / (words.length + 1);
      if (score > best + 1e-9) { best = score; hits = [t]; }
      else if (Math.abs(score - best) < 1e-9) hits.push(t);
    });
    return hits;
  }

  var EXAM = /\b(test|exam|quiz|sat|ielts)\b|контрольн|экзам|тест|емтихан|(^|\s)(соч|сор)(\s|$)/i;
  var LONG = /\b(essay|report|presentation|poster|coursework)\b|эссе|сочинени|реферат|доклад|презентац|постер|плакат/i;
  // How many 45 minute blocks a task gets. A club is an event, not something to study for.
  function blocksFor(t) {
    if (t.cat === 'activity' || t.split) return 0;
    if (t.step) return 1;
    if (t.cat === 'project') return 3;
    if (t.cat === 'research' || EXAM.test(t.title) || LONG.test(t.title)) return 2;
    return 1;
  }

  /* tasks, prefs {from, to, perDay, off}, now -> { blocks, missed, later }
     Earliest deadline goes first. Each block takes the lightest day before the deadline, a nearer day on a tie,
     and two blocks of one task only share a day when nothing else is left. */
  function schedule(tasks, prefs, now) {
    var from = toMin(prefs.from), to = toMin(prefs.to), off = prefs.off || [], days = [], i;
    var open = tasks.filter(function (t) { return !t.done; });
    for (i = 0; i < HORIZON; i++) {
      var d = addDays(now, i), ds = dateStr(d), start = from;
      if (i === 0) start = Math.max(from, Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / 15) * 15);
      days.push({
        date: ds, start: start, load: 0, clubs: open.filter(function (t) { return t.cat === 'activity' && t.date === ds; }).length * CLUB, off: off.indexOf(d.getDay()) >= 0, mine: {},
        busy: open.filter(function (t) { return t.cat === 'activity' && t.date === ds && t.time; })
          .map(function (t) { return [toMin(t.time) - GAP, toMin(t.time) + CLUB]; })
      });
    }
    function slot(day, limit) {
      for (var m = day.start; m + BLOCK <= Math.min(to, limit); m += 15) {
        if (!day.busy.some(function (b) { return m < b[1] && m + BLOCK > b[0]; })) return m;
      }
      return -1;
    }
    var today = days[0].date, last = days[HORIZON - 1].date, blocks = [], missed = [], later = [];
    var queue = open.filter(function (t) { return blocksFor(t) > 0; }).sort(function (a, b) {
      return (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '24:00').localeCompare(b.time || '24:00') || blocksFor(b) - blocksFor(a);
    });
    queue.forEach(function (t) {
      var n = blocksFor(t), late = t.date && (t.date < today || (t.date === today && t.time && toMin(t.time) <= now.getHours() * 60 + now.getMinutes())), placed = 0;
      if (t.date > dateStr(addDays(now, 14))) { later.push(t); return; }
      for (var k = 0; k < n; k++) {
        var pick = null;
        days.forEach(function (day, idx) {
          if (day.off || day.load + BLOCK > prefs.perDay) return;
          if (!late && t.date && day.date > t.date) return;
          var at = slot(day, !late && t.date === day.date && t.time ? toMin(t.time) : 1440);
          if (at < 0) return;
          var cost = (late ? idx * 1000 : day.load + day.clubs + idx * 12) + (day.mine[t.id] || 0) * 500;
          if (!pick || cost < pick.cost) pick = { day: day, at: at, cost: cost };
        });
        if (!pick) break;
        pick.day.busy.push([pick.at - GAP, pick.at + BLOCK + GAP]);
        pick.day.load += BLOCK;
        pick.day.mine[t.id] = (pick.day.mine[t.id] || 0) + 1;
        blocks.push({ taskId: t.id, date: pick.day.date, start: toTime(pick.at), mins: BLOCK });
        placed++;
      }
      if (placed < n) missed.push({ task: t, blocks: n - placed });
    });
    blocks.sort(function (a, b) { return (a.date + a.start).localeCompare(b.date + b.start); });
    return { blocks: blocks, missed: missed, later: later, lastDay: last };
  }

  var STEPS = {
    en: { exam: ['go through the notes', 'practice questions', 'repeat the weak spots'], long: ['outline', 'first draft', 'check and final copy'],
      project: ['collect the material', 'make the main part', 'finish and check'], other: ['first half', 'second half'] },
    ru: { exam: ['повторить конспект', 'порешать задания', 'повторить слабые места'], long: ['план', 'черновик', 'проверка и чистовик'],
      project: ['собрать материал', 'сделать основную часть', 'доделать и проверить'], other: ['первая половина', 'вторая половина'] }
  };
  function splitTask(t, lang, now) {
    var kind = EXAM.test(t.title) ? 'exam' : LONG.test(t.title) ? 'long' : t.cat === 'project' || t.cat === 'research' ? 'project' : 'other';
    var names = STEPS[lang][kind], today = dateStr(now), span = 6;
    if (t.date) {
      var p = t.date.split('-').map(Number);
      span = Math.max(0, Math.round((new Date(p[0], p[1] - 1, p[2]) - addDays(now, 0)) / 864e5));
    }
    span = Math.min(span, 21);
    return names.map(function (name, i) {
      var day = Math.floor(span * (i + 1) / names.length);
      if (span >= names.length && t.date) day = Math.max(0, day - 1); // the day before the deadline stays free for the last step
      return { title: t.title + ': ' + name, date: span ? dateStr(addDays(now, day)) : today, cat: t.cat };
    });
  }

  function langOf(text) { return /[а-яё]/i.test(text) ? 'ru' : 'en'; }

  return {
    DIM: DIM, BLOCK: BLOCK, CLUB: CLUB, features: features, loadModel: loadModel, classify: classify, parseWhen: parseWhen,
    parseLimits: parseLimits, findTasks: findTasks, blocksFor: blocksFor, schedule: schedule, splitTask: splitTask,
    langOf: langOf, toMin: toMin, toTime: toTime
  };
});
