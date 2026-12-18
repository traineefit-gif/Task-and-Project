
/**
 * MyTask V2
 * Subtask Create Service
 * Version: 1.1.0
 * Database: Supabase
 * Support: New Status Mapping
 * Protection: Maximum Task Hierarchy
 */


// ==========================================
// 1. BUILD SUBTASK REQUEST
// ==========================================

function myTaskSubtaskRequest_(
  parentId,
  input,
  user,
  dryRun
) {

  parentId = String(
    parentId || ''
  ).trim();

  if (
    !parentId ||
    parentId.length > 200
  ) {

    throw new Error('INVALID_PARENT_ID');

  }

  const task = myTaskNewTaskPayload_(
    input,
    user
  );

  return {

    p_parent_id: parentId,

    p_task: task,

    p_role: user.role,

    p_dry_run: dryRun === true

  };

}


// ==========================================
// 2. VALIDATE PARENT TASK
// ==========================================

function myTaskValidateSubtaskParent_(
  parentId,
  user
) {

  const parent = myTaskFindRecord_(

    parentId,

    [

      'ID_Task',
      'Parent_Task_ID',
      'ID_Project',
      'Person_In_Charge',
      'Related_Person_In_Charge',
      'ID_Status'

    ].join(',')

  );

  if (
    !parent ||
    !myTaskCanReadTask_(user, parent)
  ) {

    throw new Error(
      'ACCESS_DENIED_OR_PARENT_NOT_FOUND'
    );

  }

  if (!myTaskDetailCanEdit_(user, parent)) {

    throw new Error('ACCESS_DENIED');

  }

  if (
    String(
      parent.Parent_Task_ID || ''
    ).trim()
  ) {

    throw new Error(
      'NESTED_SUBTASK_NOT_ALLOWED'
    );

  }

  return parent;

}


// ==========================================
// 3. EXECUTE SUBTASK CREATE
// ==========================================

function myTaskExecuteSubtaskCreate_(
  request
) {

  const result = myTaskSupabaseRpc_(

    'mytask_create_subtask_v2',

    request

  );

  if (

    !result ||

    result.success !== true ||

    result.taskId !==
      request.p_task.taskId ||

    result.logId !==
      request.p_task.logId ||

    result.parentTaskId !==
      request.p_parent_id ||

    result.dryRun !==
      request.p_dry_run

  ) {

    throw new Error(
      'SUBTASK_CREATE_FAILED'
    );

  }

  // Validate initial status.

  if (
    result.statusId !==
      MYTASK_CONFIG.STATUS.NOT_START
  ) {

    throw new Error(
      'INVALID_INITIAL_SUBTASK_STATUS'
    );

  }

  // Validate initial waiting reason.

  if (result.waitingReason !== null) {

    throw new Error(
      'INVALID_INITIAL_WAITING_REASON'
    );

  }

  // Validate initial completed date.

  if (result.completedDate !== null) {

    throw new Error(
      'INVALID_INITIAL_COMPLETED_DATE'
    );

  }

  return result;

}


// ==========================================
// 4. CREATE SUBTASK API
// ==========================================

function createMyTaskSubtask(
  parentId,
  input
) {

  const user = requireMyTaskUser_();

  const request = myTaskSubtaskRequest_(

    parentId,

    input,

    user,

    false

  );

  // Validate parent before database write.
  // RPC repeats validation inside transaction.

  myTaskValidateSubtaskParent_(

    request.p_parent_id,

    user

  );

  // Staff: no new subtask under a Done main task
  const locked = myTaskDoneLockCheck_(request.p_parent_id, user, { subtask: true }, null);
  if (locked) return locked;

  // Design C: optional standard time (TD_Task.Std_Minutes)
  const standardMinutes = myTaskStandardMinutes_(
    input && input.standardMinutes
  );

  const result = myTaskApplyStandardTime_(
    myTaskExecuteSubtaskCreate_(request),
    standardMinutes,
    user
  );

  // A new subtask under a finished main task: the main task goes back to In progress
  myTaskAttachParentStatus_(result, function() {
    return myTaskSyncParentStatus_(
      null,
      request.p_parent_id,
      user,
      MYTASK_CONFIG.STATUS.NOT_START
    );
  });

  return result;

}


