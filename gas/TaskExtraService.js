/**
 * MyTask V2
 * Task Extra Service
 * Version: 1.0.0
 * Database: Supabase · TD_Task."Std_Minutes", TD_Task."Postpone_Count"
 *           (sql/001_design_c_std_time_templates.sql)
 * Data: standard time (minutes) + postpone count
 */


// ==========================================
// 1. VALIDATE STANDARD TIME
// ==========================================

// null = not set. Otherwise whole minutes, 1 minute to 7 days.
function myTaskStandardMinutes_(value) {

  if (
    value === null ||
    value === undefined ||
    value === ''
  ) {
    return null;
  }

  const minutes = Number(value);

  if (
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > 10080
  ) {
    throw new Error('INVALID_STANDARD_TIME');
  }

  return minutes;

}


// ==========================================
// 2. READ EXTRA DATA OF ONE TASK
// ==========================================

// Columns after migrations 001 + 002
var MYTASK_EXTRA_COLUMNS_ =
  'ID_Task,Std_Minutes,Postpone_Count,Actual_Minutes,Waiting_Since';

function myTaskTaskExtraFromRow_(row) {
  return {
    available: true,
    standardMinutes:
      row.Std_Minutes == null ? null : Number(row.Std_Minutes),
    postponeCount: Number(row.Postpone_Count) || 0,
    actualMinutes:
      row.Actual_Minutes == null ? null : Number(row.Actual_Minutes),
    waitingSince: row.Waiting_Since || null
  };
}

// Never throws: if a migration has not been run yet,
// the detail page keeps working and shows available:false.
function myTaskReadTaskExtra_(taskId) {

  const empty = {
    available: false,
    standardMinutes: null,
    postponeCount: 0,
    actualMinutes: null,
    waitingSince: null
  };

  // 002 adds Actual_Minutes + Waiting_Since; 001 has the first two
  const attempts = [
    MYTASK_EXTRA_COLUMNS_,
    'ID_Task,Std_Minutes,Postpone_Count'
  ];

  for (let i = 0; i < attempts.length; i++) {

    try {

      const row = myTaskSupabaseGet_(
        'TD_Task',
        {
          select: attempts[i],
          ID_Task: 'eq.' + taskId,
          limit: 1
        },
        true
      )[0] || {};

      return myTaskTaskExtraFromRow_(row);

    } catch (error) {

      console.warn(
        'Task extra columns unavailable (' + attempts[i] + '): ' + error.message
      );

    }

  }

  return empty;

}


// ==========================================
// 2b. EXTRA VALUES FOR MANY TASKS (kanban, Today, late list)
// ==========================================

function getMyTaskExtras(taskIds) {

  const user = requireMyTaskUser_();

  if (!Array.isArray(taskIds) || taskIds.length > 1000) {
    throw new Error('INVALID_TASK_IDS');
  }

  const ids = taskIds
    .map(function(id) { return String(id || '').trim(); })
    .filter(function(id) { return id && id.length <= 200; });

  if (!ids.length) {
    return { success: true, available: true, extras: [] };
  }

  let rows;

  try {

    rows = myTaskSupabaseRpc_(
      'mytask_get_task_extras_v2',
      { p_task_ids: ids }
    );

  } catch (error) {

    // Migration 002 not run yet: the screens simply show less
    console.warn('mytask_get_task_extras_v2 unavailable: ' + error.message);

    return { success: true, available: false, extras: [] };

  }

  return {
    success: true,
    available: true,
    extras: myTaskExtrasFromRpcRows_(user, rows)
  };

}

// RPC rows → the extras the user may read
function myTaskExtrasFromRpcRows_(user, rows) {

  return (Array.isArray(rows) ? rows : [])
      .filter(function(row) {
        return myTaskCanReadTask_(user, {
          ID_Task: row.taskId,
          Person_In_Charge: row.person,
          Related_Person_In_Charge: row.related
        });
      })
      .map(function(row) {
        return {
          taskId: row.taskId,
          standardMinutes: row.standardMinutes == null ? null : Number(row.standardMinutes),
          actualMinutes: row.actualMinutes == null ? null : Number(row.actualMinutes),
          postponeCount: Number(row.postponeCount) || 0,
          waitingSince: row.waitingSince || null,
          updateDate: row.updateDate || null
        };
      });

}


