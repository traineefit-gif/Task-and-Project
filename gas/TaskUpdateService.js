
/**
 * MyTask V2
 * Task Update Service
 * Version: 1.1.0
 * Database: Supabase
 * Support: New 6 Status Mapping
 */


// ==========================================
// 1. VALIDATE UPDATE DATA
// ==========================================

function myTaskUpdatePatch_(input) {

  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  ) {
    throw new Error('INVALID_PATCH');
  }

  const patch = {};

  const allowed = [
    'taskName',
    'taskDetail',
    'statusId',
    'priorityId',
    'categoryId',
    'startDate',
    'dueDate',
    'waitingReason'
  ];

  Object.keys(input).forEach(function(key) {

    // PROTECTED FIELD

    if (!allowed.includes(key)) {
      throw new Error('PROTECTED_FIELD: ' + key);
    }


    // WAITING REASON

    if (key === 'waitingReason') {

      if (
        input[key] != null &&
        typeof input[key] !== 'string'
      ) {
        throw new Error('INVALID_WAITING_REASON');
      }

      const reason = String(
        input[key] == null ? '' : input[key]
      ).trim();

      if (reason.length > 1000) {
        throw new Error('WAITING_REASON_TOO_LONG');
      }

      patch[key] = reason || null;

      return;

    }


    const value = String(
      input[key] == null ? '' : input[key]
    ).trim();


    // TASK NAME

    if (
      key === 'taskName' &&
      (!value || value.length > 300)
    ) {
      throw new Error('INVALID_TASK_NAME');
    }


    // TASK DETAIL

    if (
      key === 'taskDetail' &&
      value.length > 10000
    ) {
      throw new Error('INVALID_TASK_DETAIL');
    }


    // STATUS

    if (
      key === 'statusId' &&
      !Object.values(MYTASK_CONFIG.STATUS)
        .includes(value)
    ) {
      throw new Error('INVALID_STATUS');
    }


    // PRIORITY

    if (
      key === 'priorityId' &&
      !['P01', 'P02', 'P03'].includes(value)
    ) {
      throw new Error('INVALID_PRIORITY');
    }


    // CATEGORY

    if (
      key === 'categoryId' &&
      !['C01', 'C02', 'C03', 'C04', 'C05']
        .includes(value)
    ) {
      throw new Error('INVALID_CATEGORY');
    }


    // DATE VALIDATION

    if (
      key === 'startDate' ||
      key === 'dueDate'
    ) {

      if (value) {

        const date = new Date(
          value + 'T00:00:00Z'
        );

        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
          !Number.isFinite(date.getTime()) ||
          date.toISOString().slice(0, 10) !== value
        ) {
          throw new Error('INVALID_DATE');
        }

      }

      patch[key] = value || null;

    } else {

      patch[key] = value;

    }

  });


  // EMPTY PATCH

  if (!Object.keys(patch).length) {
    throw new Error('EMPTY_PATCH');
  }


  // DATE RANGE

  if (
    patch.startDate &&
    patch.dueDate &&
    patch.startDate > patch.dueDate
  ) {
    throw new Error('INVALID_DATE_RANGE');
  }


  // WAITING REASON VALIDATION

  const hasReason = Object.prototype
    .hasOwnProperty.call(patch, 'waitingReason');

  if (
    patch.statusId === MYTASK_CONFIG.STATUS.WAITING &&
    hasReason &&
    !patch.waitingReason
  ) {
    throw new Error('WAITING_REASON_REQUIRED');
  }


  // NON-WAITING STATUS

  if (
    patch.statusId &&
    patch.statusId !== MYTASK_CONFIG.STATUS.WAITING &&
    patch.waitingReason
  ) {
    throw new Error('WAITING_REASON_NOT_ALLOWED');
  }

  // RPC validates the final status and existing
  // waiting reason using the locked database row.

  return patch;

}


// ==========================================
// 2. EXECUTE UPDATE
// ==========================================

