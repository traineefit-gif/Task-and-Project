/**
 * MyTask V2
 * Team Overview Service (leaders: Owner and Admin)
 * Read only. Main tasks only (subtasks are checklists inside their main task),
 * cancelled and old "On hold" tasks left out.
 *
 * getMyTaskTeamOverview({ period: 'today' | 'week' | 'month' | 'custom',
 *                         offset: 0 (now), -1 (the one before), …,
 *                         from, to: 'yyyy-MM-dd' (custom only, at most 366 days) })
 *   range     the period shown, the period it is compared with, the chart range
 *   open      main tasks not done yet (Not started, In progress, Waiting)
 *   done      main tasks finished from the earliest compared day up to today,
 *             each with closedDate (yyyy-MM-dd) and closedTime (HH:mm, '' if unknown)
 *   dueMoved  how many times a due date was changed in the chart range
 *   projects  open projects with their progress (SQL 006), at most 200
 */


var MYTASK_OVERVIEW_OPEN_ = ['S01', 'S02', 'S05'];
var MYTASK_OVERVIEW_OPEN_PROJECTS_ = ['S01', 'S02', 'S03', 'S05'];

var MYTASK_OVERVIEW_COLUMNS_ = [
  'ID_Task', 'Parent_Task_ID', 'ID_Project',
  'Task_Name', 'Task_Name_TrTH', 'Task_Name_TrEN', 'Task_Name_TrJP',
  'Person_In_Charge', 'ID_Status', 'Start_Date', 'Due_Date', 'Completed_Date',
  'Waiting_Reason', 'Created_Date'
];

var MYTASK_OVERVIEW_MAX_DAYS_ = 366;   // a chosen range (from – to)
var MYTASK_OVERVIEW_MAX_BACK_ = 520;   // steps back (◀)

// After SQL 001 + 002 (standard time, actual time, waiting since)
var MYTASK_OVERVIEW_EXTRA_COLUMNS_ = ['Std_Minutes', 'Actual_Minutes', 'Waiting_Since'];


// ==========================================
// 1. DATES
// ==========================================