// ==========================================
// 5. TEST SUBTASK CREATE SERVICE
// ==========================================

function testMyTaskSubtaskService() {

  const started = Date.now();

  let passed = 0;
  let failed = 0;
  let skipped = 0;

  const STATUS = MYTASK_CONFIG.STATUS;


  function assertTest(label, condition) {

    if (condition) {

      passed++;

      Logger.log('PASS | ' + label);

    } else {

      failed++;

      Logger.log('FAIL | ' + label);

    }

  }


  function skipTest(label) {

    skipped++;

    Logger.log('SKIP | ' + label);

  }


  function isRejected(callback, message) {

    try {

      callback();

      return false;

    } catch (error) {

      return String(error.message)
        .includes(message);

    }

  }


  function rpcRejected(callback) {

    return isRejected(

      callback,

      'SUPABASE RPC ERROR: 400'

    );

  }


  function verifyRollback(request) {

    const tasks = myTaskSupabaseGet_(

      'TD_Task',

      {

        select: 'ID_Task',

        ID_Task:
          'eq.' + request.p_task.taskId

      },

      true

    );

    const logs = myTaskSupabaseGet_(

      'TD_TaskLog',

      {

        select: 'ID_Log',

        ID_Log:
          'eq.' + request.p_task.logId

      },

      true

    );

    return {

      task: tasks.length === 0,

      log: logs.length === 0

    };

  }


  Logger.log('================================');
  Logger.log('MYTASK V2 SUBTASK CREATE TEST');
  Logger.log('VERSION: 1.1.0');
  Logger.log('MODE: DRY RUN / ROLLBACK');
  Logger.log('================================');


  const user = requireMyTaskUser_();

  Logger.log(
    'CURRENT ROLE: ' + user.role
  );


  // ======================================
  // A. VALIDATION TESTS
  // ======================================

  assertTest(

    'Empty parent ID rejected',

    isRejected(function() {

      myTaskSubtaskRequest_(

        '',

        {
          taskName: 'Test subtask'
        },

        user,

        true

      );

    }, 'INVALID_PARENT_ID')

  );


  assertTest(

    'Long parent ID rejected',

    isRejected(function() {

      myTaskSubtaskRequest_(

        'A'.repeat(201),

        {
          taskName: 'Test subtask'
        },

        user,

        true

      );

    }, 'INVALID_PARENT_ID')

  );


  assertTest(

    'Empty subtask name rejected',

    isRejected(function() {

      myTaskSubtaskRequest_(

        'TEST-PARENT',

        {
          taskName: ''
        },

        user,

        true

      );

    }, 'INVALID_TASK_NAME')

  );


  assertTest(

    'Invalid date rejected',

    isRejected(function() {

      myTaskSubtaskRequest_(

        'TEST-PARENT',

        {

          taskName: 'Test',

          dueDate: '2026-02-30'

        },

        user,

        true

      );

    }, 'INVALID_DATE')

  );


  assertTest(

    'Invalid date range rejected',

    isRejected(function() {

      myTaskSubtaskRequest_(

        'TEST-PARENT',

        {

          taskName: 'Test',

          startDate: '2026-12-20',

          dueDate: '2026-12-10'

        },

        user,

        true

      );

    }, 'INVALID_DATE_RANGE')

  );


  // ======================================
  // B. IDENTITY PROTECTION
  // ======================================

  const mockRequest = myTaskSubtaskRequest_(

    'TEST-PARENT',

    {

      taskName: 'Test',

      email: 'other@example.com',

      staffId: 'OTHER-USER',

      role: 'Owner'

    },

    user,

    true

  );


  assertTest(

    'User identity protected',

    mockRequest.p_task.email ===
      user.email &&

    mockRequest.p_task.staffId ===
      user.staffId &&

    mockRequest.p_role ===
      user.role

  );


  // ======================================
  // C. FIND ELIGIBLE REAL TASKS
  // ======================================

  let parent = null;
  let nested = null;

  for (let page = 1; page <= 100; page++) {

    const list = getMyTaskList({

      scope: 'my',

      page: page,

      pageSize: 100

    });

    if (!parent) {

      parent = list.tasks.find(
        function(task) {

          return myTaskDetailCanCreateSubtask_(
            user,
            task
          );

        }
      ) || null;

    }

    if (!nested) {

      nested = list.tasks.find(
        function(task) {

          return Boolean(

            String(
              task.Parent_Task_ID || ''
            ).trim()

          ) &&

          myTaskDetailCanEdit_(
            user,
            task
          );

        }
      ) || null;

    }

    if (parent && nested) {
      break;
    }

    if (list.tasks.length < 100) {
      break;
    }

  }


  if (!parent) {

    throw new Error(
      'NO_ELIGIBLE_PARENT_TASK_FOR_TEST'
    );

  }


  assertTest(

    'Editable parent task found',

    myTaskDetailCanEdit_(
      user,
      parent
    )

  );


  assertTest(

    'Parent is not a subtask',

    !String(
      parent.Parent_Task_ID || ''
    ).trim()

  );


  const verifiedParent =
    myTaskValidateSubtaskParent_(

      parent.ID_Task,

      user

    );


  assertTest(

    'Parent validation success',

    verifiedParent.ID_Task ===
      parent.ID_Task

  );


  // ======================================
  // D. UNKNOWN PARENT PROTECTION
  // ======================================

  const unknownParentId =
    Utilities.getUuid();


  assertTest(

    'Unknown parent rejected by service',

    isRejected(function() {

      myTaskValidateSubtaskParent_(

        unknownParentId,

        user

      );

    }, 'ACCESS_DENIED_OR_PARENT_NOT_FOUND')

  );


  const unknownRequest =
    myTaskSubtaskRequest_(

      unknownParentId,

      {
        taskName: '[DRY RUN] Unknown Parent'
      },

      user,

      true

    );


  assertTest(

    'Unknown parent rejected by RPC',

    rpcRejected(function() {

      myTaskExecuteSubtaskCreate_(
        unknownRequest
      );

    })

  );


  // ======================================
  // E. CREATE SUBTASK DRY RUN
  // ======================================

  const request = myTaskSubtaskRequest_(

    parent.ID_Task,

    {

      taskName: '[DRY RUN] Subtask Test',

      taskDetail:
        'ทดสอบงานย่อย Subtask 日本語',

      priorityId: 'P02',

      categoryId: 'C03'

    },

    user,

    true

  );


  const result =
    myTaskExecuteSubtaskCreate_(
      request
    );


  assertTest(

    'Subtask transaction success',

    result.success === true &&

    result.dryRun === true &&

    result.taskId !== parent.ID_Task

  );


  assertTest(

    'Correct parent relationship',

    result.parentTaskId ===
      parent.ID_Task

  );


  assertTest(

    'Project inherited from parent',

    result.projectId ===
      parent.ID_Project

  );


  assertTest(

    'Initial status is S01 NotStart',

    result.statusId ===
      STATUS.NOT_START

  );


  assertTest(

    'Initial waiting reason is NULL',

    result.waitingReason === null

  );


  assertTest(

    'Initial completed date is NULL',

    result.completedDate === null

  );


  // ======================================
  // F. VERIFY TRANSACTION ROLLBACK
  // ======================================

  const rollback =
    verifyRollback(request);


  assertTest(

    'Test subtask rolled back',

    rollback.task

  );


  assertTest(

    'Test audit log rolled back',

    rollback.log

  );


  // ======================================
  // G. NESTED SUBTASK PROTECTION
  // ======================================

  if (nested) {

    assertTest(

      'Nested subtask rejected by service',

      isRejected(function() {

        myTaskValidateSubtaskParent_(

          nested.ID_Task,

          user

        );

      }, 'NESTED_SUBTASK_NOT_ALLOWED')

    );


    const nestedRequest =
      myTaskSubtaskRequest_(

        nested.ID_Task,

        {

          taskName:
            '[DRY RUN] Nested Subtask'

        },

        user,

        true

      );


    // Call RPC directly to verify
    // database-side protection.

    assertTest(

      'Nested subtask rejected by RPC',

      rpcRejected(function() {

        myTaskExecuteSubtaskCreate_(
          nestedRequest
        );

      })

    );


    const nestedRollback =
      verifyRollback(nestedRequest);


    assertTest(

      'Rejected nested subtask not stored',

      nestedRollback.task &&
      nestedRollback.log

    );

  } else {

    skipTest(
      'No editable existing subtask for service test'
    );

    skipTest(
      'No editable existing subtask for RPC test'
    );

    skipTest(
      'Nested subtask rollback test unavailable'
    );

  }


  // ======================================
  // H. UNAUTHORIZED PARENT PROTECTION
  // ======================================

  if (user.role === MYTASK_CONFIG.ROLE.STAFF) {

    let unauthorized = null;

    for (let page = 1; page <= 100; page++) {

      const related = getMyTaskList({

        scope: 'related',

        page: page,

        pageSize: 100

      });

      unauthorized = related.tasks.find(
        function(task) {

          return (

            !String(
              task.Parent_Task_ID || ''
            ).trim() &&

            !myTaskDetailCanEdit_(
              user,
              task
            )

          );

        }
      ) || null;

      if (unauthorized) {
        break;
      }

      if (related.tasks.length < 100) {
        break;
      }

    }


    if (unauthorized) {

      assertTest(

        'Unauthorized parent rejected by service',

        isRejected(function() {

          myTaskValidateSubtaskParent_(

            unauthorized.ID_Task,

            user

          );

        }, 'ACCESS_DENIED')

      );


      const deniedRequest =
        myTaskSubtaskRequest_(

          unauthorized.ID_Task,

          {

            taskName:
              '[DRY RUN] Unauthorized Parent'

          },

          user,

          true

        );


      assertTest(

        'Unauthorized parent rejected by RPC',

        rpcRejected(function() {

          myTaskExecuteSubtaskCreate_(
            deniedRequest
          );

        })

      );


      const deniedRollback =
        verifyRollback(deniedRequest);


      assertTest(

        'Unauthorized subtask not stored',

        deniedRollback.task &&
        deniedRollback.log

      );

    } else {

      skipTest(
        'No read-only parent for service test'
      );

      skipTest(
        'No read-only parent for RPC test'
      );

      skipTest(
        'Unauthorized subtask rollback test unavailable'
      );

    }

  } else {

    skipTest(
      'Staff permission service test requires Staff role'
    );

    skipTest(
      'Staff permission RPC test requires Staff role'
    );

    skipTest(
      'Unauthorized subtask rollback test requires Staff role'
    );

  }


  // ======================================
  // I. VERIFY UNKNOWN PARENT ROLLBACK
  // ======================================

  const unknownRollback =
    verifyRollback(unknownRequest);


  assertTest(

    'Unknown parent request not stored',

    unknownRollback.task &&
    unknownRollback.log

  );


  // ======================================
  // J. SUMMARY
  // ======================================

  Logger.log('--------------------------------');

  Logger.log(
    'INITIAL STATUS: ' + result.statusId
  );

  Logger.log(
    'WAITING REASON: ' + result.waitingReason
  );

  Logger.log(
    'COMPLETED DATE: ' + result.completedDate
  );

  Logger.log('================================');
  Logger.log('SUBTASK CREATE TEST COMPLETED');

  Logger.log('PASSED: ' + passed);
  Logger.log('FAILED: ' + failed);
  Logger.log('SKIPPED: ' + skipped);

  Logger.log(

    'EXECUTION TIME: ' +

    ((Date.now() - started) / 1000)
      .toFixed(2) +

    ' seconds'

  );

  if (failed > 0) {

    throw new Error(
      'SUBTASK CREATE TEST FAILED'
    );

  }

  if (skipped > 0) {

    Logger.log(
      'ALL EXECUTED SUBTASK TESTS PASSED'
    );

    Logger.log(
      'SOME CONDITIONAL TESTS WERE SKIPPED'
    );

  } else {

    Logger.log(
      'ALL SUBTASK CREATE TESTS PASSED'
    );

  }

  Logger.log('================================');

}