function myTaskExecuteUpdate_(
  taskId,
  input,
  user,
  dryRun
) {

  taskId = String(taskId || '').trim();

  if (!taskId || taskId.length > 200) {
    throw new Error('INVALID_TASK_ID');
  }

  const patch = myTaskUpdatePatch_(input);

  const logId = Utilities.getUuid();

  const result = myTaskSupabaseRpc_(

    'mytask_update_task_v2',

    {

      p_task_id: taskId,

      p_patch: patch,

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
    throw new Error('TASK_UPDATE_FAILED');
  }

  if (
    result.changed === true &&
    result.logId !== logId
  ) {
    throw new Error('TASK_LOG_ID_MISMATCH');
  }

  return result;

}


// ==========================================
// 2b. DONE TASKS ARE CLOSED FOR STAFF
//
// Everyone except Admin / Owner: a task (main task or subtask) that is
// Done keeps its status, dates, priority, people and so on. Its name and
// details can still be changed, and comments can still be added.
// "Undo" right after ticking a task Done still works: the Done answer
// carries a short-lived signed token that allows that one step back.
// ==========================================

const MYTASK_DONE_UNDO_SECONDS_ = 20;
const MYTASK_DONE_OPEN_FIELDS_ = ['taskName', 'taskDetail'];

function myTaskDoneLockFor_(user) {
  return !myTaskCanAccessAll_(user);
}

// The task's status now ('' when not found)
function myTaskStatusNow_(taskId) {
  const row = myTaskFindRecord_(String(taskId || '').trim(), 'ID_Task,ID_Status');
  return row ? String(row.ID_Status || '').trim() : '';
}

function myTaskDoneUndoSign_(taskId, user, expires) {
  const config = myTaskSupabaseConfig_();
  const secret = config.SUPABASE_SERVER_KEY || config.SUPABASE_KEY;
  if (!secret) throw new Error('UNDO_NOT_AVAILABLE');
  const text = [secret, 'mytask-done-undo', String(taskId), String(user.staffId || ''), normalizeMyTaskEmail_(user.email), String(expires), secret].join('|');
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function(byte) { return ('0' + (byte & 0xff).toString(16)).slice(-2); }).join('');
}

function myTaskDoneUndoToken_(taskId, user) {
  const expires = Date.now() + MYTASK_DONE_UNDO_SECONDS_ * 1000;
  return expires + '.' + myTaskDoneUndoSign_(taskId, user, expires);
}

function myTaskDoneUndoValid_(taskId, user, token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || !/^\d{10,16}$/.test(parts[0]) || !/^[0-9a-f]{64}$/.test(parts[1])) return false;
  const expires = Number(parts[0]);
  if (!(expires > Date.now()) || expires > Date.now() + MYTASK_DONE_UNDO_SECONDS_ * 1000 + 5000) return false;
  return myTaskDoneUndoSign_(taskId, user, expires) === parts[1];
}

// null = allowed; otherwise the refusal to send back
function myTaskDoneLockCheck_(taskId, user, input, undoToken) {
  if (!myTaskDoneLockFor_(user)) return null;
  const keys = Object.keys(input || {});
  if (keys.every(function(key) { return MYTASK_DONE_OPEN_FIELDS_.includes(key); })) return null;
  if (myTaskStatusNow_(taskId) !== MYTASK_CONFIG.STATUS.COMPLETED) return null;
  // Undo of a Done tick, back to Not started / In progress only
  const STATUS = MYTASK_CONFIG.STATUS;
  if (
    keys.length === 1 && keys[0] === 'statusId' &&
    [STATUS.NOT_START, STATUS.ONGOING].includes(String(input.statusId || '').trim()) &&
    myTaskDoneUndoValid_(String(taskId || '').trim(), user, undoToken)
  ) return null;
  return { success: false, error: 'DONE_LOCKED', message: 'DONE_LOCKED', taskId: String(taskId || '').trim() };
}


// ==========================================
// 3. UPDATE TASK API
// ==========================================

