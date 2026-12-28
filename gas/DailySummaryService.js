/**
 * MyTask V2
 * Daily Summary Service (page "สรุปงานรายวัน"). Read only.
 *   getMyTaskDailySummary      every account: own tasks only
 *   getMyTaskTeamDailySummary  Admin / Owner: every active staff member
 *
 * getMyTaskDailySummary({ date: 'yyyy-MM-dd' })   no date = the last working day · today is allowed too
 *   date      the day shown · latest: it is the last working day (or after it)
 *   prev/next the working day before / after it (next '' when there is none yet)
 *   done      my tasks finished that day (and still done)
 *   worked    not finished: my tasks I changed that day (worked: true);
 *             latest: also the ones in progress now, and the overdue ones
 *   waiting   latest: my tasks waiting now · an older day: moved to Waiting that day
 *   plan      latest only: in progress, or due / starting by today
 *
 * { span: true } instead of a date: today and the two working days before it.
 *   done      finished on any of these days, newest first (doneDay = which one)
 *   worked, waiting, plan   as they are now, and what was worked on in these days
 *   from      the first day · date = today
 *
 * A subtask counts for its main task; a subtask of someone else's task that is
 * mine is listed itself (with the name of its main task).
 */


var MYTASK_DAILY_COLUMNS_ = [
  'ID_Task', 'Parent_Task_ID', 'ID_Project',
  'Task_Name', 'Task_Name_TrTH', 'Task_Name_TrEN', 'Task_Name_TrJP',
  'Person_In_Charge', 'ID_Status', 'ID_Priority', 'Start_Date', 'Due_Date',
  'Completed_Date', 'Waiting_Reason'
];

// SQL 001 + 002, then SQL 014: left out of the read when not installed
var MYTASK_DAILY_EXTRAS_ = [
  ['Std_Minutes', 'Actual_Minutes', 'Waiting_Since', 'Waiting_Until'],
  ['Std_Minutes', 'Actual_Minutes', 'Waiting_Since'],
  []
];

var MYTASK_DAILY_MAX_BACK_ = 366;


// The working day (Monday to Friday) before (-1) or after (1) a date
function myTaskDailyWorkday_(date, step) {
  let day = date;
  do {
    day = myTaskOverviewAddDays_(day, step);
  } while ([0, 6].includes(new Date(day + 'T00:00:00Z').getUTCDay()));
  return day;
}


function myTaskDailyRows_(query) {

  for (let i = 0; i < MYTASK_DAILY_EXTRAS_.length; i++) {
    try {
      return myTaskProjectPaged_(
        'TD_Task',
        Object.assign({ order: 'ID_Task.asc' }, query, {
          select: MYTASK_DAILY_COLUMNS_.concat(MYTASK_DAILY_EXTRAS_[i]).join(',')
        }),
        function() { return true; }
      );
    } catch (error) {
      if (i === MYTASK_DAILY_EXTRAS_.length - 1 ||
          !/Supabase HTTP 400 \|/.test(String(error && error.message))) throw error;
    }
  }

  return [];

}


