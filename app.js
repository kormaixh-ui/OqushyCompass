(function () {
  'use strict';

  // Tasks made without an account live under GUEST_KEY; each account gets its own key on the device.
  var GUEST_KEY = 'oqushy.v1';
  var storageKey = GUEST_KEY;
  var CATS = { homework: 'Homework', project: 'Project', research: 'Research', activity: 'Activity' };
  var MODE_NAMES = { focus: 'Focus block', short: 'Short break', long: 'Long break' };
  var START_LABEL = { focus: 'Start focus', short: 'Start break', long: 'Start break' };
  var DEFAULT_LENGTHS = { focus: 25, short: 5, long: 15 };
  var DEFAULT_PREFS = { from: '16:00', to: '20:00', perDay: 135 };
  var ROUTES = ['tasks', 'week', 'focus', 'assist', 'settings'];
  var headNeedleDeg = 0;
  var justDone = null;

  var state = freshState();
  var storageOk = true;
  var weekOffset = 0;
  var editingId = null;
  var fromQuick = false;
  var lastDay = '';
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayStr() { return dateStr(new Date()); }
  function parseLocal(date, time) {
    var d = date.split('-').map(Number), t = (time || '00:00').split(':').map(Number);
    return new Date(d[0], d[1] - 1, d[2], t[0], t[1]);
  }
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function dueAt(t) { return t.date ? parseLocal(t.date, t.time || '23:59') : null; }
  function remindAt(t) {
    if (!t.date || t.remind === '' || t.remind == null) return null;
    var base = parseLocal(t.date, t.time || '09:00');
    return new Date(base.getTime() - Number(t.remind) * 60000);
  }
  var fmtDay = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  var fmtShort = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
  var fmtDow = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });
  var fmtDowLong = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });
  function dayLabel(date) { return fmtDay.format(parseLocal(date)); }
  function plusDays(n) { var d = new Date(); d.setDate(d.getDate() + n); return dateStr(d); }
  // "today at 18:00", "tomorrow", "on Sun 20 Dec at 15:30"
  function duePhrase(t) {
    var day = t.date === todayStr() ? 'today' : t.date === plusDays(1) ? 'tomorrow' :
      t.date === plusDays(-1) ? 'yesterday' : 'on ' + dayLabel(t.date);
    return day + (t.time ? ' at ' + t.time : '');
  }
  function daysFromToday(date) { return Math.round((parseLocal(date) - parseLocal(todayStr())) / 86400000); }

  function parseQuick(text) { return WEEK.parseWhen(text, new Date()); }

  function mmss(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return pad(Math.floor(s / 60)) + ':' + pad(s % 60);
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  function showNotice(msg) {
    var el = $('storageNotice');
    el.textContent = msg;
    el.hidden = !msg;
  }

  function freshState() {
    return { tasks: [], sessions: [], lengths: Object.assign({}, DEFAULT_LENGTHS),
      plan: [], prefs: Object.assign({}, DEFAULT_PREFS), theme: null, timer: null, savedAt: 0 };
  }

  function applyData(data) {
    var s = freshState();
    if (data && typeof data === 'object') {
      s.tasks = Array.isArray(data.tasks) ? data.tasks.filter(validTask) : [];
      s.sessions = Array.isArray(data.sessions) ? data.sessions.filter(function (x) { return x && typeof x.at === 'number'; }) : [];
      if (data.lengths) {
        ['focus', 'short', 'long'].forEach(function (k) {
          var v = Number(data.lengths[k]);
          if (v >= 1 && v <= 120) s.lengths[k] = Math.round(v);
        });
      }
      s.plan = Array.isArray(data.plan) ? data.plan.filter(validBlock) : [];
      if (data.prefs && goodHours(data.prefs)) {
        s.prefs = { from: data.prefs.from, to: data.prefs.to, perDay: Number(data.prefs.perDay) || DEFAULT_PREFS.perDay };
      }
      s.theme = data.theme === 'dark' || data.theme === 'light' ? data.theme : null;
      s.timer = data.timer && MODE_NAMES[data.timer.mode] ? data.timer : null;
      s.savedAt = Number(data.savedAt) || 0;
    }
    state = s;
  }

  function readLocal(key) {
    var raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(storageKey); } catch (e) { storageOk = false; }
    if (!storageOk) {
      applyData(null);
      showNotice('This browser won’t save your tasks on this device (private window or blocked storage).' +
        (account ? ' They’re still saved to your account while you’re online.' : ' They disappear when you close the tab. Use a normal window to keep them.'));
      return;
    }
    if (!raw) { applyData(null); return; }
    try {
      applyData(JSON.parse(raw));
    } catch (e) {
      applyData(null);
      try { localStorage.setItem(storageKey + '.unreadable', raw); } catch (e2) {}
      showNotice('Your saved data couldn’t be read, so the planner started empty. The old copy is still in this browser as "' + storageKey + '.unreadable".');
    }
  }

  function validTask(t) { return t && typeof t.id === 'string' && typeof t.title === 'string' && t.title.trim() !== ''; }

  function validBlock(b) {
    return b && typeof b.taskId === 'string' && /^\d{4}-\d\d-\d\d$/.test(b.date) && /^\d\d:\d\d$/.test(b.start) &&
      b.mins > 0 && daysFromToday(b.date) > -15;
  }
  function goodHours(p) {
    var ok = /^\d\d:\d\d$/;
    return ok.test(p.from) && ok.test(p.to) && WEEK.toMin(p.to) - WEEK.toMin(p.from) >= WEEK.BLOCK;
  }

  function snapshot() {
    return {
      tasks: state.tasks, sessions: state.sessions, lengths: state.lengths,
      plan: state.plan, prefs: state.prefs, theme: state.theme, timer: state.timer, savedAt: state.savedAt
    };
  }

  function writeLocal() {
    if (!storageOk) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(snapshot()));
    } catch (e) {
      storageOk = false;
      showNotice('Couldn’t save on this device: browser storage is full or blocked.' +
        (account ? ' Changes still go to your account while you’re online.' : ' Anything you add now is lost when you close the tab.'));
    }
  }

  function save() {
    state.savedAt = Date.now();
    writeLocal();
    try { localStorage.setItem('oqushy.theme', state.theme || ''); } catch (e) {}
    scheduleCloudSave();
    syncPhoneReminders();
  }

  function toast(message, opts) {
    opts = opts || {};
    var box = $('toasts');
    var el = document.createElement('div');
    el.className = 'toast' + (opts.reminder ? ' reminder' : '');
    var p = document.createElement('p');
    p.textContent = message;
    el.appendChild(p);
    var timer = null;
    function close() { clearTimeout(timer); el.remove(); }
    if (opts.action) {
      var a = document.createElement('button');
      a.type = 'button'; a.className = 'btn small'; a.textContent = opts.action.label;
      a.addEventListener('click', function () { opts.action.run(); close(); });
      el.appendChild(a);
    }
    if (opts.sticky) {
      var d = document.createElement('button');
      d.type = 'button'; d.className = 'btn small'; d.textContent = 'Dismiss';
      d.addEventListener('click', close);
      el.appendChild(d);
    } else {
      var start = function () { timer = setTimeout(close, opts.ms || 8000); };
      el.addEventListener('mouseenter', function () { clearTimeout(timer); });
      el.addEventListener('mouseleave', start);
      el.addEventListener('focusin', function () { clearTimeout(timer); });
      el.addEventListener('focusout', start);
      start();
    }
    box.appendChild(el);
    while (box.children.length > 3) box.firstChild.remove();
  }

  function taskHtml(t) {
    var due = '';
    if (t.date) {
      var n = daysFromToday(t.date), left = '';
      if (!t.done && n >= 2 && n <= 14) left = ', in ' + n + ' days';
      else if (!t.done && n <= -2) left = ', ' + -n + ' days ago';
      due = '<span>Due ' + esc(duePhrase(t).replace(/^on /, '')) + left + '</span>';
    }
    var rem = '';
    if (t.remind !== '' && t.remind != null && !t.done && t.date) rem = '<span>Reminder</span>';
    return '<li class="task' + (t.done ? ' is-done' : '') + (t.id === justDone ? ' just-done' : '') + '" data-id="' + esc(t.id) + '">' +
      '<span class="tick-wrap"><input class="tick" type="checkbox" data-act="toggle"' + (t.done ? ' checked' : '') +
      ' aria-label="Mark ' + esc(t.title) + ' as done"></span>' +
      '<button type="button" class="task-body" data-act="edit"><span class="sr-only">Edit </span>' +
        '<span class="task-title">' + esc(t.title) + '</span>' +
        '<span class="task-meta"><span class="tag ' + esc(t.cat) + '">' + esc(CATS[t.cat] || 'Homework') + '</span>' + due + rem + '</span>' +
        (t.notes ? '<span class="task-notes">' + esc(t.notes) + '</span>' : '') +
      '</button></li>';
  }

  function groupHtml(cls, title, list) {
    if (!list.length) return '';
    return '<section class="group ' + cls + '"><h3><span class="hl">' + title + '</span> <span class="count">' + list.length + '</span></h3>' +
      '<ul class="tasks">' + list.map(taskHtml).join('') + '</ul></section>';
  }

  function byDue(a, b) {
    var x = dueAt(a), y = dueAt(b);
    if (x && y) return x - y;
    if (x) return -1;
    if (y) return 1;
    return a.title.localeCompare(b.title);
  }

  function counts() {
    var now = new Date(), today = todayStr();
    var overdue = 0, dueToday = 0;
    state.tasks.forEach(function (t) {
      if (t.done) return;
      var d = dueAt(t);
      if (d && d < now) overdue++;
      else if (t.date === today) dueToday++;
    });
    return { overdue: overdue, today: dueToday };
  }

  function renderTasks() {
    var filter = $('catFilter').value;
    var all = state.tasks.filter(function (t) { return filter === 'all' || t.cat === filter; });
    var now = new Date(), today = todayStr();
    var open = all.filter(function (t) { return !t.done; }).sort(byDue);
    var done = all.filter(function (t) { return t.done; }).sort(function (a, b) { return (b.doneAt || 0) - (a.doneAt || 0); });

    var overdue = [], todayList = [], later = [], nodate = [];
    open.forEach(function (t) {
      var d = dueAt(t);
      if (!d) nodate.push(t);
      else if (d < now) overdue.push(t);
      else if (t.date === today) todayList.push(t);
      else later.push(t);
    });

    var html;
    if (!state.tasks.length) {
      html = '<div class="empty"><strong>No tasks yet.</strong><p>Add your first one, like a homework deadline or a club session.</p>' +
        '<button type="button" class="btn primary" data-act="add">Add your first task</button></div>';
    } else if (!all.length) {
      html = '<div class="empty"><strong>No tasks of this type.</strong><p>Your other tasks are hidden by the filter.</p>' +
        '<button type="button" class="btn" data-act="clear-filter">Show all types</button></div>';
    } else {
      html = groupHtml('overdue', 'Overdue', overdue) + groupHtml('today', 'Today', todayList) +
        groupHtml('later', 'Coming up', later) + groupHtml('nodate', 'No date', nodate);
      if (!open.length) html += '<div class="empty"><strong>All done.</strong><p>Add a task when the next deadline comes up.</p></div>';
      if (done.length) {
        html += '<details class="done-group"><summary>Done (' + done.length + ')</summary><ul class="tasks">' + done.map(taskHtml).join('') + '</ul></details>';
      }
    }
    var wasOpen = document.querySelector('details.done-group[open]');
    $('taskList').innerHTML = html;
    if (wasOpen) { var d2 = document.querySelector('details.done-group'); if (d2) d2.open = true; }

    var c = counts();
    var parts = [];
    if (c.today) parts.push(plural(c.today, 'task is', 'tasks are') + ' due today');
    if (c.overdue) parts.push(plural(c.overdue, 'task is', 'tasks are') + ' overdue');
    $('tasksSub').textContent = parts.length ? parts.join(', ') + '.' :
      (state.tasks.length ? 'Nothing due today and nothing overdue.' : 'Your list is empty.');
  }

  function mondayOf(offset) {
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7);
    return d;
  }

  function renderWeek() {
    var mon = mondayOf(weekOffset), today = todayStr(), html = '';
    var sun = new Date(mon); sun.setDate(mon.getDate() + 6);
    $('weekRange').textContent = fmtShort.format(mon) + ' to ' + fmtShort.format(sun) + (weekOffset === 0 ? ' (this week)' : '');
    $('weekNow').disabled = weekOffset === 0;

    for (var i = 0; i < 7; i++) {
      var d = new Date(mon); d.setDate(mon.getDate() + i);
      var ds = dateStr(d);
      var items = state.tasks.filter(function (t) { return t.date === ds; })
        .sort(function (a, b) { return (a.time || '99:99').localeCompare(b.time || '99:99'); });
      html += '<li class="day-row' + (ds === today ? ' is-today' : '') + '">' +
        '<div class="day-label"><span class="dow">' + esc(fmtDow.format(d)) + '</span><span class="dom">' + esc(fmtShort.format(d)) + '</span>' +
        (ds === today ? '<span class="today-flag">Today</span>' : '') + '</div><div class="day-body">';
      var blocks = liveBlocks().filter(function (b) { return b.date === ds; });
      if (items.length || blocks.length) {
        html += '<ul class="day-list">' + blocks.map(blockHtml).join('') + items.map(function (t) {
          return '<li><span class="tick-wrap"><input class="tick day-tick" type="checkbox" data-id="' + esc(t.id) + '"' +
            (t.done ? ' checked' : '') + ' aria-label="Mark ' + esc(t.title) + ' as done"></span>' +
            '<button type="button" class="day-item' + (t.done ? ' is-done' : '') + '" data-id="' + esc(t.id) + '">' +
            '<span class="t">' + esc(t.time || 'All day') + '</span>' +
            '<span class="n">' + esc(t.title) + '</span>' +
            '<span class="c">' + esc(CATS[t.cat] || 'Homework') + (t.done ? ', done' : '') + '</span></button></li>';
        }).join('') + '</ul>';
      } else {
        html += '<p class="free">Free day</p>';
      }
      html += '</div><button type="button" class="add-day" data-add-date="' + ds + '" aria-label="Add a task on ' + esc(fmtDowLong.format(d)) + '">' +
        '<span aria-hidden="true">+</span><span class="add-text"> Add</span></button></li>';
    }
    $('weekGrid').innerHTML = html;
  }

  // Study blocks whose task still exists; a finished task keeps only the blocks already behind you.
  function liveBlocks() {
    var today = todayStr();
    return state.plan.filter(function (b) {
      var t = taskById(b.taskId);
      return t && !(t.done && b.date >= today);
    }).sort(function (a, b) { return (a.date + a.start).localeCompare(b.date + b.start); });
  }
  function taskById(id) { return state.tasks.find(function (t) { return t.id === id; }); }
  function blockHtml(b) {
    var t = taskById(b.taskId), end = WEEK.toTime(WEEK.toMin(b.start) + b.mins);
    return '<li class="is-block"><button type="button" class="day-item study" data-study="' + esc(b.taskId) + '">' +
      '<span class="t">' + esc(b.start) + '</span><span class="n">' + esc(t.title) + '</span>' +
      '<span class="c">Study until ' + end + '</span></button>' +
      '<button type="button" class="drop-block" data-drop="' + esc(b.date + ' ' + b.start) + '" aria-label="Remove the ' + esc(b.start) + ' study block for ' + esc(t.title) + '">&times;</button></li>';
  }

  function openDialog(task, prefill) {
    editingId = task ? task.id : null;
    fromQuick = false;
    $('dlgTitle').textContent = task ? 'Edit task' : 'Add task';
    $('saveBtn').textContent = task ? 'Save changes' : 'Add task';
    $('deleteBtn').hidden = !task;
    // A new task takes the type the list is filtered by, so it doesn't vanish behind the filter.
    var filtered = $('catFilter').value;
    var t = task || { title: '', cat: CATS[filtered] ? filtered : 'homework', date: '', time: '', remind: '', notes: '' };
    if (prefill) t = Object.assign({}, t, prefill);
    $('fTitle').value = t.title;
    $('fCat').value = CATS[t.cat] ? t.cat : 'homework';
    $('fDate').value = t.date || '';
    syncQuickDates();
    $('fTime').value = t.time || '';
    $('fRemind').value = t.remind == null ? '' : String(t.remind);
    $('fNotes').value = t.notes || '';
    $('errTitle').hidden = true;
    $('errRemind').hidden = true;
    setInvalid($('fTitle'), false);
    setInvalid($('fRemind'), false);
    $('taskDialog').showModal();
    $('fTitle').focus();
  }

  function syncQuickDates() {
    var v = $('fDate').value;
    document.querySelectorAll('#quickDates button').forEach(function (b) {
      var match = b.dataset.days === '' ? v === '' : v === plusDays(Number(b.dataset.days));
      b.setAttribute('aria-pressed', String(match));
    });
  }

  function setInvalid(el, invalid, errId) {
    var base = el.dataset.describedby || '';
    if (invalid) {
      el.setAttribute('aria-invalid', 'true');
      el.setAttribute('aria-describedby', (base + ' ' + errId).trim());
    } else {
      el.removeAttribute('aria-invalid');
      if (base) el.setAttribute('aria-describedby', base); else el.removeAttribute('aria-describedby');
    }
  }

  function submitTask(e) {
    e.preventDefault();
    var title = $('fTitle').value.trim();
    var date = $('fDate').value;
    var remind = $('fRemind').value;
    var bad = false;
    $('errTitle').hidden = !!title;
    setInvalid($('fTitle'), !title, 'errTitle');
    if (!title) bad = true;
    var remindBad = remind !== '' && !date;
    $('errRemind').hidden = !remindBad;
    setInvalid($('fRemind'), remindBad, 'errRemind');
    if (remindBad) bad = true;
    if (bad) { (!title ? $('fTitle') : $('fRemind')).focus(); return; }

    var fields = {
      title: title, cat: $('fCat').value, date: date, time: date ? $('fTime').value : '',
      remind: remind, notes: $('fNotes').value.trim()
    };
    if (editingId) {
      var t = state.tasks.find(function (x) { return x.id === editingId; });
      if (t) {
        var changedTiming = t.date !== fields.date || t.time !== fields.time || t.remind !== fields.remind;
        Object.assign(t, fields);
        if (changedTiming) t.notified = false;
      }
      toast('Saved "' + title + '".');
    } else {
      state.tasks.push(Object.assign({ id: uid(), done: false, doneAt: null, notified: false, created: Date.now() }, fields));
      toast('Added "' + title + '".');
      if (fromQuick) { $('qaInput').value = ''; quickHint(); }
    }
    save();
    $('taskDialog').close();
    renderAll();
    checkReminders();
    if (phone && remind !== '') phone.askNotifications(false);
  }

  function deleteTask(id) {
    var i = state.tasks.findIndex(function (t) { return t.id === id; });
    if (i < 0) return;
    var removed = state.tasks.splice(i, 1)[0];
    save();
    renderAll();
    toast('Deleted "' + removed.title + '".', {
      ms: 10000,
      action: { label: 'Undo', run: function () { state.tasks.splice(Math.min(i, state.tasks.length), 0, removed); save(); renderAll(); } }
    });
  }

  function toggleDone(id, done, fromWeek) {
    var t = state.tasks.find(function (x) { return x.id === id; });
    if (!t) return;
    t.done = done;
    t.doneAt = done ? Date.now() : null;
    justDone = done ? id : null;
    save();
    renderAll();
    justDone = null;
    // The row was redrawn; keep keyboard focus on it, or on "Done" when it moved into the closed group.
    var cb = fromWeek ? document.querySelector('.day-tick[data-id="' + CSS.escape(id) + '"]')
      : document.querySelector('.task[data-id="' + CSS.escape(id) + '"] .tick');
    if (cb && !cb.closest('details:not([open])')) cb.focus();
    else { var sum = document.querySelector('.done-group summary'); if (sum) sum.focus(); }
    if (done) {
      toast('Done: "' + t.title + '".', { action: { label: 'Undo', run: function () { toggleDone(id, false, fromWeek); } } });
    }
  }

  function quickHint() {
    var v = $('qaInput').value.trim(), hint = $('qaHint');
    hint.classList.remove('field-error');
    if (!v) { hint.textContent = 'Write “tomorrow”, “fri”, “20.12” or “18:00” in the line to set the due date. Russian works too.'; return; }
    var q = parseQuick(v);
    hint.textContent = q.date ? 'Due ' + duePhrase(q) + '. Press Enter to add.' : 'No due date. Press Enter to add.';
  }

  function quickAdd(e) {
    e.preventDefault();
    var q = parseQuick($('qaInput').value);
    if (!q.title) {
      $('qaHint').textContent = 'Write what needs doing first.';
      $('qaHint').classList.add('field-error');
      $('qaInput').focus();
      return;
    }
    var filtered = $('catFilter').value;
    state.tasks.push({
      id: uid(), done: false, doneAt: null, notified: false, created: Date.now(),
      title: q.title, cat: CATS[filtered] ? filtered : 'homework', date: q.date, time: q.time, remind: '', notes: ''
    });
    save();
    $('qaInput').value = '';
    quickHint();
    renderAll();
    toast('Added "' + q.title + '"' + (q.date ? ', due ' + duePhrase(q) : '') + '.');
  }

  // The Android app adds this object; in a browser it is missing.
  var phone = window.OqushyPhone || null;
  // Android keeps its own copy of the reminders, so they arrive when the app is closed.
  function syncPhoneReminders() {
    if (!phone) return;
    var now = Date.now();
    var list = state.tasks.filter(function (t) { var r = remindAt(t); return !t.done && !t.notified && r && r.getTime() > now; })
      .map(function (t) { return { id: t.id, at: remindAt(t).getTime(), title: t.title, text: dueFrom(t, remindAt(t)) }; })
      .sort(function (a, b) { return a.at - b.at; }).slice(0, 200);
    phone.setReminders(JSON.stringify(list));
  }
  // Read when the reminder arrives, so "tomorrow" is counted from that day.
  function dueFrom(t, when) {
    var days = Math.round((parseLocal(t.date, '12:00') - new Date(when.getFullYear(), when.getMonth(), when.getDate(), 12)) / 864e5);
    return 'Due ' + (days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'on ' + fmtDay.format(parseLocal(t.date))) + (t.time ? ' at ' + t.time : '');
  }

  function notifySupported() { return 'Notification' in window; }

  function renderNotifState() {
    var btn = $('notifBtn'), msg = $('notifState');
    if (phone) {
      var on = phone.notificationsOn();
      $('notifTitle').textContent = 'Phone notifications';
      $('notifFoot').textContent = 'Choose a reminder when you add or edit a task. It arrives at the time you set, even when the app is closed.';
      msg.textContent = on ? 'On' : 'Off. Reminders only show up while the app is open.';
      btn.hidden = on; return;
    }
    if (!notifySupported()) {
      msg.textContent = 'Not supported in this browser.';
      btn.hidden = true; return;
    }
    var p = Notification.permission;
    if (p === 'granted') { msg.textContent = 'On. To turn them off, use your browser’s site settings.'; btn.hidden = true; }
    else if (p === 'denied') { msg.textContent = 'Blocked. To allow them, use your browser’s site settings.'; btn.hidden = true; }
    else { msg.textContent = 'Off'; btn.hidden = false; }
  }

  function systemNotify(title, body) {
    if (notifySupported() && Notification.permission === 'granted') {
      try { new Notification(title, { body: body }); } catch (e) {}
    }
  }

  function checkReminders() {
    var now = Date.now(), changed = false;
    state.tasks.forEach(function (t) {
      if (t.done || t.notified) return;
      var r = remindAt(t);
      if (!r || r.getTime() > now) return;
      t.notified = true; changed = true;
      var msg = 'Reminder: "' + t.title + '" is due ' + duePhrase(t) + '.';
      toast(msg, { sticky: true, reminder: true });
      systemNotify('Oqushy Compass', msg);
    });
    if (changed) { save(); renderTasks(); }
  }

  var tickHandle = null;
  var CIRC = 2 * Math.PI * 92;

  function lengthMs(mode) { return state.lengths[mode] * 60000; }

  function newTimer(mode) { return { mode: mode, running: false, endsAt: null, remainingMs: lengthMs(mode) }; }

  function sessionsToday() {
    var start = new Date(); start.setHours(0, 0, 0, 0);
    return state.sessions.filter(function (s) { return s.at >= start.getTime(); });
  }

  function renderTimer() {
    var tm = state.timer;
    if (!tm) return; // nobody is signed in yet, so there is no timer
    var remaining = tm.running ? Math.max(0, tm.endsAt - Date.now()) : tm.remainingMs;
    var total = lengthMs(tm.mode);
    var p = total ? Math.min(1, Math.max(0, 1 - remaining / total)) : 0;
    $('timeText').textContent = mmss(remaining);
    $('modeLabel').textContent = MODE_NAMES[tm.mode];
    $('dialArc').setAttribute('stroke-dasharray', CIRC.toFixed(2));
    $('dialArc').setAttribute('stroke-dashoffset', (CIRC * (1 - p)).toFixed(2));
    // The round line end would leave a dot on the ring before the timer starts.
    $('dialArc').style.visibility = p > 0 ? 'visible' : 'hidden';
    $('needle').style.transform = 'rotate(' + (p * 360).toFixed(1) + 'deg)';
    $('startBtn').textContent = tm.running ? 'Pause' : (tm.remainingMs < total ? 'Resume' : START_LABEL[tm.mode]);
    document.querySelectorAll('.modes button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.mode === tm.mode));
    });
    document.title = tm.running ? mmss(remaining) + ' ' + MODE_NAMES[tm.mode] + ' | Oqushy Compass' : 'Oqushy Compass | Student planner';
  }

  function tick() {
    var tm = state.timer;
    if (!tm) return;
    if (tm.running && tm.endsAt - Date.now() <= 0) completeTimer();
    renderTimer();
  }

  function startTicker() {
    if (!tickHandle) tickHandle = setInterval(tick, 500);
  }
  function stopTicker() { clearInterval(tickHandle); tickHandle = null; }

  function completeTimer() {
    var tm = state.timer, mode = tm.mode, msg;
    if (mode === 'focus') {
      state.sessions.push({ at: Date.now(), minutes: state.lengths.focus, taskId: $('focusTask').value || null });
      var n = sessionsToday().length;
      var next = n % 4 === 0 ? 'long' : 'short';
      msg = 'Focus block finished. Time for a ' + (next === 'long' ? 'long' : 'short') + ' break.';
      state.timer = newTimer(next);
    } else {
      msg = 'Break is over. Ready for the next focus block?';
      state.timer = newTimer('focus');
    }
    stopTicker();
    save();
    toast(msg, { sticky: true });
    systemNotify('Oqushy Compass', msg);
    renderFocusSide();
  }

  function toggleTimer() {
    var tm = state.timer;
    if (tm.running) {
      tm.remainingMs = Math.max(0, tm.endsAt - Date.now());
      tm.running = false; tm.endsAt = null;
      stopTicker();
    } else {
      tm.running = true;
      tm.endsAt = Date.now() + tm.remainingMs;
      startTicker();
    }
    save(); renderTimer();
  }

  function setMode(mode) {
    stopTicker();
    state.timer = newTimer(mode);
    save(); renderTimer();
  }

  function renderFocusTasks() {
    var sel = $('focusTask'), prev = sel.value;
    var open = state.tasks.filter(function (t) { return !t.done; }).sort(byDue);
    sel.innerHTML = '<option value="">No task</option>' +
      open.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.title) + '</option>'; }).join('');
    if (prev && open.some(function (t) { return t.id === prev; })) sel.value = prev;
  }

  function renderFocusSide() {
    var list = sessionsToday();
    var mins = list.reduce(function (a, s) { return a + (s.minutes || 0); }, 0);
    $('focusSummary').textContent = list.length
      ? plural(list.length, 'focus block', 'focus blocks') + ' today, ' + plural(mins, 'minute', 'minutes') + ' in total.'
      : 'No focus blocks yet today.';
    $('focusLog').innerHTML = list.slice().reverse().map(function (s) {
      var task = state.tasks.find(function (t) { return t.id === s.taskId; });
      var d = new Date(s.at);
      return '<li><span class="what">' + esc(task ? task.title : 'No task') + ' (' + s.minutes + ' min)</span><span class="at">' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + '</span></li>';
    }).join('');
    $('lenFocus').value = state.lengths.focus;
    $('lenShort').value = state.lengths.short;
    $('lenLong').value = state.lengths.long;
  }

  function saveLengths(e) {
    e.preventDefault();
    var vals = { focus: Number($('lenFocus').value), short: Number($('lenShort').value), long: Number($('lenLong').value) };
    var limits = { focus: 120, short: 60, long: 60 };
    var err = $('lengthsError');
    for (var k in vals) {
      if (!Number.isInteger(vals[k]) || vals[k] < 1 || vals[k] > limits[k]) {
        err.textContent = 'Use whole minutes: focus up to 120, breaks up to 60.';
        err.hidden = false;
        return;
      }
    }
    err.hidden = true;
    state.lengths = vals;
    if (!state.timer.running) state.timer = newTimer(state.timer.mode);
    save(); renderTimer(); renderFocusSide();
    toast('Lengths saved.');
  }

  function restoreTimer() {
    var t = state.timer;
    if (!t || !MODE_NAMES[t.mode]) { state.timer = newTimer('focus'); return; }
    state.timer = { mode: t.mode, running: !!t.running, endsAt: t.endsAt || null, remainingMs: Number(t.remainingMs) || lengthMs(t.mode) };
    if (state.timer.running) {
      if (state.timer.endsAt - Date.now() <= 0) completeTimer();
      else startTicker();
    }
  }

  var darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  function applyTheme(pref) {
    var fixed = pref === 'light' || pref === 'dark';
    document.documentElement.setAttribute('data-theme', fixed ? pref : (darkQuery.matches ? 'dark' : 'light'));
    $('themeSel').value = fixed ? pref : 'system';
  }

  function route() {
    var name = (location.hash.replace(/^#\/?/, '') || 'tasks');
    if (ROUTES.indexOf(name) < 0) name = 'tasks';
    ROUTES.forEach(function (r) { $('view-' + r).hidden = r !== name; });
    document.querySelectorAll('[data-route]').forEach(function (a) {
      if (a.dataset.route === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    // Tabs sit on the compass points (N, E, S, W); turn the short way round.
    // Settings has no point of its own, so the needle stays where it was.
    var target = name === 'settings' ? headNeedleDeg : ROUTES.indexOf(name) * 90;
    headNeedleDeg += ((target - headNeedleDeg) % 360 + 540) % 360 - 180;
    $('headNeedle').style.transform = 'rotate(' + headNeedleDeg + 'deg)';
    if (name === 'focus') renderTimer();
    if (name === 'assist') openChat();
    if (name === 'week' && weekOffset === 0 && window.matchMedia('(max-width: 719px)').matches) {
      var row = document.querySelector('.day-row.is-today');
      if (row) row.scrollIntoView({ block: 'center' });
    }
  }

  function renderAll() {
    var now = new Date();
    $('todayLine').textContent = fmtDay.format(now);
    $('pageDow').textContent = now.toLocaleDateString('en-GB', { weekday: 'short' });
    $('pageNum').textContent = now.getDate();
    renderTasks(); renderWeek(); renderFocusTasks(); renderFocusSide(); renderTrail(); fillHours();
    syncPhoneReminders();
  }

  var chat = [], draft = null, waiting = null, chipRuns = [];
  var RU_ON = ['в воскресенье', 'в понедельник', 'во вторник', 'в среду', 'в четверг', 'в пятницу', 'в субботу'];
  var FMT = {
    en: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' }),
    ru: new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' })
  };

  function onDay(date, lang) {
    var n = daysFromToday(date), d = parseLocal(date), ru = lang === 'ru';
    if (n === 0) return ru ? 'сегодня' : 'today';
    if (n === 1) return ru ? 'завтра' : 'tomorrow';
    if (n === -1) return ru ? 'вчера' : 'yesterday';
    if (n > 1 && n < 7) return ru ? RU_ON[d.getDay()] : 'on ' + fmtDowLong.format(d);
    return (ru ? '' : 'on ') + FMT[lang].format(d);
  }
  // The same day as a heading: "Суббота", not "в субботу"
  function dayHead(date, lang) {
    var n = daysFromToday(date);
    return lang === 'ru' && n > 1 && n < 7 ? parseLocal(date).toLocaleDateString('ru-RU', { weekday: 'long' }) : onDay(date, lang).replace(/^on /, '');
  }
  function hours(mins, lang) {
    var h = Math.floor(mins / 60), m = mins % 60, u = lang === 'ru' ? [' ч', ' мин'] : [' h', ' min'];
    return [h ? h + u[0] : '', m ? m + u[1] : ''].filter(Boolean).join(' ') || '0' + u[1];
  }
  // Minutes of study and clubs, and deadlines, for each of the next 7 days
  function nextDays(blocks) {
    return [0, 1, 2, 3, 4, 5, 6].map(function (i) {
      var ds = plusDays(i), open = state.tasks.filter(function (t) { return !t.done && t.date === ds; });
      return {
        date: ds,
        mins: blocks.filter(function (b) { return b.date === ds; }).reduce(function (a, b) { return a + b.mins; }, 0) +
          open.filter(function (t) { return t.cat === 'activity'; }).length * WEEK.CLUB,
        due: open.filter(function (t) { return t.cat !== 'activity'; }).length
      };
    });
  }
  function hillPath(days, top) {
    var most = Math.max.apply(null, days.map(function (d) { return d.mins; }).concat(180));
    var pts = days.map(function (d, i) { return [50 + i * 100, 92 - d.mins / most * top]; });
    pts = [[0, pts[0][1]]].concat(pts, [[700, pts[6][1]]]);
    var p = 'M0 ' + pts[0][1].toFixed(1);
    for (var i = 1; i < pts.length; i++) {
      var mid = (pts[i - 1][0] + pts[i][0]) / 2;
      p += ' C' + mid + ' ' + pts[i - 1][1].toFixed(1) + ' ' + mid + ' ' + pts[i][1].toFixed(1) + ' ' + pts[i][0] + ' ' + pts[i][1].toFixed(1);
    }
    return { line: p, y: pts.slice(1, 8).map(function (q) { return q[1]; }) };
  }

  function renderTrail() {
    var showing = draft && draft.kind === 'plan', days = nextDays(showing ? draft.blocks : liveBlocks());
    var hill = hillPath(days, 74), saved = nextDays(liveBlocks());
    $('trail').innerHTML = '<div class="trail-map" aria-hidden="true"><svg class="' + (showing ? 'is-draft' : '') + '" viewBox="0 0 700 100" preserveAspectRatio="none" focusable="false">' +
      '<path class="hill" d="' + hill.line + ' V100 H0 Z"></path><path class="path" d="' + hill.line + '"></path></svg>' +
      days.map(function (d, i) {
        return d.due ? '<span class="flag" style="left:' + ((i + .5) / 7 * 100).toFixed(2) + '%;top:' + hill.y[i].toFixed(1) + '%"></span>' : '';
      }).join('') + '</div><ol class="trail-days">' + days.map(function (d, i) {
        return '<li><b>' + (i ? esc(fmtDow.format(parseLocal(d.date))) : 'Today') + '</b><span>' + (d.mins ? hours(d.mins, 'en').replace(/( h \d+) min$/, '$1') : 'free') + '</span>' +
          (d.due ? '<span class="sr-only">' + plural(d.due, 'deadline', 'deadlines') + '</span>' : '') + '</li>';
      }).join('') + '</ol>';
    var any = saved.some(function (d) { return d.mins; });
    $('headHills').innerHTML = any ? '<path d="' + hillPath(saved, 80).line + ' V100 H0 Z"></path>' : '';
    var up = liveBlocks().filter(function (b) { return b.date >= todayStr(); });
    $('assistSub').textContent = showing ? 'This is a draft. Nothing is saved until you use it.' : up.length
      ? plural(up.length, 'study block', 'study blocks') + ' planned, ' + hours(up.reduce(function (a, b) { return a + b.mins; }, 0), 'en') + ' in total.'
      : 'No study time planned yet.';
  }

  function resetChat() { chat = []; draft = null; waiting = null; }
  function say(text, opts) { chat.push(Object.assign({ who: 'week', text: text }, opts || {})); if (chat.length > 60) chat.shift(); }

  function starters(lang) {
    return lang === 'ru' ? [{ label: 'Распредели мои задачи' }, { label: 'Что мне сдавать?' }, { label: 'С чего начать?' }]
      : [{ label: 'Plan my week' }, { label: 'What is due?' }, { label: 'What should I start with?' }];
  }
  function openChat() {
    if (!chat.length) {
      var c = counts(), open = state.tasks.filter(function (t) { return !t.done; }).length, name = account ? ', ' + account.name : '';
      if (!open) say('Hi' + name + '. I’m W.E.E.K. I plan study time around your deadlines, but your list is empty. Tell me what you have, for example “history essay on Friday”.');
      else say('Hi' + name + '. I’m W.E.E.K. You have ' + plural(open, 'open task', 'open tasks') + (c.overdue ? ', ' + c.overdue + ' overdue' : '') + '. Want me to spread the work over the week?', { chips: starters('en') });
    }
    renderChat();
  }

  function renderChat() {
    chipRuns = [];
    var last = chat.length - 1;
    $('chatLog').innerHTML = chat.map(function (m, i) {
      var html = '<div class="msg from-' + m.who + '">' + (m.who === 'week' ? '<span class="sr-only">W.E.E.K: </span>' : '<span class="sr-only">You: </span>') +
        m.text.split('\n').map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('');
      if (m.rows) html += '<ul class="msg-rows">' + m.rows.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>';
      if (m.draft && m.draft === draft) html += draftHtml(m.lang);
      if (i === last && m.chips) {
        html += '<div class="chips">' + m.chips.map(function (c) {
          return '<button type="button" data-chip="' + (chipRuns.push(c) - 1) + '">' + esc(c.label) + '</button>';
        }).join('') + '</div>';
      }
      return html + '</div>';
    }).join('');
  }

  function draftHtml(lang) {
    var ru = lang === 'ru', day = '', items = draft.kind === 'plan' ? draft.blocks : draft.steps;
    var html = '<div class="draft"><ol>' + items.map(function (b, i) {
      var name = draft.kind === 'plan' ? taskById(b.taskId).title : b.title, head = '';
      if (b.date !== day) { day = b.date; head = '<b class="draft-day">' + esc(dayHead(b.date, lang)) + '</b>'; }
      return '<li>' + head + '<span class="draft-row">' + (b.start ? '<span class="t">' + esc(b.start) + '</span>' : '') + '<span class="n">' + esc(name) + '</span>' +
        '<button type="button" class="drop-block" data-undraft="' + i + '" aria-label="' + (ru ? 'Убрать: ' : 'Remove ') + esc(name) + '">&times;</button></span></li>';
    }).join('') + '</ol><div class="draft-actions"><button type="button" class="btn primary" data-draft="use">' +
      (draft.kind === 'plan' ? (ru ? 'Сохранить план' : 'Use this plan') : (ru ? 'Добавить шаги' : 'Add these steps')) +
      '</button><button type="button" class="btn" data-draft="drop">' + (ru ? 'Не надо' : 'Discard') + '</button></div></div>';
    return html;
  }

  function useDraft() {
    var ru = draft.lang === 'ru', before = { plan: state.plan, tasks: state.tasks.map(function (t) { return Object.assign({}, t); }) }, used = draft;
    if (used.kind === 'plan') {
      state.plan = state.plan.filter(function (b) { return b.date < todayStr(); }).concat(used.blocks);
      say(ru ? 'Готово. План лежит в Calendar: нажми на блок, и откроется таймер с этой задачей.' : 'Saved. The plan is in Calendar: tap a block to open the timer with that task.',
        { chips: [{ label: ru ? 'Открыть Calendar' : 'Open Calendar', run: function () { location.hash = '#/week'; } }] });
    } else {
      var parent = taskById(used.taskId);
      if (parent) parent.split = true;
      used.steps.forEach(function (s) {
        state.tasks.push({ id: uid(), title: s.title.slice(0, 120), cat: s.cat, date: s.date, time: '', remind: '', notes: '', done: false, doneAt: null, notified: false, created: Date.now(), step: true });
      });
      say(ru ? 'Добавил шаги в Tasks. Распределить их по дням?' : 'The steps are in Tasks. Want them in your plan too?', { chips: [starters(draft.lang)[0]] });
    }
    draft = null;
    save(); renderAll();
    toast(used.kind === 'plan' ? 'Plan saved.' : 'Steps added.', { action: { label: 'Undo', run: function () {
      state.plan = before.plan; state.tasks = before.tasks; save(); renderAll(); renderChat();
    } } });
  }

  function dropBlock(key) {
    var before = state.plan;
    state.plan = state.plan.filter(function (b) { return b.date + ' ' + b.start !== key; });
    save(); renderAll();
    $('h-week').focus();
    toast('Study block removed.', { action: { label: 'Undo', run: function () { state.plan = before; save(); renderAll(); } } });
  }

  // Returns the one task the request is about, or asks which one and returns null.
  function whichTask(text, intent, lang, question, extra) {
    var open = state.tasks.filter(function (t) { return !t.done; }).sort(byDue), hits = WEEK.findTasks(text, open);
    if (hits.length === 1) return hits[0];
    if (!open.length) { say(lang === 'ru' ? 'В списке пока нет открытых задач.' : 'There are no open tasks on your list yet.'); return null; }
    waiting = { intent: intent, lang: lang, extra: extra };
    say(question, { chips: (hits.length ? hits : open).slice(0, 5).map(function (t) {
      return { label: t.title, run: function () { waiting = null; act(intent, extra || '', lang, t); } };
    }) });
    return null;
  }

  var ADD_WORDS = /^(?:(?:please|hey|can you|could you|w\.?e\.?e\.?k|пожалуйста|пж|можешь|слушай)[\s,]+)*(?:add(?: a)?(?: new)? task|new task|create(?: a)? task|remind me (?:about|to)|write down|note|put|add|(?:i|we)(?: have| need| got|['’]ve)(?: got)?(?: to do| to)?(?: an?)?|there is(?: an?)?|добавь(?: новую)?(?: задачу)?|новая задача|создай задачу|запиши|напомни(?: мне)?(?: про| о)?|внеси|(?:мне |нам )?задали|(?:мне |нам )?(?:надо|нужно)(?: сделать| сдать)?|(?:у меня|у нас)(?: будет)?)(?=[\s:]|$)[\s:]*/i;

  function act(intent, text, lang, known) {
    var ru = lang === 'ru', now = new Date(), clean = text.replace(/[,!?;]|\.(?=\s|$)/g, ' ');
    var when = WEEK.parseWhen(clean, now), t;

    if (intent === 'plan') {
      var lim = WEEK.parseLimits(text);
      var prefs = { from: lim.from || state.prefs.from, to: lim.to || state.prefs.to, perDay: lim.perDay || state.prefs.perDay, off: lim.off };
      var res = WEEK.schedule(state.tasks, prefs, now), notes = [];
      if (res.missed.length) notes.push((ru ? 'Не хватило места: ' : 'No room left for: ') + res.missed.map(function (m) { return m.task.title + ' (' + hours(m.blocks * WEEK.BLOCK, lang) + ')'; }).join(', ') +
        (ru ? '. Помогут более длинные часы или другой срок.' : '. Longer study hours or a later deadline would help.'));
      if (res.later.length) notes.push((ru ? 'Сдавать больше чем через две недели, пока не трогаю: ' : 'Due in more than two weeks, so I left it for later: ') + res.later.map(function (x) { return x.title; }).join(', ') + '.');
      if (!res.blocks.length) {
        draft = null;
        say(notes.length ? notes.join('\n') : ru ? 'Планировать пока нечего. Напиши, что задали, например «реферат в пятницу».' : 'There is nothing to plan yet. Tell me what you have, for example “history essay on Friday”.');
        return;
      }
      var load = {}; res.blocks.forEach(function (b) { load[b.date] = (load[b.date] || 0) + b.mins; });
      var top = Object.keys(load).sort(function (a, b) { return load[b] - load[a] || a.localeCompare(b); })[0], total = res.blocks.length * WEEK.BLOCK;
      draft = { kind: 'plan', blocks: res.blocks, lang: lang };
      say((ru ? 'Вот черновик: ' + hours(total, lang) + ' учебы, дней: ' + Object.keys(load).length + '. Больше всего ' + onDay(top, lang) + ', ' + hours(load[top], lang) + '.'
        : 'Here is a draft: ' + hours(total, lang) + ' of study over ' + plural(Object.keys(load).length, 'day', 'days') + '. The most is ' + onDay(top, lang) + ', ' + hours(load[top], lang) + '.') +
        (notes.length ? '\n' + notes.join('\n') : ''), { draft: draft, lang: lang });

    } else if (intent === 'agenda' || intent === 'free') {
      var open = state.tasks.filter(function (x) { return !x.done; }).sort(byDue), blocks = liveBlocks(), hit = WEEK.findTasks(when.title, open);
      if (intent === 'agenda' && !when.date && hit.length === 1) {
        t = hit[0];
        say(t.date ? t.title + ': ' + (ru ? 'срок ' : 'due ') + onDay(t.date, lang) + (t.time ? (ru ? ' в ' : ' at ') + t.time : '') + '.' : ru ? 'У задачи «' + t.title + '» нет срока.' : '“' + t.title + '” has no due date.');
      } else if (when.date) {
        var due = open.filter(function (x) { return x.date === when.date; }), mine = blocks.filter(function (b) { return b.date === when.date; });
        var rows = due.map(function (x) { return (x.time ? x.time + ' ' : '') + x.title + (x.cat === 'activity' ? '' : ru ? ' (сдать)' : ' (due)'); })
          .concat(mine.map(function (b) { return b.start + ' ' + taskById(b.taskId).title + (ru ? ' (занятие)' : ' (study block)'); }));
        var name = onDay(when.date, lang); name = name.charAt(0).toUpperCase() + name.slice(1);
        say(rows.length ? name + ':' : name + (ru ? ' ничего нет, день свободный.' : ': nothing on your list, so you’re free.'), { rows: rows });
      } else if (intent === 'free') {
        var days = nextDays(blocks), free = days.filter(function (d) { return !d.mins && !d.due; });
        var busy = days.slice().sort(function (a, b) { return b.mins - a.mins || b.due - a.due; })[0];
        say((free.length ? (ru ? 'Свободно: ' : 'Free: ') + free.map(function (d) { return onDay(d.date, lang).replace(/^on /, ''); }).join(', ') + '.' : ru ? 'Полностью свободных дней на неделе нет.' : 'No day this week is completely free.') +
          (busy.mins || busy.due ? (ru ? ' Больше всего дел ' : ' The fullest is ') + onDay(busy.date, lang).replace(/^on /, '') + '.' : ''));
      } else {
        var end = plusDays(7), soon = open.filter(function (x) { return x.date && x.date <= end; }), more = open.length - soon.length;
        say(soon.length ? (ru ? 'На ближайшие 7 дней:' : 'In the next 7 days:') : ru ? 'На ближайшие 7 дней сроков нет.' : 'Nothing is due in the next 7 days.', {
          rows: soon.map(function (x) { return x.title + ', ' + onDay(x.date, lang) + (dueAt(x) < now ? (ru ? ' (просрочено)' : ' (overdue)') : ''); })
            .concat(more ? [ru ? 'Позже или без срока: ' + more : plural(more, 'more task', 'more tasks') + ' later or without a date'] : []),
          chips: soon.length ? [starters(lang)[0]] : null
        });
      }

    } else if (intent === 'next') {
      var todo = state.tasks.filter(function (x) { return !x.done && x.cat !== 'activity' && !x.split; }).sort(byDue);
      if (!todo.length) { say(ru ? 'Сейчас делать нечего, список пуст.' : 'Nothing to do right now, your list is clear.'); return; }
      t = todo[0];
      var why = !t.date ? (ru ? 'Сроков ни у чего нет, так что начни с любой.' : 'Nothing has a deadline, so any task is a fine start.')
        : dueAt(t) < now ? (ru ? 'Срок уже прошёл, ' : 'It’s already overdue, ') + (ru ? 'лучше закрыть её первой.' : 'so clear it first.')
        : (ru ? 'У неё самый близкий срок: ' : 'It has the closest deadline: ') + onDay(t.date, lang) + '.';
      say((ru ? 'Начни с «' + t.title + '». ' : 'Start with “' + t.title + '”. ') + why, { chips: [{ label: ru ? 'Включить таймер' : 'Start the timer', run: function () { act('focus', '', lang, t); } }] });

    } else if (intent === 'add') {
      var title = when.title.replace(ADD_WORDS, '').replace(/^(?:the|my)\s+/i, '').replace(/\s+(?:is due|due|on my list|to my list|в список)$/i, '').trim();
      if (!title) { waiting = { intent: 'add', lang: lang }; say(ru ? 'Что добавить? Напиши задачу и день.' : 'What should I add? Write the task and the day.'); return; }
      title = title.charAt(0).toUpperCase() + title.slice(1);
      var cat = /project|poster|проект|плакат/i.test(title) ? 'project' : /research|реферат|исследован/i.test(title) ? 'research'
        : /club|training|practice match|rehearsal|кружок|тренировк|секци|репетици/i.test(title) ? 'activity' : 'homework';
      var added = { id: uid(), title: title.slice(0, 120), cat: cat, date: when.date, time: when.time, remind: '', notes: '', done: false, doneAt: null, notified: false, created: Date.now() };
      // "Remind me" means a reminder at the due time, if that is still ahead.
      var wants = /remind|напомн/i.test(text), at = wants && when.date ? remindAt(Object.assign({}, added, { remind: '0' })) : null, note = '';
      if (at && at > now) {
        added.remind = '0';
        note = ru ? ' Напомню в ' + (when.time || '09:00') + (phone ? '.' : ', если страница будет открыта.') : ' I’ll remind you at ' + (when.time || '09:00') + (phone ? '.' : ' if this page is open.');
      } else if (wants) note = ru ? ' Для напоминания нужны день и время, которые ещё не прошли.' : ' A reminder needs a day and time that are still ahead.';
      state.tasks.push(added); save(); renderAll();
      if (phone && added.remind) phone.askNotifications(false);
      say((ru ? 'Добавил: ' : 'Added: ') + title + (when.date ? ', ' + onDay(when.date, lang) + (when.time ? (ru ? ' в ' : ' at ') + when.time : '') : ru ? ', без срока' : ', no due date') + '.' + note, { chips: [
        { label: ru ? 'Отменить' : 'Undo', run: function () { state.tasks = state.tasks.filter(function (x) { return x.id !== added.id; }); save(); renderAll(); say(ru ? 'Убрал.' : 'Removed.'); } }, starters(lang)[0]] });

    } else if (intent === 'split') {
      t = known || whichTask(text, 'split', lang, ru ? 'Какую задачу разбить?' : 'Which task should I split?');
      if (!t) return;
      if (t.split) { say(ru ? 'Эта задача уже разбита, шаги лежат в Tasks.' : 'That one is already split. Its steps are in Tasks.'); return; }
      draft = { kind: 'steps', taskId: t.id, steps: WEEK.splitTask(t, /[а-яё]/i.test(t.title) ? 'ru' : 'en', now), lang: lang };
      say(ru ? 'Можно так, сроки до сдачи:' : 'It could go like this, all before the deadline:', { draft: draft, lang: lang });

    } else if (intent === 'move') {
      t = known || whichTask(when.title, 'move', lang, ru ? 'Какую задачу перенести?' : 'Which task should I move?', text);
      if (!t) return;
      if (!when.date) { waiting = { intent: 'move', lang: lang, task: t.id }; say(ru ? 'На какой день перенести «' + t.title + '»?' : 'Which day should “' + t.title + '” move to?'); return; }
      var old = { date: t.date, time: t.time, notified: t.notified };
      t.date = when.date; if (when.time) t.time = when.time; t.notified = false;
      save(); renderAll();
      say((ru ? 'Перенёс «' + t.title + '»: ' : 'Moved “' + t.title + '”: ') + onDay(t.date, lang) + (t.time ? (ru ? ' в ' : ' at ') + t.time : '') + '.' +
        (liveBlocks().some(function (b) { return b.taskId === t.id; }) ? (ru ? ' План под новый срок лучше пересобрать.' : ' Your plan was made for the old date, so redo it.') : ''), { chips: [
        { label: ru ? 'Отменить' : 'Undo', run: function () { var x = taskById(t.id); if (x) { Object.assign(x, old); save(); renderAll(); } say(ru ? 'Вернул прежний срок.' : 'Put the old date back.'); } }, starters(lang)[0]] });

    } else if (intent === 'done') {
      t = known || whichTask(text, 'done', lang, ru ? 'Что именно готово?' : 'Which one is done?');
      if (!t) return;
      t.done = true; t.doneAt = Date.now(); save(); renderAll();
      say(ru ? 'Отметил «' + t.title + '» как готовое.' : 'Ticked off “' + t.title + '”.', { chips: [
        { label: ru ? 'Отменить' : 'Undo', run: function () { var x = taskById(t.id); if (x) { x.done = false; x.doneAt = null; save(); renderAll(); } say(ru ? 'Снова в списке.' : 'It’s back on the list.'); } }, starters(lang)[2]] });

    } else if (intent === 'focus') {
      t = known || WEEK.findTasks(text, state.tasks.filter(function (x) { return !x.done; }))[0];
      if (state.timer.running) say(ru ? 'Таймер уже идёт.' : 'The timer is already running.');
      else {
        if (state.timer.mode !== 'focus') setMode('focus');
        say((ru ? 'Запустил таймер, минут: ' : 'Timer started, minutes: ') + Math.ceil(state.timer.remainingMs / 60000) + (t ? ' (' + t.title + ')' : '') + '.');
        toggleTimer();
      }
      if (t) $('focusTask').value = t.id;
      location.hash = '#/focus';

    } else if (intent === 'clear') {
      var before = state.plan, rest = state.plan.filter(function (b) { return b.date < todayStr(); });
      draft = null;
      if (rest.length === before.length) { say(ru ? 'Плана пока нет, удалять нечего.' : 'There is no plan to clear.'); return; }
      state.plan = rest; save(); renderAll();
      say(ru ? 'План удалён. Задачи на месте.' : 'The plan is gone. Your tasks are still there.', { chips: [{ label: ru ? 'Вернуть план' : 'Bring it back', run: function () { state.plan = before; save(); renderAll(); say(ru ? 'Вернул.' : 'It’s back.'); } }] });

    } else if (intent === 'hello') {
      say(ru ? 'Привет! Чем займёмся?' : 'Hi! What are we planning?', { chips: starters(lang) });
    } else if (intent === 'thanks') {
      say(ru ? 'Пожалуйста. Я тут, если что-то поменяется.' : 'You’re welcome. Come back if something changes.');
    } else if (intent === 'help') {
      say(ru ? 'Я планирую учёбу. Напиши мне обычными словами, например:' : 'I plan your study time. Write to me in your own words, for example:', { rows: ru
        ? ['распредели мои задачи, без воскресенья', 'добавь реферат на пятницу', 'разбей плакат на шаги', 'перенеси алгебру на субботу', 'когда я свободен?']
        : ['plan my week, 2 hours a day, not on Sunday', 'add history essay friday', 'split the poster into steps', 'move algebra to saturday', 'when am I free?'], chips: starters(lang) });
    } else {
      say(ru ? 'Я умею только планировать: на вопросы по предметам не отвечаю и домашку за тебя не делаю. Зато найду для неё время.' : 'I only do planning. I can’t answer school questions or do the homework, but I can find time for it.', { chips: starters(lang) });
    }
  }

  function hear(text) {
    text = text.trim();
    if (!text) return;
    var lang = WEEK.langOf(text), guess = /^\s*(?:remind me|напомни)(?=\s)/i.test(text) ? { intent: 'add', sure: 1 } : WEEK.classify(text), w = waiting;
    chat.push({ who: 'you', text: text });
    waiting = null;
    var known = w && w.task && taskById(w.task);
    if (draft && /^(yes|yep|yeah|ok|okay|sure|use it|save it|да|ага|ок|давай|сохрани|хорошо)[.! ]*$/i.test(text)) useDraft();
    else if (w && w.intent === 'move' && known && parseQuick(text.replace(/[,!?.]$/, '')).date) act('move', text, lang, known);
    else if (w && w.intent === 'add' && (guess.sure < .9 || guess.intent === 'add')) act('add', text, lang);
    else if (w && !known && w.intent !== 'add' && WEEK.findTasks(text, state.tasks.filter(function (t) { return !t.done; })).length === 1) {
      act(w.intent, w.extra || '', lang, WEEK.findTasks(text, state.tasks.filter(function (t) { return !t.done; }))[0]);
    }
    else if (/[әғқңөұүһі]/i.test(text) && guess.sure < .8) say('I only understand English and Russian for now. / Пока понимаю только английский и русский.', { chips: starters('ru') });
    else if (guess.sure < .5) say(lang === 'ru' ? 'Не уверен, что понял. Что из этого?' : 'I’m not sure I got that. Is it one of these?', { chips: starters(lang).concat([{ label: lang === 'ru' ? 'Добавить как задачу' : 'Add it as a task', run: function () { act('add', text, lang); } }]) });
    else act(guess.intent, text, lang);
    refreshChat();
  }
  function refreshChat() {
    renderTrail(); renderChat();
    var last = $('chatLog').lastElementChild;
    if (last && !$('view-assist').hidden) {
      last = last.previousElementSibling && last.previousElementSibling.classList.contains('from-you') ? last.previousElementSibling : last;
      last.scrollIntoView({ block: 'nearest' });
      if (last.getBoundingClientRect().bottom + 200 > window.innerHeight) window.scrollBy(0, last.getBoundingClientRect().top - 90);
    }
  }

  function fillHours() {
    $('hFrom').value = state.prefs.from; $('hTo').value = state.prefs.to;
    $('hMax').value = String(state.prefs.perDay);
  }
  function setupChat() {
    WEEK.loadModel(window.WEEK_MODEL);
    $('chatForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var v = $('chatInput').value;
      $('chatInput').value = '';
      hear(v);
    });
    $('chatLog').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.chip) {
        var c = chipRuns[Number(b.dataset.chip)];
        if (!c.run) { hear(c.label); $('chatInput').focus({ preventScroll: true }); return; }
        chat.push({ who: 'you', text: c.label });
        c.run();
      } else if (b.dataset.undraft) {
        var list = draft.kind === 'plan' ? draft.blocks : draft.steps;
        list.splice(Number(b.dataset.undraft), 1);
        if (!list.length) draft = null;
      } else if (b.dataset.draft === 'use') useDraft();
      else if (b.dataset.draft === 'drop') { say(draft.lang === 'ru' ? 'Хорошо, ничего не менял.' : 'OK, nothing changed.'); draft = null; }
      refreshChat();
      if (location.hash === '#/assist') $('chatInput').focus({ preventScroll: true });
    });
    $('hoursForm').addEventListener('submit', function (e) { e.preventDefault(); });
    $('hoursForm').addEventListener('change', function () {
      var p = { from: $('hFrom').value, to: $('hTo').value, perDay: Number($('hMax').value) }, ok = goodHours(p);
      $('hoursError').hidden = ok;
      if (ok) { state.prefs = p; save(); }
    });
  }

  var cfg = window.OQUSHY_CONFIG || {};
  var configured = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  var sb = null;
  if (configured && window.supabase && window.supabase.createClient) {
    // PKCE puts the sign-in code in ?code=, which keeps the #/tasks style routes free.
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
  }
  var account = null;
  var cloudTimer = null;
  var cloudBusy = false;
  var cloudAgain = false;
  var syncState = 'idle';
  var lastSynced = 0;
  var fmtTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
  // Where the sign-in needle points for each form
  var NEEDLE = { login: -35, signup: 35, forgot: 180, reset: 0 };

  function userFrom(u) {
    var meta = (u && u.user_metadata) || {};
    var email = (u && u.email) || '';
    return { id: u.id, email: email, name: String(meta.name || '').trim() || email.split('@')[0] };
  }

  // The Android app has no address of its own, so email links lead to the website.
  var inApp = location.hostname === 'app.oqushy.local';
  function appUrl() { return inApp && cfg.siteUrl ? cfg.siteUrl : location.origin + location.pathname; }

  function scheduleCloudSave() {
    if (!sb || !account) return;
    clearTimeout(cloudTimer);
    setSync('saving');
    cloudTimer = setTimeout(pushCloud, 1200);
  }

  async function pushCloud() {
    clearTimeout(cloudTimer);
    if (!sb || !account) return true;
    if (cloudBusy) { cloudAgain = true; return false; }
    cloudBusy = true;
    setSync('saving');
    var res;
    try {
      res = await sb.from('planner_data').upsert({
        user_id: account.id, data: snapshot(), updated_at: new Date(state.savedAt || Date.now()).toISOString()
      });
    } catch (e) { res = { error: e }; }
    cloudBusy = false;
    if (res.error) { setSync(navigator.onLine === false ? 'offline' : 'error'); return false; }
    lastSynced = Date.now();
    setSync('saved');
    if (cloudAgain) { cloudAgain = false; return pushCloud(); }
    return true;
  }

  async function pullCloud() {
    setSync('saving');
    var res;
    try {
      res = await sb.from('planner_data').select('data, updated_at').eq('user_id', account.id).maybeSingle();
    } catch (e) { res = { error: e }; }
    if (res.error) {
      setSync(navigator.onLine === false ? 'offline' : 'error');
      toast('Couldn’t load your tasks from your account. Showing the copy saved on this device.');
      return;
    }
    var row = res.data;
    if (row && row.data) {
      // Changes made offline on this device are newer than the cloud copy: send them up instead.
      if (state.savedAt > (Date.parse(row.updated_at) || 0)) { await pushCloud(); return; }
      applyData(row.data);
      writeLocal();
      lastSynced = Date.now();
      setSync('saved');
      return;
    }
    // First time this account syncs: bring along tasks made on this device without an account.
    var guest = null;
    var moved = false;
    try { guest = readLocal(GUEST_KEY); } catch (e) {}
    if (!state.tasks.length && guest && Array.isArray(guest.tasks) && guest.tasks.filter(validTask).length) {
      applyData(guest);
      state.savedAt = Date.now();
      writeLocal();
      moved = true;
    }
    var ok = await pushCloud();
    if (moved && ok) {
      // Moved, not copied: a second account made on this device should not get the same tasks.
      try { localStorage.removeItem(GUEST_KEY); } catch (e) {}
      toast('Moved ' + plural(state.tasks.length, 'task', 'tasks') + ' from this device into your account.');
    } else if (moved) {
      toast('Your tasks from this device are kept here and go to your account when you’re back online.');
    }
  }

  function setSync(s) { syncState = s; renderAccount(); }

  function renderAccount() {
    $('acctSignedIn').hidden = !account;
    $('acctGuest').hidden = !!account;
    if (!account) return;
    $('acctName').textContent = account.name;
    $('acctEmail').textContent = account.email;
    $('syncState').textContent = {
      idle: 'Up to date.',
      saving: 'Saving…',
      saved: 'Saved to your account at ' + fmtTime.format(lastSynced || Date.now()) + '.',
      offline: 'Offline. Changes are kept on this device and saved to your account when you’re back online.',
      error: 'Couldn’t save to your account. Changes are kept on this device, and the next change tries again.'
    }[syncState];
  }

  function showScreen(which) {
    var inApp = which === 'app';
    $('authScreen').hidden = inApp;
    document.querySelector('header.site').hidden = !inApp;
    $('main').hidden = !inApp;
    document.body.classList.toggle('is-auth', !inApp);
    var loading = $('loading');
    if (loading) loading.remove();
  }

  function authMessage(text, kind) {
    var el = $('authMsg');
    el.textContent = text || '';
    el.className = 'auth-msg ' + (kind || 'error');
    el.hidden = !text;
  }

  function setAuthMode(mode) {
    ['login', 'signup', 'forgot', 'reset'].forEach(function (k) { $('form-' + k).hidden = k !== mode; });
    $('tabLogin').setAttribute('aria-pressed', String(mode === 'login'));
    $('tabSignup').setAttribute('aria-pressed', String(mode === 'signup'));
    $('authTabs').hidden = mode === 'reset' || mode === 'forgot';
    document.querySelector('.auth-guest').hidden = mode === 'reset';
    $('authNeedle').style.transform = 'rotate(' + NEEDLE[mode] + 'deg)';
    authMessage('');
  }

  function focusFirst(mode) {
    var f = $('form-' + mode).querySelector('input');
    if (f) f.focus();
  }

  function busy(btn, on, label) {
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = label; btn.disabled = true; }
    else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = !sb; }
  }

  function authError(err) {
    var code = err && err.code;
    var msg = (err && err.message) || '';
    var map = {
      invalid_credentials: 'Wrong email or password.',
      email_not_confirmed: 'Confirm your email first. The link is in your inbox.',
      user_already_exists: 'There is already an account with this email. Log in instead.',
      email_exists: 'There is already an account with this email. Log in instead.',
      weak_password: 'Choose a stronger password: at least 8 characters.',
      same_password: 'Use a password that is different from your old one.',
      email_address_invalid: 'Check the email address.',
      over_email_send_rate_limit: 'Too many emails were sent. Wait a few minutes and try again.',
      over_request_rate_limit: 'Too many attempts. Wait a few minutes and try again.'
    };
    if (map[code]) return map[code];
    if (/invalid login credentials/i.test(msg)) return map.invalid_credentials;
    if (/already registered/i.test(msg)) return map.user_already_exists;
    if (/failed to fetch|network/i.test(msg)) return 'Couldn’t reach the server. Check your internet connection.';
    return msg || 'Something went wrong. Try again.';
  }

  function validEmail(s) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s); }

  async function onLogin(e) {
    e.preventDefault();
    var email = $('loginEmail').value.trim();
    var pw = $('loginPassword').value;
    if (!validEmail(email)) { authMessage('Check the email address.'); $('loginEmail').focus(); return; }
    if (!pw) { authMessage('Enter your password.'); $('loginPassword').focus(); return; }
    busy($('loginBtn'), true, 'Logging in…');
    var r = await sb.auth.signInWithPassword({ email: email, password: pw });
    busy($('loginBtn'), false);
    if (r.error) { authMessage(authError(r.error)); $('loginPassword').focus(); return; }
    $('loginPassword').value = '';
    await enterAs(userFrom(r.data.user));
  }

  async function onSignup(e) {
    e.preventDefault();
    var name = $('signupName').value.trim();
    var email = $('signupEmail').value.trim();
    var pw = $('signupPassword').value;
    if (!name) { authMessage('Add your name.'); $('signupName').focus(); return; }
    if (!validEmail(email)) { authMessage('Check the email address.'); $('signupEmail').focus(); return; }
    if (pw.length < 8) { authMessage('Use at least 8 characters for the password.'); $('signupPassword').focus(); return; }
    busy($('signupBtn'), true, 'Creating account…');
    var r = await sb.auth.signUp({ email: email, password: pw, options: { data: { name: name }, emailRedirectTo: appUrl() } });
    busy($('signupBtn'), false);
    if (r.error) { authMessage(authError(r.error)); return; }
    var user = r.data && r.data.user;
    // With email confirmation on, Supabase answers an existing address with a user that has no identities.
    if (user && Array.isArray(user.identities) && user.identities.length === 0) {
      authMessage('There is already an account with this email. Log in instead.');
      return;
    }
    $('signupPassword').value = '';
    $('signupName').value = '';
    $('signupEmail').value = '';
    if (r.data.session) { await enterAs(userFrom(user)); return; }
    setAuthMode('login');
    $('loginEmail').value = email;
    authMessage('Almost done. We sent a link to ' + email + '. Open it to confirm your email, then log in here.', 'info');
  }

  async function onForgot(e) {
    e.preventDefault();
    var email = $('forgotEmail').value.trim();
    if (!validEmail(email)) { authMessage('Check the email address.'); $('forgotEmail').focus(); return; }
    busy($('forgotBtn'), true, 'Sending…');
    var r = await sb.auth.resetPasswordForEmail(email, { redirectTo: appUrl() + '?reset=1' });
    busy($('forgotBtn'), false);
    if (r.error) { authMessage(authError(r.error)); return; }
    authMessage('If there is an account for ' + email + ', a link to set a new password is on its way.', 'info');
  }

  async function onReset(e) {
    e.preventDefault();
    var pw = $('resetPassword').value;
    if (pw.length < 8) { authMessage('Use at least 8 characters for the password.'); $('resetPassword').focus(); return; }
    busy($('resetBtn'), true, 'Saving…');
    var r = await sb.auth.updateUser({ password: pw });
    busy($('resetBtn'), false);
    if (r.error) { authMessage(authError(r.error)); return; }
    $('resetPassword').value = '';
    await enterAs(userFrom(r.data.user));
    toast('Password changed.');
  }

  async function enterAs(user) {
    stopTicker();
    account = user;
    resetChat();
    storageKey = user ? GUEST_KEY + '.' + user.id : GUEST_KEY;
    storageOk = true;
    showNotice('');
    try { localStorage.setItem('oqushy.mode', user ? 'user' : 'guest'); } catch (e) {}
    load();
    syncState = 'idle';
    if (user && sb) await pullCloud();
    restoreTimer();
    applyTheme(state.theme);
    lastDay = todayStr();
    showScreen('app');
    renderNotifState();
    renderAll();
    renderAccount();
    route();
    renderTimer();
    checkReminders();
    var h = document.querySelector('.view:not([hidden]) h2');
    if (h) h.focus();
  }

  function leaveApp(mode) {
    stopTicker();
    clearTimeout(cloudTimer);
    account = null;
    if (phone) phone.clearReminders();
    resetChat();
    storageKey = GUEST_KEY;
    applyData(null);
    try { localStorage.removeItem('oqushy.mode'); } catch (e) {}
    document.title = 'Oqushy Compass | Student planner';
    // Shared computers: the next person should not see the last person's name or email.
    document.querySelectorAll('#authScreen input').forEach(function (i) { i.value = ''; });
    showScreen('auth');
    setAuthMode(mode || 'login');
    focusFirst(mode || 'login');
  }

  async function logOut() {
    if (!account || !sb) { leaveApp('login'); return; }
    var saved = syncState === 'saved' || syncState === 'idle' || await pushCloud();
    if (!saved) {
      toast('Your last changes aren’t saved to your account yet. Connect to the internet, then log out.', { sticky: true });
      return;
    }
    var key = storageKey;
    account = null;
    try { await sb.auth.signOut(); } catch (e) {}
    // The tasks stay in the account; remove the copy so the next person on this device can't see them.
    try { localStorage.removeItem(key); } catch (e) {}
    leaveApp('login');
  }

  async function deleteAccount() {
    var r;
    try { r = await sb.rpc('delete_my_account'); } catch (e) { r = { error: e }; }
    if (r.error) { toast('Couldn’t delete the account. ' + authError(r.error)); return; }
    var key = storageKey;
    account = null;
    try { await sb.auth.signOut(); } catch (e) {}
    try { localStorage.removeItem(key); } catch (e) {}
    leaveApp('login');
    authMessage('Your account and its tasks were deleted.', 'info');
  }

  function setupAuth() {
    $('tabLogin').addEventListener('click', function () { setAuthMode('login'); focusFirst('login'); });
    $('tabSignup').addEventListener('click', function () { setAuthMode('signup'); focusFirst('signup'); });
    $('forgotLink').addEventListener('click', function () {
      // A reset link only works in the browser that asked for it, so the app hands this over to the website.
      if (inApp && cfg.siteUrl) { location.href = cfg.siteUrl; return; }
      $('forgotEmail').value = $('loginEmail').value.trim();
      setAuthMode('forgot'); focusFirst('forgot');
    });
    $('backToLogin').addEventListener('click', function () { setAuthMode('login'); focusFirst('login'); });
    $('form-login').addEventListener('submit', onLogin);
    $('form-signup').addEventListener('submit', onSignup);
    $('form-forgot').addEventListener('submit', onForgot);
    $('form-reset').addEventListener('submit', onReset);
    $('guestBtn').addEventListener('click', function () { enterAs(null); });
    document.querySelectorAll('.pw-toggle').forEach(function (b) {
      b.addEventListener('click', function () {
        var input = $(b.getAttribute('aria-controls'));
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        b.textContent = show ? 'Hide' : 'Show';
        b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      });
    });
    $('logoutBtn').addEventListener('click', logOut);
    $('toSignupBtn').addEventListener('click', function () { leaveApp('signup'); });
    $('toLoginBtn').addEventListener('click', function () { leaveApp('login'); });
    $('deleteAcctBtn').addEventListener('click', function () { $('confirmDialog').showModal(); });
    $('confirmDialog').addEventListener('close', function () {
      if ($('confirmDialog').returnValue === 'delete') deleteAccount();
    });
    window.addEventListener('online', function () {
      if (account && (syncState === 'offline' || syncState === 'error')) pushCloud();
    });

    var setup = $('authSetup');
    if (!configured) {
      setup.textContent = 'Accounts aren’t connected yet: add your Supabase project to config.js (see the README). You can still use the planner on this device.';
    } else if (!sb) {
      setup.textContent = 'Couldn’t load the sign-in library. Check your internet connection and reload the page. You can still use the planner on this device.';
    }
    setup.hidden = !!sb;
    ['loginBtn', 'signupBtn', 'forgotBtn', 'resetBtn'].forEach(function (id) { $(id).disabled = !sb; });

    if (sb) {
      sb.auth.onAuthStateChange(function (event) {
        // Logged out in another tab.
        if (event === 'SIGNED_OUT' && account) leaveApp('login');
      });
    }
  }

  async function boot() {
    setupOnce();
    setupAuth();
    var params = new URLSearchParams(location.search);
    var cameFromLink = params.has('code') || params.has('reset') || params.has('error_description');
    var linkError = params.get('error_description');
    var session = null;
    if (sb) {
      try { session = (await sb.auth.getSession()).data.session; } catch (e) {}
    }
    if (cameFromLink) history.replaceState(null, '', location.pathname + location.hash);

    if (session && params.has('reset')) { showScreen('auth'); setAuthMode('reset'); focusFirst('reset'); return; }
    if (session) { await enterAs(userFrom(session.user)); return; }

    var mode = null;
    try { mode = localStorage.getItem('oqushy.mode'); } catch (e) {}
    if (mode === 'guest' && !cameFromLink) { await enterAs(null); return; }

    showScreen('auth');
    setAuthMode('login');
    if (linkError) authMessage(linkError + '. If you just confirmed your email, log in below.');
    else if (cameFromLink && sb) authMessage('That link didn’t sign you in on this device. If you just confirmed your email, log in below.', 'info');
    focusFirst('login');
  }

  // Graduation marks of a compass dial: a long mark every 30 degrees, short ones between.
  function drawGrads() {
    document.querySelectorAll('.c-grads').forEach(function (g) {
      var n = Number(g.dataset.ticks), step = 360 / n, every = Math.round(30 / step) || 1, html = '';
      // data-no-north: the small compass has a red index mark there instead
      var first = g.hasAttribute('data-no-north') ? 1 : 0;
      for (var i = first; i < n; i++) {
        var major = i % every === 0;
        html += '<line class="' + (major ? 'major' : 'minor') + '" x1="100" y1="18" x2="100" y2="' + (major ? 30 : 24) +
          '" transform="rotate(' + (i * step) + ' 100 100)"></line>';
      }
      g.innerHTML = html;
    });
  }

  function setupOnce() {
    applyTheme(readThemePref());
    drawGrads();

    // Whatever is already typed in quick add carries over into the full form.
    $('addTask').addEventListener('click', function () {
      var typed = $('qaInput').value.trim();
      openDialog(null, typed ? parseQuick(typed) : null);
      fromQuick = !!typed;
    });
    $('quickAdd').addEventListener('submit', quickAdd);
    $('qaInput').addEventListener('input', quickHint);
    $('qaInput').addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && $('qaInput').value) { e.preventDefault(); $('qaInput').value = ''; quickHint(); }
    });
    quickHint();
    $('cancelBtn').addEventListener('click', function () { $('taskDialog').close(); });
    $('deleteBtn').addEventListener('click', function () {
      var id = editingId;
      $('taskDialog').close();
      deleteTask(id);
      var heading = document.querySelector('.view:not([hidden]) h2');
      if (heading) heading.focus();
    });
    $('taskForm').addEventListener('submit', submitTask);
    $('quickDates').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      $('fDate').value = b.dataset.days === '' ? '' : plusDays(Number(b.dataset.days));
      if (b.dataset.days === '') $('fTime').value = '';
      syncQuickDates();
    });
    $('fDate').addEventListener('input', syncQuickDates);
    $('fDate').addEventListener('change', syncQuickDates);
    $('catFilter').addEventListener('change', renderTasks);

    $('taskList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-act]'); if (!b) return;
      var row = b.closest('.task'), id = row && row.dataset.id;
      if (b.dataset.act === 'edit') openDialog(state.tasks.find(function (t) { return t.id === id; }));
      else if (b.dataset.act === 'add') openDialog(null);
      else if (b.dataset.act === 'clear-filter') { $('catFilter').value = 'all'; renderTasks(); }
    });
    $('taskList').addEventListener('change', function (e) {
      if (e.target.dataset.act === 'toggle') toggleDone(e.target.closest('.task').dataset.id, e.target.checked);
    });

    $('weekGrid').addEventListener('click', function (e) {
      var drop = e.target.closest('[data-drop]');
      if (drop) { dropBlock(drop.dataset.drop); return; }
      var study = e.target.closest('[data-study]');
      if (study) { $('focusTask').value = study.dataset.study; location.hash = '#/focus'; return; }
      var item = e.target.closest('.day-item');
      if (item) { openDialog(state.tasks.find(function (t) { return t.id === item.dataset.id; })); return; }
      var add = e.target.closest('[data-add-date]');
      if (add) openDialog(null, { date: add.dataset.addDate });
    });
    $('weekGrid').addEventListener('change', function (e) {
      if (e.target.classList.contains('day-tick')) toggleDone(e.target.dataset.id, e.target.checked, true);
    });
    setupChat();
    $('weekPrev').addEventListener('click', function () { weekOffset--; renderWeek(); });
    $('weekNext').addEventListener('click', function () { weekOffset++; renderWeek(); });
    $('weekNow').addEventListener('click', function () { weekOffset = 0; renderWeek(); });

    document.querySelectorAll('.modes button').forEach(function (b) {
      b.addEventListener('click', function () { setMode(b.dataset.mode); });
    });
    $('startBtn').addEventListener('click', toggleTimer);
    $('resetBtn').addEventListener('click', function () { setMode(state.timer.mode); });
    $('lengthsForm').addEventListener('submit', saveLengths);

    $('themeSel').addEventListener('change', function () {
      state.theme = $('themeSel').value === 'system' ? null : $('themeSel').value;
      applyTheme(state.theme); save();
    });
    darkQuery.addEventListener('change', function () {
      if (state.theme !== 'light' && state.theme !== 'dark') applyTheme(null);
    });
    window.addEventListener('oqushy-notifications', renderNotifState);
    $('notifBtn').addEventListener('click', function () {
      if (phone) { phone.askNotifications(true); return; }
      if (!notifySupported()) return;
      Notification.requestPermission().then(renderNotifState, renderNotifState);
    });

    window.addEventListener('hashchange', function () {
      route();
      var name = location.hash.replace(/^#\/?/, '') || 'tasks';
      var h = $('h-' + name); if (h) h.focus();
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { checkReminders(); tick(); } });
    setInterval(function () {
      checkReminders();
      if (todayStr() !== lastDay) { lastDay = todayStr(); renderAll(); }
    }, 15000);

    if (!inApp && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }

  function readThemePref() {
    var t = null;
    try { t = localStorage.getItem('oqushy.theme'); } catch (e) {}
    return t === 'light' || t === 'dark' ? t : null;
  }

  boot();
})();