function updateMyTask(taskId, input, undoToken) {

  const user = requireMyTaskUser_();

  // SQL 014: how long a task moved to Waiting may wait. Saved after the
  // status change (WaitingService.js); not part of the task patch itself.
  let waitingUntil = null;
  if (input && typeof input === 'object' && !Array.isArray(input) &&
      Object.prototype.hasOwnProperty.call(input, 'waitingUntil')) {
    waitingUntil = input.waitingUntil;
    input = Object.assign({}, input);
    delete input.waitingUntil;
  }

  // Staff: a Done task is closed (name and details stay open)
  const locked = myTaskDoneLockCheck_(taskId, user, input, undoToken);
  if (locked) return locked;

  // A main task moves to Done only when every subtask is ticked
  if (input && String(input.statusId || '').trim() === MYTASK_CONFIG.STATUS.COMPLETED) {
    const open = myTaskOpenSubtaskCount_(taskId);
    if (open > 0) {
      return {
        success: false,
        error: 'SUBTASKS_OPEN',
        taskId: String(taskId || '').trim(),
        openSubtasks: open
      };
    }
  }

  const result = myTaskExecuteUpdate_(
    taskId,
    input,
    user,
    false
  );

  // Staff ticked it Done: a token for "Undo" in the next few seconds
  if (
    myTaskDoneLockFor_(user) && result.changed === true &&
    input && String(input.statusId || '').trim() === MYTASK_CONFIG.STATUS.COMPLETED
  ) {
    result.undoToken = myTaskDoneUndoToken_(String(taskId || '').trim(), user);
  }

  // Moved to Waiting: save how long it may wait (answer: result.waiting)
  if (
    waitingUntil && result && result.success === true &&
    input && String(input.statusId || '').trim() === MYTASK_CONFIG.STATUS.WAITING
  ) {
    result.waiting = myTaskWaitingAfterStatus_(String(taskId || '').trim(), waitingUntil, user);
  }

  // A subtask changed status: its main task may follow
  if (input && input.statusId !== undefined) {
    myTaskAttachParentStatus_(result, function() {
      return myTaskSyncParentStatus_(taskId, null, user, String(input.statusId || '').trim());
    });
  }

  return result;

}


// ==========================================
// 3b. MAIN TASK FOLLOWS ITS SUBTASKS
//
// - Every subtask is Done  -> the main task becomes Done
//   (only from Not started / In progress; a Waiting, Pending or
//   Cancelled main task is left as it is).
// - A cancelled subtask counts as not done.
// - The main task is Done and a subtask is opened again, or a new
//   subtask is added  -> the main task goes back to In progress.
//
// The change is made as the same person, with the same rules and
// log as any status change. If it cannot be made (no right to edit
// the main task, locked, ...), the subtask change still stands.
// ==========================================

// Subtasks of a main task that are not ticked yet (cancelled ones are left out).
// 0 for a subtask or a task without subtasks.
function myTaskOpenSubtaskCount_(taskId) {

  const STATUS = MYTASK_CONFIG.STATUS;
  const id = String(taskId || '').trim();

  if (!id) return 0;

  const subtasks = myTaskSupabaseGet_(
    'TD_Task',
    {
      select: 'ID_Task,ID_Status',
      Parent_Task_ID: 'eq.' + id,
      limit: 1000
    },
    true
  );

  return subtasks.filter(function(row) {
    return row.ID_Status !== STATUS.COMPLETED && row.ID_Status !== STATUS.CANCEL;
  }).length;

}


// Main task follows its subtasks (one way only):
// - every subtask ticked does NOT close the main task (a person closes it)
// - a Done main task goes back to In progress when a subtask is opened again or added
function myTaskSyncParentStatus_(childId, parentId, user, childStatus) {

  const STATUS = MYTASK_CONFIG.STATUS;

  if (!parentId) {

    const child = myTaskFindRecord_(
      String(childId || '').trim(),
      'ID_Task,Parent_Task_ID'
    );

    parentId = child ? String(child.Parent_Task_ID || '').trim() : '';

  }

  if (!parentId) return null;

  const parent = myTaskFindRecord_(
    parentId,
    'ID_Task,Task_Name,ID_Status,Parent_Task_ID'
  );

  if (!parent || String(parent.Parent_Task_ID || '').trim()) return null;

  const subtasks = myTaskSupabaseGet_(
    'TD_Task',
    {
      select: 'ID_Task,ID_Status',
      Parent_Task_ID: 'eq.' + parentId,
      limit: 1000
    },
    true
  );

  if (!subtasks.length) return null;

  const allDone = subtasks.every(function(row) {
    return row.ID_Status === STATUS.COMPLETED || row.ID_Status === STATUS.CANCEL;
  }) && subtasks.some(function(row) {
    return row.ID_Status === STATUS.COMPLETED;
  });

  let target = '';

  // Every subtask ticked no longer closes the main task by itself:
  // the person closes the main task when it is really finished.
  if (
    !allDone &&
    parent.ID_Status === STATUS.COMPLETED &&
    // opened again or newly added (cancelling a subtask does not reopen the main task)
    [STATUS.NOT_START, STATUS.ONGOING, STATUS.WAITING, STATUS.PENDING].includes(childStatus)
  ) {

    target = STATUS.ONGOING;

  }

  if (!target) return null;

  // Staff: a Done main task is not opened again by its subtasks
  if (myTaskDoneLockFor_(user)) return null;

  myTaskExecuteUpdate_(
    parentId,
    { statusId: target },
    user,
    false
  );

  return {
    taskId: parentId,
    taskName: String(parent.Task_Name || ''),
    statusId: target
  };

}