// ==========================================
// 2c. EXTRAS FOR THE ROWS OF ONE BOARD ANSWER
// ==========================================

// Speed: getMyTaskBoard({ withExtras: true }) adds these to its answer,
// so the page does not need a second call after the board.
// Never throws: null = not available (the page then asks getMyTaskExtras).
function myTaskBoardExtras_(user, tasks) {

  const ids = (tasks || [])
    .map(function(task) { return String(task.ID_Task || '').trim(); })
    .filter(function(id) { return id && id.length <= 200; });

  if (!ids.length) return [];

  // 1,000 ids per request, all requests at the same time
  const chunks = [];

  for (let i = 0; i < ids.length; i += 1000) {
    chunks.push(ids.slice(i, i + 1000));
  }

  try {

    const reads = myTaskSupabaseParallel_(chunks.map(function(chunk) {
      return { rpc: 'mytask_get_task_extras_v2', payload: { p_task_ids: chunk } };
    }));

    const extras = [];

    reads.forEach(function(entry) {
      extras.push.apply(extras, myTaskExtrasFromRpcRows_(user, myTaskParallelValue_(entry)));
    });

    return extras;

  } catch (error) {

    console.warn('Board extras unavailable: ' + error.message);
    return null;

  }

}


// ==========================================
// 3. EXECUTE SAVE
// ==========================================

// Only these two keys; each may be null (= clear)
function myTaskExtraPatch_(input) {

  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  ) {
    throw new Error('INVALID_PATCH');
  }

  const keys = Object.keys(input);

  if (
    !keys.length ||
    keys.some(function(key) {
      return key !== 'standardMinutes' && key !== 'actualMinutes';
    })
  ) {
    throw new Error('INVALID_PATCH');
  }

  const patch = {};

  keys.forEach(function(key) {
    patch[key] = myTaskStandardMinutes_(input[key]);
  });

  return patch;

}

function myTaskExecuteTaskExtra_(
  taskId,
  patch,
  user,
  dryRun
) {

  taskId = String(taskId || '').trim();

  if (!taskId || taskId.length > 200) {
    throw new Error('INVALID_TASK_ID');
  }

  const logId = Utilities.getUuid();

  const result = myTaskSupabaseRpc_(
    'mytask_set_task_extra_v2',
    {
      p_task_id: taskId,
      p_patch: myTaskExtraPatch_(patch),
      p_actor: {
        staffId: user.staffId,
        email: user.email,
        role: user.role
      },
      p_log_id: logId,
      p_dry_run: dryRun === true
    }
  );

  if (
    !result ||
    result.success !== true ||
    result.taskId !== taskId ||
    result.dryRun !== (dryRun === true)
  ) {
    throw new Error('TASK_EXTRA_UPDATE_FAILED');
  }

  return result;

}


// ==========================================
// 4. SAVE STANDARD TIME API
// ==========================================

function updateMyTaskExtra(taskId, input) {

  const user = requireMyTaskUser_();

  const patch = myTaskExtraPatch_(input);

  // The RPC checks permission again inside the transaction.
  const task = myTaskFindRecord_(
    String(taskId || '').trim(),
    'ID_Task,Person_In_Charge,Related_Person_In_Charge'
  );

  if (!task || !myTaskCanReadTask_(user, task)) {
    throw new Error('ACCESS_DENIED_OR_TASK_NOT_FOUND');
  }

  if (!myTaskDetailCanEdit_(user, task)) {
    throw new Error('ACCESS_DENIED');
  }

  // Staff: the estimated time of a Done task stays; the time it took
  // (asked right after ticking it Done) can still be saved
  if (patch.standardMinutes !== undefined) {
    const locked = myTaskDoneLockCheck_(task.ID_Task, user, { standardMinutes: true }, null);
    if (locked) return locked;
  }

  return myTaskExecuteTaskExtra_(
    task.ID_Task,
    patch,
    user,
    false
  );

}


