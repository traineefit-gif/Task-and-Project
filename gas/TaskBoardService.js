/**
 * MyTask V2 - Task Board Service
 * Version: 1.0.0
 *
 * Kanban & Today Bulk API
 */

function getMyTaskBoard(options) {

  const result = myTaskBoardCore_(options);

  // Projects in the trash among these tasks (the page marks them, SQL 013)
  if (result && Array.isArray(result.tasks)) {
    result.projectTrash = myTaskProjectTrashFor_(result.tasks);
  }

  return result;

}

function myTaskBoardCore_(options) {

  const user = requireMyTaskUser_();

  const config = myTaskTaskOptions_(
    options,
    user
  );

  // Speed: the Team page and the late / waiting list (Admin, Owner) only need the
  // tasks that are still open and the ones finished today, not every task ever made
  //
  // Kanban of Admin / Owner: the same, but "Done" holds the tasks finished in the last
  // 7, 30 or 60 days (doneDays), so the page does not load every task ever finished.
  // The priority filter is applied here too; a search still reads everything.
  if (options && options.openOnly === true && config.scope === 'all' &&
      !config.status && !config.search && myTaskCanAccessAll_(user)) {
    return myTaskOpenBoard_(user, config, options.withExtras === true, myTaskDoneDays_(options.doneDays));
  }

  // Speed (Design C): standard / actual time, waiting since in the same answer
  if (options && options.withExtras === true) {

    // SQL 003: board + extras in one database call
    const combined = myTaskFetchBoardWithExtras_(user, config);

    if (combined) {
      return myTaskBoardAddSubtasks_(combined);
    }

  }

  const result = myTaskFetchBoardRows_(
    user,
    config
  );

  if (options && options.withExtras === true) {
    result.extras = myTaskBoardExtras_(user, result.tasks);
  }

  return myTaskBoardAddSubtasks_(result);

}


// Everyone's open tasks (Not started, In progress, On hold, Waiting) and the tasks
// finished today, read straight from TD_Task. Same answer shape as the board.
const MYTASK_OPEN_BOARD_COLUMNS = [
  'ID_Task', 'Parent_Task_ID', 'ID_Project',
  'Task_Name', 'Task_Name_TrTH', 'Task_Name_TrEN', 'Task_Name_TrJP',
  'Person_In_Charge', 'Related_Person_In_Charge', 'Type_Task_Category',
  'ID_Status', 'ID_Priority', 'Waiting_Reason',
  'Start_Date', 'Due_Date', 'Completed_Date'
].join(',');

// 7, 30 or 60; anything else = 1 (today only, as the Team page uses it)
function myTaskDoneDays_(value) {
  const days = Number(value);
  return [7, 30, 60].includes(days) ? days : 1;
}

// PostgREST "or" filter: Completed_Date within the last `days` days (today included).
// Completed_Date is text: 2026-12-17, 2026/12/17 or 17/12/2026 (a time may follow).
// The two year-first forms sort like dates, so "from that day on" is one comparison
// (only rows written in that form); day-first dates are listed day by day.
function myTaskDoneSinceFilter_(today, days) {

  if (days <= 1) {
    const parts = today.split('-');
    return '(' + [
      'Completed_Date.like.' + today + '*',
      'Completed_Date.like.' + parts.join('/') + '*',
      'Completed_Date.like.' + parts[2] + '/' + parts[1] + '/' + parts[0] + '*'
    ].join(',') + ')';
  }

  const from = myTaskOverviewAddDays_(today, -(days - 1));
  const clauses = [
    'and(Completed_Date.gte.' + from + ',Completed_Date.like.____-__-__*)',
    'and(Completed_Date.gte.' + from.replace(/-/g, '/') + ',Completed_Date.like.____/__/__*)'
  ];

  for (let i = 0; i < days; i++) {
    const parts = myTaskOverviewAddDays_(from, i).split('-');
    clauses.push('Completed_Date.like.' + parts[2] + '/' + parts[1] + '/' + parts[0] + '*');
  }

  return '(' + clauses.join(',') + ')';

}

