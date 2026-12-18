/**
 * MyTask V2
 * Team Overview Service (leaders: Owner and Admin)
 * Read only. Main tasks only (subtasks are checklists inside their main task),
 * cancelled tasks left out.
 *
 * getMyTaskTeamOverview({ period: 'today' | 'week' | 'month' })
 *   open      main tasks not done yet (Not started, In progress, On hold, Waiting)
 *   done      main tasks finished in the chart range and the one before it,
 *             each with closedDate (yyyy-MM-dd) and closedTime (HH:mm, '' if unknown)
 *   dueMoved  how many times a due date was changed in the chart range
 *   projects  open projects with their progress (SQL 006), at most 200
 */


var MYTASK_OVERVIEW_OPEN_ = ['S01', 'S02', 'S03', 'S05'];

var MYTASK_OVERVIEW_COLUMNS_ = [
  'ID_Task', 'Parent_Task_ID', 'ID_Project',
  'Task_Name', 'Task_Name_TrTH', 'Task_Name_TrEN', 'Task_Name_TrJP',
  'Person_In_Charge', 'ID_Status', 'Start_Date', 'Due_Date', 'Completed_Date',
  'Waiting_Reason'
];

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

// Today: the summary is today, the chart is this week (Mon–Sun) against last week.
// This week: both are this week. This month: both are this month, against last month.
function myTaskOverviewRange_(period, today) {

  const kind = ['today', 'week', 'month'].includes(period) ? period : 'today';

  const weekday = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7; // Monday = 0
  const monday = myTaskOverviewAddDays_(today, -weekday);

  if (kind === 'month') {
    const first = today.slice(0, 8) + '01';
    const prevLast = myTaskOverviewAddDays_(first, -1);
    return {
      period: kind, today: today,
      start: first, end: today,
      chart: 'month',
      chartStart: first, chartEnd: myTaskOverviewAddDays_(
        myTaskOverviewAddDays_(first, 32).slice(0, 8) + '01', -1),
      prevStart: prevLast.slice(0, 8) + '01', prevEnd: prevLast
    };
  }

  return {
    period: kind, today: today,
    start: kind === 'today' ? today : monday, end: today,
    chart: 'week',
    chartStart: monday, chartEnd: myTaskOverviewAddDays_(monday, 6),
    prevStart: myTaskOverviewAddDays_(monday, -7), prevEnd: myTaskOverviewAddDays_(monday, -1)
  };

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
  const range = myTaskOverviewRange_(options && options.period, today);
  const from = range.prevStart;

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
        ID_Status: 'in.(' + MYTASK_OVERVIEW_OPEN_.join(',') + ')',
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

  // Due date changes in the chart range (this week / this month)
  let dueMoved = 0;

  if (reads[3].ok) {
    reads[3].value.forEach(function(row) {
      const stamp = myTaskOverviewStamp_(row.Created_Date);
      if (stamp.date >= range.chartStart && stamp.date <= today) dueMoved++;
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

  check('stamp with time', myTaskOverviewStamp_('2026/12/16 09:40:12').time === '09:40');
  check('stamp date only', myTaskOverviewStamp_('2026-12-16').date === '2026-12-16');

}