function myTaskOverviewAddDays_(date, days) {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function myTaskOverviewIsDate_(value) {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(text + 'T00:00:00Z');
  return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function myTaskOverviewDayCount_(from, to) {
  return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000) + 1;
}

// First day of the month that is `months` away from the month of `date`
function myTaskOverviewMonthStart_(date, months) {
  const value = new Date(date.slice(0, 8) + '01T00:00:00Z');
  value.setUTCMonth(value.getUTCMonth() + months, 1);
  return value.toISOString().slice(0, 10);
}

// The period shown and what it is compared with.
//   today   one day (offset -1 = yesterday …); chart: its week (Mon–Sun) against the week before
//   week    Mon–Sun; month: the calendar month; both charted against the one before
//   custom  from – to (at most 366 days, never after today), compared with the same
//           number of days just before it; chart per day (≤ 31 days), per week (≤ 92) or per month
// start – end         shown (end is never after today)
// cmpStart – cmpEnd   compared with (the numbers on the coloured boxes)
// chartStart – chartEnd, chart   the results chart; prevStart – prevEnd: the chart's period before
function myTaskOverviewRange_(period, today, options) {

  const opts = options || {};
  const kind = ['today', 'week', 'month', 'custom'].includes(period) ? period : 'today';
  let offset = Math.trunc(Number(opts.offset) || 0);
  if (!(offset < 0)) offset = 0;
  offset = Math.max(-MYTASK_OVERVIEW_MAX_BACK_, offset);

  const earlier = function(a, b) { return a < b ? a : b; };
  const done = function(range) {
    return Object.assign({ period: kind, offset: kind === 'custom' ? 0 : offset, today: today }, range, {
      current: range.end === today
    });
  };

  if (kind === 'custom') {
    const from = String(opts.from || '').trim();
    let to = String(opts.to || '').trim();
    if (!myTaskOverviewIsDate_(from) || !myTaskOverviewIsDate_(to)) throw new Error('INVALID_RANGE');
    if (to > today) to = today;
    if (from > to) throw new Error('INVALID_RANGE');
    const days = myTaskOverviewDayCount_(from, to);
    if (days > MYTASK_OVERVIEW_MAX_DAYS_) throw new Error('RANGE_TOO_LONG');
    const cmpStart = myTaskOverviewAddDays_(from, -days);
    const cmpEnd = myTaskOverviewAddDays_(from, -1);
    return done({
      start: from, end: to, days: days,
      cmpStart: cmpStart, cmpEnd: cmpEnd,
      chart: days <= 31 ? 'days' : days <= 92 ? 'weeks' : 'months',
      chartStart: from, chartEnd: to,
      prevStart: cmpStart, prevEnd: cmpEnd
    });
  }

  if (kind === 'month') {
    const first = myTaskOverviewMonthStart_(today, offset);
    const last = myTaskOverviewAddDays_(myTaskOverviewMonthStart_(first, 1), -1);
    const prevFirst = myTaskOverviewMonthStart_(first, -1);
    const prevLast = myTaskOverviewAddDays_(first, -1);
    return done({
      start: first, end: earlier(last, today),
      cmpStart: prevFirst, cmpEnd: prevLast,
      chart: 'month', chartStart: first, chartEnd: last,
      prevStart: prevFirst, prevEnd: prevLast
    });
  }

  const day = myTaskOverviewAddDays_(today, offset * (kind === 'week' ? 7 : 1));
  const weekday = (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7; // Monday = 0
  const monday = myTaskOverviewAddDays_(day, -weekday);
  const week = {
    chart: 'week',
    chartStart: monday, chartEnd: myTaskOverviewAddDays_(monday, 6),
    prevStart: myTaskOverviewAddDays_(monday, -7), prevEnd: myTaskOverviewAddDays_(monday, -1)
  };

  if (kind === 'week') {
    return done(Object.assign(week, {
      start: monday, end: earlier(week.chartEnd, today),
      cmpStart: week.prevStart, cmpEnd: week.prevEnd
    }));
  }

  return done(Object.assign(week, {
    start: day, end: day,
    cmpStart: myTaskOverviewAddDays_(day, -1), cmpEnd: myTaskOverviewAddDays_(day, -1)
  }));

}

// "2026/12/16 09:40:12", "2026-12-16", "16/12/2026" → { date: '2026-12-16', time: '09:40' }
function myTaskOverviewStamp_(value) {

  const text = String(value || '').trim();

  const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);

  if (iso) {
    let year = Number(iso[1]);
    if (year >= 2400 && year <= 2699) year -= 543;
    return {
      date: year + '-' + ('0' + iso[2]).slice(-2) + '-' + ('0' + iso[3]).slice(-2),
      time: iso[4] ? ('0' + iso[4]).slice(-2) + ':' + iso[5] : ''
    };
  }

  const date = myTaskDashboardDate_(text.split(' ')[0]);

  return { date: date || '', time: '' };

}


// ==========================================
// 2. READS
// ==========================================

function myTaskOverviewIsMain_(task) {
  return !String((task && task.Parent_Task_ID) || '').trim();
}

// Task rows, with the extra columns when SQL 001/002 are installed
function myTaskOverviewTaskRows_(query, firstRows) {

  const read = function(columns, first) {
    return myTaskProjectPaged_(
      'TD_Task',
      Object.assign({}, query, { select: columns.join(',') }),
      myTaskOverviewIsMain_,
      first
    );
  };

  try {
    return read(MYTASK_OVERVIEW_COLUMNS_.concat(MYTASK_OVERVIEW_EXTRA_COLUMNS_), firstRows);
  } catch (error) {
    if (!/Supabase HTTP 400 \|/.test(String(error && error.message))) throw error;
    return read(MYTASK_OVERVIEW_COLUMNS_, undefined);
  }

}

function myTaskOverviewTasksById_(ids) {

  const rows = [];

  for (let i = 0; i < ids.length; i += 100) {

    const list = ids.slice(i, i + 100).map(function(id) {
      return '"' + String(id).replace(/["\\]/g, '\\$&') + '"';
    }).join(',');

    rows.push.apply(rows, myTaskOverviewTaskRows_({
      ID_Task: 'in.(' + list + ')',
      order: 'ID_Task.asc'
    }));

  }

  return rows;

}


// ==========================================
// 3. TEAM OVERVIEW
// ==========================================

function getMyTaskTeamOverview(options) {

  const user = requireMyTaskUser_();

  if (!myTaskCanAccessAll_(user)) {
    return { success: false, error: 'ACCESS_DENIED' };
  }

  const today = myTaskDashboardToday_();
  let range;
  try {
    range = myTaskOverviewRange_(options && options.period, today, options);
  } catch (error) {
    const code = String(error && error.message);
    if (code === 'INVALID_RANGE' || code === 'RANGE_TOO_LONG') return { success: false, error: code };
    throw error;
  }
  // Finished tasks are read from the earliest compared day up to today: a task
  // finished after the shown period still counts as late at its end
  const from = range.cmpStart < range.prevStart ? range.cmpStart : range.prevStart;

  const openQuery = {
    ID_Status: 'in.(' + MYTASK_OVERVIEW_OPEN_.join(',') + ')',
    order: 'ID_Task.asc'
  };

  // Finished tasks: by their "→ Done" log rows (time of day) and by Completed_Date.
  // Dates in the database are text: the filters only narrow the read,
  // the exact dates are checked below.
  const reads = myTaskSupabaseParallel_([
    {
      table: 'TD_Task',
      query: myTaskProjectFirstPage_(Object.assign({}, openQuery, {
        select: MYTASK_OVERVIEW_COLUMNS_.concat(MYTASK_OVERVIEW_EXTRA_COLUMNS_).join(',')
      }))
    },
    {
      table: 'TD_TaskLog',
      query: {
        select: 'ID_Task,Created_Date',
        New_Status: 'eq.S04',
        Created_Date: 'gte.' + from.replace(/-/g, '/'),
        order: 'Created_Date.asc',
        limit: 5000
      }
    },
    {
      table: 'TD_Task',
      query: {
        select: 'ID_Task',
        ID_Status: 'eq.S04',
        Completed_Date: 'gte.' + from,
        order: 'ID_Task.asc',
        limit: 5000
      }
    },
    {
      table: 'TD_TaskLog',
      query: {
        select: 'ID_Task,Created_Date,Log_Text',
        Created_Date: 'gte.' + range.chartStart.replace(/-/g, '/'),
        Log_Text: 'ilike.*Due_Date*',
        limit: 5000
      }
    },
    {
      table: 'TD_Project',
      query: {
        select: 'ID_Project,Project_Name,Project_Name_TrTH,Project_Name_TrEN,Project_Name_TrJP,ID_Status,Due_Date',
        ID_Status: 'in.(' + MYTASK_OVERVIEW_OPEN_PROJECTS_.join(',') + ')',
        order: 'ID_Project.asc',
        limit: 1000
      }
    }
  ]);

  // Open main tasks
  const open = reads[0].ok
    ? myTaskOverviewTaskRows_(openQuery, reads[0].value)
    : myTaskOverviewTaskRows_(openQuery);

  // When each task was closed (the last "→ Done" log row)
  const closed = {};

  if (reads[1].ok) {
    reads[1].value.forEach(function(row) {
      const id = String(row.ID_Task || '').trim();
      const stamp = myTaskOverviewStamp_(row.Created_Date);
      if (!id || !stamp.date) return;
      if (!closed[id] || closed[id].date + closed[id].time <= stamp.date + stamp.time) closed[id] = stamp;
    });
  }

  const doneIds = Object.keys(closed);
  const seenIds = {};
  doneIds.forEach(function(id) { seenIds[id] = true; });

  if (reads[2].ok) {
    reads[2].value.forEach(function(row) {
      const id = String(row.ID_Task || '').trim();
      if (id && !seenIds[id]) { seenIds[id] = true; doneIds.push(id); }
    });
  }

  const done = [];

  myTaskOverviewTasksById_(doneIds).forEach(function(task) {

    if (task.ID_Status !== 'S04') return; // opened again since

    const fromLog = closed[task.ID_Task];
    const fromTask = myTaskOverviewStamp_(task.Completed_Date);
    // The task's own date wins when the log row is from an older close
    const date = fromTask.date && (!fromLog || fromTask.date > fromLog.date) ? fromTask.date : (fromLog ? fromLog.date : '');

    if (!date || date < from || date > today) return;

    task.closedDate = date;
    task.closedTime = fromLog && fromLog.date === date ? fromLog.time : '';
    done.push(task);

  });

  // Due date changes in the chart range
  let dueMoved = 0;
  const chartLast = range.chartEnd < today ? range.chartEnd : today;

  if (reads[3].ok) {
    reads[3].value.forEach(function(row) {
      const stamp = myTaskOverviewStamp_(row.Created_Date);
      if (stamp.date >= range.chartStart && stamp.date <= chartLast) dueMoved++;
    });
  }

  // Open projects and their progress (SQL 006; empty when not installed)
  // Projects in the trash are left out (SQL 013)
  const trash = myTaskProjectTrashSet_();
  const projects = (reads[4].ok ? reads[4].value : []).filter(function(project) {
    return !trash[String(project.ID_Project || '').trim()];
  });
  const progress = projects.length ? myTaskProjectProgress_(projects) : {};

  return {
    success: true,
    range: range,
    open: open,
    done: done,
    dueMoved: reads[3].ok ? dueMoved : null,
    projects: projects.map(function(project) {
      return Object.assign({}, project, {
        progress: progress && progress[project.ID_Project] ? progress[project.ID_Project] : null
      });
    }),
    progressAvailable: Boolean(progress)
  };

}


// ==========================================
// 4. TEST (Apps Script editor)
// ==========================================

function testMyTaskTeamOverviewRange() {

  const check = function(name, ok) {
    Logger.log((ok ? 'PASS ' : 'FAIL ') + name);
    if (!ok) throw new Error('FAIL ' + name);
  };

  const day = myTaskOverviewRange_('today', '2026-12-16');
  check('today: start = end = today', day.start === '2026-12-16' && day.end === '2026-12-16');
  check('today: chart is this week', day.chartStart === '2026-12-14' && day.chartEnd === '2026-12-20');
  check('today: last week', day.prevStart === '2026-12-07' && day.prevEnd === '2026-12-13');

  const week = myTaskOverviewRange_('week', '2026-12-14');
  check('week starting on Monday', week.start === '2026-12-14');

  const sunday = myTaskOverviewRange_('week', '2026-12-20');
  check('Sunday belongs to the week before it', sunday.start === '2026-12-14');

  const month = myTaskOverviewRange_('month', '2026-03-10');
  check('month', month.start === '2026-03-01' && month.chartEnd === '2026-03-31');
  check('last month', month.prevStart === '2026-02-01' && month.prevEnd === '2026-02-28');

  const back = myTaskOverviewRange_('week', '2026-12-21', { offset: -1 });
  check('last week', back.start === '2026-12-14' && back.end === '2026-12-20' && back.cmpStart === '2026-12-07' && !back.current);

  const yesterday = myTaskOverviewRange_('today', '2026-12-21', { offset: -1 });
  check('yesterday', yesterday.start === '2026-12-20' && yesterday.cmpStart === '2026-12-19' && yesterday.chartStart === '2026-12-14');

  const january = myTaskOverviewRange_('month', '2026-03-31', { offset: -2 });
  check('two months back', january.start === '2026-01-01' && january.end === '2026-01-31' && january.cmpStart === '2025-12-01');

  const pick = myTaskOverviewRange_('custom', '2026-12-21', { from: '2026-12-01', to: '2026-12-31' });
  check('custom: to after today becomes today', pick.end === '2026-12-21' && pick.days === 21 && pick.cmpStart === '2026-11-10' && pick.chart === 'days');

  let refused = '';
  try { myTaskOverviewRange_('custom', '2026-12-21', { from: '2025-01-01', to: '2026-12-21' }); } catch (error) { refused = error.message; }
  check('custom: longer than 366 days refused', refused === 'RANGE_TOO_LONG');

  check('stamp with time', myTaskOverviewStamp_('2026/12/16 09:40:12').time === '09:40');
  check('stamp date only', myTaskOverviewStamp_('2026-12-16').date === '2026-12-16');

}