// Adds parentStatus to a write result; a failure here never fails the write itself
function myTaskAttachParentStatus_(result, sync) {

  try {

    const parentStatus = sync();

    if (parentStatus && result && typeof result === 'object') {
      result.parentStatus = parentStatus;
    }

  } catch (error) {

    console.log('MYTASK PARENT STATUS NOT CHANGED | ' + String(error && error.message));

    if (result && typeof result === 'object') {
      result.parentStatusFailed = true;
    }

  }

  return result;

}


// ==========================================
// 4. UPDATE TASK STATUS API
// ==========================================

function updateMyTaskStatus(
  taskId,
  statusId,
  waitingReason,
  undoToken,
  waitingUntil
) {

  const patch = {
    statusId: statusId
  };

  // (null comes from the browser when only the undo token is sent)
  if (waitingReason !== undefined && waitingReason !== null) {
    patch.waitingReason = waitingReason;
  }

  // SQL 014: the last day a task moved to Waiting may wait
  if (waitingUntil !== undefined && waitingUntil !== null && waitingUntil !== '') {
    patch.waitingUntil = waitingUntil;
  }

  return updateMyTask(taskId, patch, undoToken);

}


// ==========================================
// 4b. DELETE TASK (= Cancelled, SQL 009) AND UNDO
// ==========================================

// Owner / Admin, the person in charge or the person who created the task.
// Nothing is removed: the task becomes Cancelled and can be brought back.
function deleteMyTask(taskId) {

  const user = requireMyTaskUser_();

  // Staff: a Done task cannot be deleted (= Cancelled)
  const locked = myTaskDoneLockCheck_(taskId, user, { statusId: MYTASK_CONFIG.STATUS.CANCEL }, null);
  if (locked) return locked;

  return myTaskDeleteRpc_(taskId, null, user);

}

// Undo of deleteMyTask: back to the status the task had before
function restoreMyTask(taskId, statusId) {

  const user = requireMyTaskUser_();
  const status = String(statusId || '').trim();

  if (!status) {
    return { success: false, error: 'INVALID_STATUS' };
  }

  return myTaskDeleteRpc_(taskId, status, user);

}

function myTaskDeleteRpc_(taskId, restoreStatus, user) {

  const id = String(taskId || '').trim();

  if (!id || id.length > 200) {
    return { success: false, error: 'INVALID_TASK_ID' };
  }

  try {

    return myTaskSupabaseRpc_(
      'mytask_delete_task_v1',
      {
        p_task_id: id,
        p_actor: {
          staffId: user.staffId,
          email: user.email,
          role: user.role
        },
        p_log_id: Utilities.getUuid(),
        p_restore_status: restoreStatus,
        p_dry_run: false
      }
    );

  } catch (error) {

    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) {
      return { success: false, error: 'DELETE_NOT_INSTALLED', taskId: id };
    }

    throw error;

  }

}


// ==========================================
// 5. TEST TASK UPDATE SERVICE
// ==========================================