function myTaskOpenBoard_(user, config, withExtras, doneDays) {

  const today = myTaskDashboardToday_();                  // yyyy-MM-dd
  const days = myTaskDoneDays_(doneDays);

  const openQuery = { select: MYTASK_OPEN_BOARD_COLUMNS, ID_Status: 'in.(S01,S02,S03,S05)', order: 'ID_Task.asc' };
  const doneQuery = {
    select: MYTASK_OPEN_BOARD_COLUMNS, ID_Status: 'eq.S04',
    or: myTaskDoneSinceFilter_(today, days), order: 'ID_Task.asc', limit: 5000
  };

  if (config.priority) {
    openQuery.ID_Priority = 'eq.' + config.priority;
    doneQuery.ID_Priority = 'eq.' + config.priority;
  }

  const reads = myTaskSupabaseParallel_([
    { table: 'TD_Task', query: myTaskProjectFirstPage_(openQuery) },
    { table: 'TD_Task', query: doneQuery }
  ]);

  const tasks = myTaskProjectPaged_('TD_Task', openQuery, function() { return true; },
    reads[0].ok ? reads[0].value : undefined);

  const have = {};
  tasks.forEach(function(task) { have[task.ID_Task] = true; });

  myTaskParallelValue_(reads[1]).forEach(function(task) {
    if (!have[task.ID_Task]) { have[task.ID_Task] = true; tasks.push(task); }
  });

  const result = {
    success: true,
    role: user.role,
    scope: config.scope,
    openOnly: true,
    doneDays: days,
    tasks: tasks,
    total: tasks.length
  };

  // Finished subtasks of the open main tasks ("2/5" on a card)
  myTaskBoardAddSubtasks_(result);

  if (withExtras) result.extras = myTaskBoardExtras_(user, result.tasks);

  return result;

}


// Subtasks are shown inside their main task's card. Subtasks of the main tasks on the
// board that the board did not include (another person in charge) are added, so a card
// lists all of them. Never fails the board: on an error the board comes back as it was.
const MYTASK_BOARD_SUBTASK_COLUMNS = [
  'ID_Task', 'Parent_Task_ID', 'ID_Project',
  'Task_Name', 'Task_Name_TrTH', 'Task_Name_TrEN', 'Task_Name_TrJP',
  'Person_In_Charge', 'Related_Person_In_Charge',
  'ID_Status', 'ID_Priority', 'Waiting_Reason',
  'Start_Date', 'Due_Date', 'Completed_Date'
].join(',');