// ==========================================
// 5. APPLY STANDARD TIME AFTER CREATE
// ==========================================

// Used by createMyTask / createMyTaskSubtask. The task is already
// saved, so a failure here is reported, not thrown.
function myTaskApplyStandardTime_(
  result,
  minutes,
  user
) {

  if (minutes === null) {
    return result;
  }

  try {

    myTaskExecuteTaskExtra_(
      result.taskId,
      { standardMinutes: minutes },
      user,
      false
    );

    result.standardTimeSaved = true;

  } catch (error) {

    console.warn(
      'Standard time not saved: ' + error.message
    );

    result.standardTimeSaved = false;

  }

  return result;

}


// ==========================================
// 6. TEST TASK EXTRA SERVICE
// ==========================================

function testMyTaskExtraService() {

  let passed = 0;
  let failed = 0;

  function assertTest(label, condition) {
    if (condition) {
      passed++;
      Logger.log('PASS | ' + label);
    } else {
      failed++;
      Logger.log('FAIL | ' + label);
    }
  }

  function isRejected(callback, message) {
    try {
      callback();
      return false;
    } catch (error) {
      return String(error.message).includes(message);
    }
  }

  Logger.log('================================');
  Logger.log('MYTASK V2 TASK EXTRA TEST');
  Logger.log('MODE: DRY RUN / ROLLBACK');
  Logger.log('================================');

  const user = requireMyTaskUser_();

  assertTest('Empty = not set', myTaskStandardMinutes_('') === null);
  assertTest('30 accepted', myTaskStandardMinutes_(30) === 30);
  assertTest('0 rejected', isRejected(function() { myTaskStandardMinutes_(0); }, 'INVALID_STANDARD_TIME'));
  assertTest('1.5 rejected', isRejected(function() { myTaskStandardMinutes_(1.5); }, 'INVALID_STANDARD_TIME'));
  assertTest('8 days rejected', isRejected(function() { myTaskStandardMinutes_(11520); }, 'INVALID_STANDARD_TIME'));
  assertTest('Other fields rejected', isRejected(function() { updateMyTaskExtra('x', { postponeCount: 0 }); }, 'INVALID_PATCH'));
  assertTest('Actual time accepted in patch', myTaskExtraPatch_({ actualMinutes: 30 }).actualMinutes === 30);

  const extras = getMyTaskExtras([]);
  assertTest('Extras API answers', extras.success === true);

  // Columns readable = migration 001 has been run
  assertTest(
    'TD_Task.Std_Minutes readable (migration 001 run)',
    myTaskReadTaskExtra_('__none__').available === true
  );

  // Dry run on one of the user's own tasks
  const own = myTaskSupabaseGet_(
    'TD_Task',
    {
      select: 'ID_Task,Person_In_Charge',
      Person_In_Charge: 'ilike.*' + user.email + '*',
      limit: 1
    },
    true
  )[0];

  if (own) {

    const before = myTaskReadTaskExtra_(own.ID_Task);

    const result = myTaskExecuteTaskExtra_(own.ID_Task, { standardMinutes: 45 }, user, true);

    assertTest('Dry run accepted', result.success === true && result.dryRun === true);

    assertTest(
      'Dry run rolled back',
      myTaskReadTaskExtra_(own.ID_Task).standardMinutes === before.standardMinutes
    );

    const many = getMyTaskExtras([own.ID_Task]);

    assertTest(
      'Extras for own task (migration 002 run)',
      many.available === true && many.extras.length === 1 && many.extras[0].taskId === own.ID_Task
    );

  } else {

    Logger.log('SKIP | no own task to dry-run');

  }

  Logger.log('================================');
  Logger.log('PASSED: ' + passed);
  Logger.log('FAILED: ' + failed);

  if (failed > 0) {
    throw new Error('TASK EXTRA TEST FAILED');
  }

  Logger.log('ALL TASK EXTRA TESTS PASSED');
  Logger.log('================================');

}