function testMyTaskUpdateService() {

  const started = Date.now();

  let passed = 0;
  let failed = 0;

  const STATUS = MYTASK_CONFIG.STATUS;

  const testLogIds = [];

  function assertTest(label, condition) {

    if (condition) {

      passed++;
      Logger.log('PASS | ' + label);

    } else {

      failed++;
      Logger.log('FAIL | ' + label);

    }

  }

  function isRejected(callback, expectedError) {

    try {

      callback();
      return false;

    } catch (error) {

      return !expectedError ||
        String(error.message).includes(expectedError);

    }

  }

  Logger.log('================================');
  Logger.log('MYTASK V2 TASK UPDATE TEST');
  Logger.log('VERSION: 1.1.0');
  Logger.log('MODE: DRY RUN / ROLLBACK');
  Logger.log('================================');

  const user = requireMyTaskUser_();

  Logger.log('CURRENT ROLE: ' + user.role);


  // ========================================
  // A. VALIDATION TESTS
  // ========================================

  assertTest(

    'Invalid status rejected',

    isRejected(function() {

      myTaskUpdatePatch_({
        statusId: 'S99'
      });

    }, 'INVALID_STATUS')

  );


  assertTest(

    'All 6 statuses accepted',

    Object.values(STATUS).every(function(id) {

      return myTaskUpdatePatch_({
        statusId: id
      }).statusId === id;

    })

  );


  assertTest(

    'Protected fields blocked',

    isRejected(function() {

      myTaskUpdatePatch_({
        ID_Task: 'CHANGED-ID'
      });

    }, 'PROTECTED_FIELD')

  );


  assertTest(

    'Empty patch rejected',

    isRejected(function() {

      myTaskUpdatePatch_({});

    }, 'EMPTY_PATCH')

  );


  assertTest(

    'Invalid date rejected',

    isRejected(function() {

      myTaskUpdatePatch_({
        dueDate: '2026-02-30'
      });

    }, 'INVALID_DATE')

  );


  assertTest(

    'Invalid date range rejected',

    isRejected(function() {

      myTaskUpdatePatch_({
        startDate: '2026-12-20',
        dueDate: '2026-12-10'
      });

    }, 'INVALID_DATE_RANGE')

  );


  assertTest(

    'Waiting reason accepted',

    myTaskUpdatePatch_({

      statusId: STATUS.WAITING,

      waitingReason: '  Waiting for approval  '

    }).waitingReason === 'Waiting for approval'

  );


  assertTest(

    'Empty waiting reason rejected',

    isRejected(function() {

      myTaskUpdatePatch_({

        statusId: STATUS.WAITING,

        waitingReason: '   '

      });

    }, 'WAITING_REASON_REQUIRED')

  );


  assertTest(

    'Invalid waiting reason type rejected',

    isRejected(function() {

      myTaskUpdatePatch_({

        statusId: STATUS.WAITING,

        waitingReason: { reason: 'Test' }

      });

    }, 'INVALID_WAITING_REASON')

  );


  assertTest(

    'Long waiting reason rejected',

    isRejected(function() {

      myTaskUpdatePatch_({

        statusId: STATUS.WAITING,

        waitingReason: 'A'.repeat(1001)

      });

    }, 'WAITING_REASON_TOO_LONG')

  );


  assertTest(

    'Waiting reason blocked for non-Waiting status',

    isRejected(function() {

      myTaskUpdatePatch_({

        statusId: STATUS.ONGOING,

        waitingReason: 'Test reason'

      });

    }, 'WAITING_REASON_NOT_ALLOWED')

  );


  // ========================================
  // B. FIND OWN TASK
  // ========================================

  let ownTask = null;

  for (let page = 1; page <= 100; page++) {

    const result = getMyTaskList({

      scope: 'my',

      page: page,

      pageSize: 100

    });

    ownTask = result.tasks.find(function(task) {

      return myTaskMatchesPerson_(
        task.Person_In_Charge,
        user
      ) &&

      [
        STATUS.NOT_START,
        STATUS.ONGOING,
        STATUS.PENDING,
        STATUS.COMPLETED
      ].includes(task.ID_Status);

    });

    if (ownTask) break;

    if (result.tasks.length < 100) break;

  }

  if (!ownTask) {
    throw new Error('NO_OWN_TASK_FOR_TEST');
  }

  const taskId = ownTask.ID_Task;

  assertTest(
    'Own task found',
    Boolean(taskId)
  );


  // ========================================
  // C. READ ORIGINAL DATA
  // ========================================

  const query = {

    select: [

      'ID_Task',
      'Task_Name',
      'ID_Status',
      'Waiting_Reason',
      'Completed_Date',
      'Update_Date',
      'Update_Person'

    ].join(','),

    ID_Task: 'eq.' + taskId

  };

  const before = myTaskSupabaseGet_(
    'TD_Task',
    query,
    true
  )[0];

  if (!before) {
    throw new Error('TASK_NOT_FOUND');
  }

  Logger.log('ORIGINAL STATUS: ' + before.ID_Status);


  // ========================================
  // D. NO CHANGE TEST
  // ========================================

  const unchanged = myTaskExecuteUpdate_(

    taskId,

    {
      statusId: before.ID_Status
    },

    user,

    true

  );

  assertTest(

    'No-change update skipped',

    unchanged.changed === false

  );


  // ========================================
  // E. STATUS AND COMPLETED DATE
  // ========================================

  const newStatus =

    before.ID_Status === STATUS.COMPLETED

      ? STATUS.ONGOING

      : STATUS.COMPLETED;


  const updated = myTaskExecuteUpdate_(

    taskId,

    {
      statusId: newStatus
    },

    user,

    true

  );

  testLogIds.push(updated.logId);

  assertTest(

    'Status update transaction success',

    updated.success === true &&
    updated.changed === true &&
    updated.statusId === newStatus

  );

  assertTest(

    'Completed date logic correct',

    newStatus === STATUS.COMPLETED

      ? Boolean(updated.completedDate)

      : updated.completedDate === null

  );


  // ========================================
  // F. WAITING WITHOUT REASON
  // ========================================

  assertTest(

    'RPC rejects Waiting without reason',

    isRejected(function() {

      myTaskExecuteUpdate_(

        taskId,

        {
          statusId: STATUS.WAITING
        },

        user,

        true

      );

    }, 'SUPABASE RPC ERROR: 400')

  );


  // ========================================
  // G. WAITING WITH REASON
  // ========================================

  const reason = '[DRY RUN] Waiting for approval';

  const waiting = myTaskExecuteUpdate_(

    taskId,

    {

      statusId: STATUS.WAITING,

      waitingReason: reason

    },

    user,

    true

  );

  testLogIds.push(waiting.logId);

  assertTest(

    'Waiting status transaction success',

    waiting.success === true &&
    waiting.changed === true &&
    waiting.statusId === STATUS.WAITING

  );

  assertTest(

    'Waiting reason returned correctly',

    waiting.waitingReason === reason

  );

  assertTest(

    'Waiting completed date cleared',

    waiting.completedDate === null

  );


  // ========================================
  // H. CANCEL STATUS
  // ========================================

  const cancelled = myTaskExecuteUpdate_(

    taskId,

    {
      statusId: STATUS.CANCEL
    },

    user,

    true

  );

  testLogIds.push(cancelled.logId);

  assertTest(

    'Cancel S06 transaction success',

    cancelled.success === true &&
    cancelled.changed === true &&
    cancelled.statusId === STATUS.CANCEL

  );

  assertTest(

    'Cancel completed date cleared',

    cancelled.completedDate === null

  );


  // ========================================
  // I. VERIFY TASK ROLLBACK
  // ========================================

  const after = myTaskSupabaseGet_(

    'TD_Task',

    query,

    true

  )[0];

  assertTest(

    'Original task data preserved',

    Boolean(after) &&

    Object.keys(before).every(function(key) {

      return before[key] === after[key];

    })

  );


  // ========================================
  // J. VERIFY ALL AUDIT LOG ROLLBACKS
  // ========================================

  const allLogsRolledBack = testLogIds.every(
    function(logId) {

      if (!logId) return false;

      const logs = myTaskSupabaseGet_(

        'TD_TaskLog',

        {

          select: 'ID_Log',

          ID_Log: 'eq.' + logId

        },

        true

      );

      return logs.length === 0;

    }
  );

  assertTest(

    'All test audit logs rolled back',

    allLogsRolledBack

  );


  // ========================================
  // K. SUMMARY
  // ========================================

  Logger.log('================================');
  Logger.log('TASK UPDATE TEST COMPLETED');
  Logger.log('PASSED: ' + passed);
  Logger.log('FAILED: ' + failed);

  Logger.log(

    'EXECUTION TIME: ' +

    ((Date.now() - started) / 1000)
      .toFixed(2) +

    ' seconds'

  );

  if (failed > 0) {
    throw new Error('TASK UPDATE TEST FAILED');
  }

  Logger.log('ALL TASK UPDATE TESTS PASSED');
  Logger.log('================================');

}