function myTaskDailyRowsIn_(column, ids) {

  const rows = [];

  for (let i = 0; i < ids.length; i += 100) {
    const query = {};
    query[column] = 'in.(' + ids.slice(i, i + 100).map(function(id) {
      return '"' + String(id).replace(/["\\]/g, '\\$&') + '"';
    }).join(',') + ')';
    rows.push.apply(rows, myTaskDailyRows_(query));
  }

  return rows;

}


// The day asked for, checked. '' = the last working day. null = not a valid day
function myTaskDailyDay_(options) {

  const today = myTaskDashboardToday_();

  if (options && options.span === true) {
    return {
      today: today, date: today, latest: true, span: true, prev: '', next: '',
      from: myTaskDailyWorkday_(myTaskDailyWorkday_(today, -1), -1)
    };
  }

  const last = myTaskDailyWorkday_(today, -1);
  const date = String((options && options.date) || '').trim() || last;

  if (!myTaskOverviewIsDate_(date) || date > today ||
      date < myTaskOverviewAddDays_(today, -MYTASK_DAILY_MAX_BACK_)) {
    return null;
  }

  const next = myTaskDailyWorkday_(date, 1);
  const latest = date >= last;

  return {
    today: today,
    date: date,
    latest: latest,
    prev: myTaskDailyWorkday_(date, -1),
    next: latest || next >= today ? '' : next
  };

}


// Every date shown, newest first (a weekend inside the span too: work done then is not lost)
function myTaskDailyDates_(day) {
  const dates = [day.date];
  while (day.span && dates[dates.length - 1] > day.from) {
    dates.push(myTaskOverviewAddDays_(dates[dates.length - 1], -1));
  }
  return dates;
}


// Everything read for that day. people: one person, or null = the whole team
function myTaskDailyData_(day, person) {

  const nextDay = myTaskOverviewAddDays_(day.date, 1);
  const firstDay = day.from || day.date;

  // What happened that day: the task log, and tasks with that completed date
  const reads = myTaskSupabaseParallel_([
    {
      table: 'TD_TaskLog',
      query: {
        select: 'ID_Task,ID_Staff,Action_Type,New_Status,Created_Date',
        and: '(Created_Date.gte.' + firstDay.replace(/-/g, '/') + ',Created_Date.lt.' + nextDay.replace(/-/g, '/') + ')',
        order: 'Created_Date.asc',
        limit: day.span ? 15000 : 5000
      }
    },
    {
      table: 'TD_Task',
      query: {
        select: 'ID_Task',
        and: '(Completed_Date.gte.' + firstDay + ',Completed_Date.lt.' + nextDay + ')',
        limit: day.span ? 3000 : 1000
      }
    }
  ]);

  // date → id → { doneAt, waitAt, by: [{ staff, created, at }] }
  const logs = {};
  myTaskDailyDates_(day).forEach(function(date) { logs[date] = {}; });

  myTaskParallelValue_(reads[0]).forEach(function(row) {
    const id = String(row.ID_Task || '').trim();
    const stamp = myTaskOverviewStamp_(row.Created_Date);
    const log = logs[stamp.date];
    if (!id || !log) return;
    const entry = log[id] = log[id] || { doneAt: '', waitAt: '', by: [] };
    const status = String(row.New_Status || '').trim();
    if (status === 'S04') entry.doneAt = stamp.time;
    if (status === 'S05') entry.waitAt = stamp.time || '00:00';
    entry.by.push({
      staff: row.ID_Staff,
      created: String(row.Action_Type || '').trim().toUpperCase() === 'CREATE',
      at: stamp.time
    });
  });

  const ids = {};
  Object.keys(logs).forEach(function(date) {
    Object.keys(logs[date]).forEach(function(id) { ids[id] = true; });
  });
  if (reads[1].ok) reads[1].value.forEach(function(row) { ids[String(row.ID_Task || '').trim()] = true; });
  delete ids[''];

  // The tasks of that day, and the open tasks now
  const rows = {};
  const keep = function(row) { rows[String(row.ID_Task)] = row; };

  myTaskDailyRowsIn_('ID_Task', Object.keys(ids)).forEach(keep);

  if (day.latest) {
    (person ? [person.email, person.staffId].filter(Boolean) : ['']).forEach(function(who) {
      const query = { ID_Status: 'in.(S01,S02,S05)' };
      if (who) query.Person_In_Charge = 'ilike.*' + who + '*';
      myTaskDailyRows_(query).forEach(keep);
    });
  }

  // Main tasks of the subtasks found
  const missing = {};
  Object.keys(rows).forEach(function(id) {
    const parent = String(rows[id].Parent_Task_ID || '').trim();
    if (parent && !rows[parent]) missing[parent] = true;
  });
  myTaskDailyRowsIn_('ID_Task', Object.keys(missing)).forEach(keep);

  return { logs: logs, rows: rows };

}


// The four lists of one person ({ email, staffId })
function myTaskDailyPerson_(day, data, person) {

  const rows = data.rows;
  const date = day.date;
  const latest = day.latest;
  const isToday = date === day.today && !day.span;

  const isMine = function(row) { return Boolean(row) && myTaskMatchesPerson_(row.Person_In_Charge, person); };
  const parentOf = function(row) { return String(row.Parent_Task_ID || '').trim(); };

  // What this person did to a task that day
  const did = function(id) {
    const entry = data.logs[date][id];
    if (!entry) return null;
    const own = { mine: false, created: false, at: '', doneAt: entry.doneAt, waitAt: entry.waitAt };
    entry.by.forEach(function(step) {
      if (!myTaskMatchesPerson_(step.staff, person)) return;
      if (step.created) own.created = true;
      else own.mine = true;
      own.at = step.at || own.at;
    });
    return own;
  };

  // One entry per task shown: main tasks of theirs, or their subtask of another's task
  const items = {};
  const item = function(row) {
    const id = String(row.ID_Task);
    return items[id] = items[id] || { task: row, mine: false, at: '', subsDone: [] };
  };

  Object.keys(rows).forEach(function(id) {

    const row = rows[id];
    const parent = rows[parentOf(row)];
    const inMain = Boolean(parentOf(row)) && isMine(parent);

    if (!inMain && !isMine(row)) return;

    const entry = did(id);
    const closed = myTaskOverviewStamp_(row.Completed_Date).date;

    if (inMain) {
      // A subtask inside their main task
      if (!entry && closed !== date) return;
      const main = item(parent);
      const finished = row.ID_Status === 'S04' && ((entry && entry.doneAt) || closed === date);
      if (finished) main.subsDone.push(row);
      if (finished || (entry && entry.mine)) {
        main.mine = true;
        if (entry && entry.at > main.at) main.at = entry.at;
      }
      return;
    }

    const own = item(row);
    if (parent) own.parent = parent;
    if (entry) {
      if (entry.mine || (entry.created && row.ID_Status !== 'S01')) own.mine = true;
      if (entry.at > own.at) own.at = entry.at;
      own.doneAt = entry.doneAt;
      own.waitAt = entry.waitAt;
    }
    // The task's own date wins when it was closed again on another day
    own.doneThatDay = row.ID_Status === 'S04' && (closed ? closed === date : Boolean(entry && entry.doneAt));

  });

  const result = { done: [], worked: [], waiting: [], plan: [] };

  Object.keys(items).forEach(function(id) {

    const own = items[id];
    const task = own.task;
    const status = task.ID_Status;
    const start = myTaskOverviewStamp_(task.Start_Date).date;
    const due = myTaskOverviewStamp_(task.Due_Date).date;
    const open = status === 'S01' || status === 'S02';

    if (status === 'S03' || status === 'S06') return; // on hold (old) and cancelled

    if (own.doneThatDay) result.done.push(own);
    else if (latest ? status === 'S05' : Boolean(own.waitAt)) result.waiting.push(own);
    else if (isToday && status === 'S01') {
      // Today: a task is in one list only. Not started yet, and it should be (or was changed today)
      if (own.mine || (start && start <= date) || (due && due <= date)) result.plan.push(own);
    }
    else if (own.mine ||
        (latest && status === 'S02' && (isToday || !start || start <= date)) ||
        (latest && open && due && due < day.today)) result.worked.push(own);

    if (latest && !isToday && (status === 'S02' ||
        (status === 'S01' && ((start && start <= day.today) || (due && due <= day.today))))) {
      result.plan.push(own);
    }

  });

  const dueOf = function(own) { return myTaskOverviewStamp_(own.task.Due_Date).date || '9999'; };
  const byDue = function(a, b) { return dueOf(a).localeCompare(dueOf(b)); };

  result.done.sort(function(a, b) { return String(a.doneAt || '99').localeCompare(String(b.doneAt || '99')); });
  // Worked on that day first, then the most overdue
  result.worked.sort(function(a, b) { return (b.mine ? 1 : 0) - (a.mine ? 1 : 0) || byDue(a, b); });
  result.waiting.sort(byDue);
  result.plan.sort(byDue);

  // Did this person do anything that day?
  result.active = result.done.length > 0 ||
    Object.keys(items).some(function(id) { return items[id].mine; });

  return result;

}


// One day, or the span put together
function myTaskDailyLists_(day, data, person) {

  const result = myTaskDailyPerson_(day, data, person);

  if (!day.span) return result;

  const shown = {};
  ['done', 'worked', 'waiting'].forEach(function(key) {
    result[key].forEach(function(own) {
      shown[own.task.ID_Task] = own;
      if (key === 'done') own.doneDay = day.date;
    });
  });

  myTaskDailyDates_(day).slice(1).forEach(function(date) {
    const older = myTaskDailyPerson_({ today: day.today, date: date, latest: false }, data, person);
    if (older.active) result.active = true;
    older.done.forEach(function(own) {
      if (shown[own.task.ID_Task]) return;
      own.doneDay = date;
      shown[own.task.ID_Task] = own;
      result.done.push(own);
    });
    older.worked.concat(older.waiting).forEach(function(own) {
      const known = shown[own.task.ID_Task];
      if (known) {
        known.mine = true;
      } else if (own.task.ID_Status !== 'S04') {
        shown[own.task.ID_Task] = own;
        result.worked.push(own);
      }
    });
  });

  return result;

}


// Subtask counts ("3/5") and project names of what is shown; then the answer's form
function myTaskDailyViews_(results) {

  const keys = ['done', 'worked', 'waiting', 'plan'];
  const shown = {};
  const subs = {};
  const projectIds = {};

  results.forEach(function(result) {
    keys.forEach(function(key) {
      result[key].forEach(function(own) {
        shown[own.task.ID_Task] = true;
        const project = String(own.task.ID_Project || '').trim();
        if (project) projectIds[project] = true;
      });
    });
  });

  myTaskDailyRowsIn_('Parent_Task_ID', Object.keys(shown)).forEach(function(row) {
    const parent = String(row.Parent_Task_ID || '').trim();
    if (!shown[parent] || row.ID_Status === 'S06') return;
    const count = subs[parent] = subs[parent] || { done: 0, total: 0 };
    count.total++;
    if (row.ID_Status === 'S04') count.done++;
  });

  const projects = {};
  const projectList = Object.keys(projectIds);

  for (let i = 0; i < projectList.length; i += 100) {
    myTaskSupabaseGet_('TD_Project', {
      select: 'ID_Project,Project_Name,Project_Name_TrTH,Project_Name_TrEN,Project_Name_TrJP',
      ID_Project: 'in.(' + projectList.slice(i, i + 100).map(function(id) { return '"' + id.replace(/["\\]/g, '\\$&') + '"'; }).join(',') + ')',
      limit: 200
    }, true).forEach(function(row) { projects[row.ID_Project] = row; });
  }

  // Pictures of the tasks shown (SQL 020)
  const photos = myTaskPhotosOf_(Object.keys(shown));

  return results.map(function(result) {
    const view = { active: result.active };
    keys.forEach(function(key) {
      view[key] = result[key].map(function(own) {
        return {
          task: own.task,
          parent: own.parent || null,
          worked: own.mine === true,
          at: own.at || '',
          doneAt: own.doneAt || '',
          doneDay: own.doneDay || '',
          subsDone: own.subsDone,
          subs: subs[own.task.ID_Task] || null,
          photos: photos[own.task.ID_Task] || [],
          project: projects[String(own.task.ID_Project || '').trim()] || null
        };
      });
    });
    return view;
  });

}


function getMyTaskDailySummary(options) {

  const user = requireMyTaskUser_();
  const day = myTaskDailyDay_(options);

  if (!day) return { success: false, error: 'INVALID_DATE' };

  const data = myTaskDailyData_(day, user);

  return Object.assign(
    { success: true },
    day,
    myTaskDailyViews_([myTaskDailyLists_(day, data, user)])[0]
  );

}


// Admin / Owner: { …day, people: [{ staffId, email, jobTitle, active, done, worked, waiting, plan }] }
function getMyTaskTeamDailySummary(options) {

  const user = requireMyTaskUser_();

  if (!myTaskCanAccessAll_(user)) return { success: false, error: 'ACCESS_DENIED' };

  const day = myTaskDailyDay_(options);

  if (!day) return { success: false, error: 'INVALID_DATE' };

  const staff = myTaskSupabaseGet_('MD_Staff', {
    select: 'ID_Staff,NickName,Email,JobTitle,Status',
    order: 'NickName.asc',
    limit: 1000
  }, true).filter(function(row) {
    return String(row.Status || '').trim().toLowerCase() === 'available' &&
      String(row.Email || '').trim() && String(row.ID_Staff || '').trim();
  }).map(function(row) {
    return {
      staffId: String(row.ID_Staff || '').trim(),
      email: String(row.Email || '').trim().toLowerCase(),
      jobTitle: String(row.JobTitle || '').trim(),
      role: 'Staff'  // only for matching names (myTaskMatchesPerson_)
    };
  });

  const data = myTaskDailyData_(day, null);

  const views = myTaskDailyViews_(staff.map(function(person) {
    return myTaskDailyLists_(day, data, person);
  }));

  return Object.assign({ success: true }, day, {
    people: staff.map(function(person, index) { return Object.assign({ staffId: person.staffId, email: person.email, jobTitle: person.jobTitle }, views[index]); })
  });

}