function myTaskBoardAddSubtasks_(result) {

  if (!result || !Array.isArray(result.tasks) || !result.tasks.length) {
    return result;
  }

  try {

    const have = {};
    const mains = [];

    result.tasks.forEach(function(task) {
      const id = String((task && task.ID_Task) || '').trim();
      if (!id) return;
      have[id] = true;
      if (!String(task.Parent_Task_ID || '').trim()) mains.push(id);
    });

    const added = [];

    // Speed: the lists of 100 main tasks are asked for together (20 requests at a time),
    // not one after the other. With every task of the company on the board that was
    // one wait per 100 tasks.
    const queries = [];

    for (let i = 0; i < mains.length; i += 100) {

      const list = mains.slice(i, i + 100).map(function(id) {
        return '"' + id.replace(/["\\]/g, '\\$&') + '"';
      }).join(',');

      queries.push({
        table: 'TD_Task',
        query: {
          select: MYTASK_BOARD_SUBTASK_COLUMNS,
          Parent_Task_ID: 'in.(' + list + ')',
          order: 'ID_Task.asc',
          limit: 5000
        }
      });

    }

    for (let i = 0; i < queries.length; i += 20) {

      myTaskSupabaseParallel_(queries.slice(i, i + 20)).forEach(function(entry) {
        myTaskParallelValue_(entry).forEach(function(row) {
          const id = String((row && row.ID_Task) || '').trim();
          if (!id || have[id]) return;
          have[id] = true;
          added.push(row);
        });
      });

    }

    if (added.length) {
      result.tasks = result.tasks.concat(added);
      result.total = result.tasks.length;
    }

  } catch (error) {

    console.warn('Subtasks not added to the board: ' + error.message);

  }

  return result;

}


// null = SQL 003 not run yet (the caller then uses two calls).
// Remembered for 10 minutes so the missing function is not tried every time.
function myTaskFetchBoardWithExtras_(user, config) {

  if (myTaskCacheGet_('BOARD_V3_MISSING')) {
    return null;
  }

  try {

    const board = myTaskFetchBoardRows_(user, config, 'mytask_get_task_board_v3');

    return Array.isArray(board.extras) ? board : null;

  } catch (error) {

    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) {
      myTaskCachePut_('BOARD_V3_MISSING', true, 600);
      return null;
    }

    throw error;

  }

}


// rpcName: mytask_get_task_board_v2 (default) or _v3 (same rows + extras)
function myTaskFetchBoardRows_(user, config, rpcName) {

  const result = myTaskSupabaseRpc_(
    rpcName || 'mytask_get_task_board_v2',
    {
      p_actor: {
        staffId: user.staffId,
        email: user.email,
        role: user.role
      },

      p_scope: config.scope,
      p_status: config.status,
      p_priority: config.priority,
      p_search: config.search
    }
  );


  // Validate response

  if (
    !result ||
    result.success !== true ||
    !Array.isArray(result.tasks) ||
    !Number.isSafeInteger(result.total) ||
    result.total < 0 ||
    result.total > 5000 ||
    result.total !== result.tasks.length ||
    result.role !== user.role ||
    result.scope !== config.scope
  ) {

    throw new Error(
      'INVALID_TASK_BOARD_RESPONSE'
    );

  }


  // Validate duplicate IDs

  const ids = new Set();


  // Validate permission and filters

  result.tasks.forEach(function(task) {

    if (
      !task ||
      !String(task.ID_Task || '').trim()
    ) {

      throw new Error(
        'INVALID_TASK_BOARD_RECORD'
      );

    }

    if (ids.has(task.ID_Task)) {

      throw new Error(
        'DUPLICATE_TASK_BOARD_ID'
      );

    }

    ids.add(task.ID_Task);


    if (!myTaskCanReadTask_(user, task)) {

      throw new Error(
        'TASK_BOARD_PERMISSION_MISMATCH'
      );

    }


    if (
      config.scope === 'my' &&
      !myTaskMatchesPerson_(
        task.Person_In_Charge,
        user
      )
    ) {

      throw new Error(
        'TASK_BOARD_SCOPE_MISMATCH'
      );

    }


    if (
      config.scope === 'related' &&
      !myTaskMatchesPerson_(
        task.Related_Person_In_Charge,
        user
      )
    ) {

      throw new Error(
        'TASK_BOARD_SCOPE_MISMATCH'
      );

    }


    if (
      config.status &&
      task.ID_Status !== config.status
    ) {

      throw new Error(
        'TASK_BOARD_STATUS_MISMATCH'
      );

    }


    if (
      config.priority &&
      task.ID_Priority !== config.priority
    ) {

      throw new Error(
        'TASK_BOARD_PRIORITY_MISMATCH'
      );

    }


    if (config.search) {

      const matched = [

        task.ID_Task,
        task.Task_Name,
        task.Task_Name_TrTH,
        task.Task_Name_TrEN,
        task.Task_Name_TrJP

      ].some(function(value) {

        return String(value || '')
          .toLowerCase()
          .includes(config.search);

      });

      if (!matched) {

        throw new Error(
          'TASK_BOARD_SEARCH_MISMATCH'
        );

      }

    }


    if (
      !Object.prototype.hasOwnProperty.call(
        task,
        'Waiting_Reason'
      )
    ) {

      throw new Error(
        'TASK_BOARD_WAITING_REASON_MISSING'
      );

    }

  });


  const board = {

    success: true,

    role: result.role,

    scope: result.scope,

    total: result.total,

    tasks: result.tasks

  };

  // v3 only: extras of these rows, filtered by the same read permission
  if (Array.isArray(result.extras)) {
    board.extras = myTaskExtrasFromRpcRows_(user, result.extras);
  }

  return board;

}