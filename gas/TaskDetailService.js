
/**
 * MyTask V2
 * Task Detail & Subtask Read Service
 * Version: 1.1.0
 * Database: Supabase
 * Mode: READ ONLY
 * Support: New 6 Status Mapping
 */


// ==========================================
// 1. TASK EDIT PERMISSION
// ==========================================

function myTaskDetailCanEdit_(user, task) {

  return Boolean(task) &&

    myTaskCanReadTask_(user, task) &&

    (

      myTaskCanAccessAll_(user) ||

      myTaskMatchesPerson_(
        task.Person_In_Charge,
        user
      )

    );

}


// ==========================================
// 2. CREATE SUBTASK PERMISSION
// ==========================================

function myTaskDetailCanCreateSubtask_(user, task) {

  if (!task) {
    return false;
  }

  const parentId = String(
    task.Parent_Task_ID || ''
  ).trim();

  return (

    myTaskDetailCanEdit_(user, task) &&

    !parentId

  );

}


// ==========================================
// 3. FIND TASK BY ID
// ==========================================

function myTaskFindRecord_(taskId, columns) {

  const rows = myTaskSupabaseGet_(

    'TD_Task',

    {

      select: columns,

      ID_Task: 'eq.' + taskId,

      limit: 2

    },

    true

  );

  return (

    rows.length === 1 &&

    rows[0].ID_Task === taskId

  )

    ? rows[0]

    : null;

}


// ==========================================
// 4. SUBTASKS OF A TASK THE USER MAY READ
// ==========================================

// Whoever may open the main task sees all of its subtasks, also those with another
// person in charge (the cards on the board list them the same way). getMyTaskDetail
// checks the main task before it returns anything.
function myTaskVisibleSubtasks_(
  rows,
  parentId
) {

  return rows.filter(function(task) {

    return (

      task.Parent_Task_ID === parentId &&

      task.ID_Task !== parentId

    );

  });

}


// ==========================================
// 5. READ SUBTASKS
// ==========================================

function myTaskSubtaskQuery_(parentId, offset) {

  return {

    select: [

      'ID_Task',
      'Parent_Task_ID',
      'ID_Project',

      'Task_Name',
      'Task_Name_TrTH',
      'Task_Name_TrEN',
      'Task_Name_TrJP',

      'Person_In_Charge',
      'Related_Person_In_Charge',

      'ID_Status',
      'ID_Priority',
      'Waiting_Reason',

      'Start_Date',
      'Due_Date',
      'Completed_Date'

    ].join(','),

    Parent_Task_ID: 'eq.' + parentId,

    order: 'ID_Task.asc',

    limit: 500,

    offset: offset

  };

}

// firstRows (optional): page 1, already read together with the task
function myTaskReadSubtasks_(parentId, firstRows) {

  const tasks = [];

  let offset = 0;

  for (let i = 0; i < 200; i++) {

    const rows = i === 0 && Array.isArray(firstRows)
      ? firstRows
      : myTaskSupabaseGet_(
        'TD_Task',
        myTaskSubtaskQuery_(parentId, offset),
        true
      );

    if (!rows.length) {
      return tasks;
    }

    const visible = myTaskVisibleSubtasks_(
      rows,
      parentId
    );

    tasks.push(...visible);

    offset += rows.length;

    // Speed: a short page is the last page, so no extra empty request
    if (rows.length < 500) {
      return tasks;
    }

  }

  throw new Error(
    'SUBTASK_SCAN_LIMIT_EXCEEDED'
  );

}


// ==========================================
// 6. CALCULATE SUBTASK SUMMARY
// ==========================================

function myTaskSubtaskSummary_(subtasks) {

  const STATUS = MYTASK_CONFIG.STATUS;

  const total = subtasks.length;

  const completed = subtasks.filter(function(task) {

    return task.ID_Status === STATUS.COMPLETED;

  }).length;

  const notStart = subtasks.filter(function(task) {

    return task.ID_Status === STATUS.NOT_START;

  }).length;

  const ongoing = subtasks.filter(function(task) {

    return task.ID_Status === STATUS.ONGOING;

  }).length;

  const waiting = subtasks.filter(function(task) {

    return task.ID_Status === STATUS.WAITING;

  }).length;

  const pending = subtasks.filter(function(task) {

    return task.ID_Status === STATUS.PENDING;

  }).length;

  const cancelled = subtasks.filter(function(task) {

    return task.ID_Status === STATUS.CANCEL;

  }).length;

  const unknown = total - (

    completed +
    notStart +
    ongoing +
    waiting +
    pending +
    cancelled

  );

  // Preserve original progress calculation.

  const progress = total

    ? Math.round(completed * 100 / total)

    : 0;

  return {

    total: total,

    completed: completed,

    notStart: notStart,

    ongoing: ongoing,

    waiting: waiting,

    pending: pending,

    cancelled: cancelled,

    unknown: unknown,

    progress: progress

  };

}


// ==========================================
// 7. TASK DETAIL API
// ==========================================

function getMyTaskDetail(taskId) {

  const user = requireMyTaskUser_();

  taskId = String(taskId || '').trim();

  if (!taskId || taskId.length > 200) {

    throw new Error('INVALID_TASK_ID');

  }


  // READ TASK, SUBTASKS AND EXTRA VALUES TOGETHER
  // Speed: these four reads do not depend on each other, so they are sent
  // at the same time (one wait instead of four). Nothing read here is
  // returned before the permission check below.

  const taskColumns = [

      'ID_Task',
      'Parent_Task_ID',
      'ID_Project',

      'Task_Name',
      'Task_Detail',

      'Task_Name_TrTH',
      'Task_Name_TrEN',
      'Task_Name_TrJP',

      'Task_Detail_TrTH',
      'Task_Detail_TrEN',
      'Task_Detail_TrJP',

      'Person_In_Charge',
      'Related_Person_In_Charge',

      'Type_Task_Category',
      'ID_Status',
      'ID_Priority',
      'Waiting_Reason',

      'Start_Date',
      'Due_Date',
      'Completed_Date',

      'Created_By',
      'Created_Date',
      'Update_Date',
      'Update_Person'

    ].join(',');

  const reads = myTaskSupabaseParallel_([

    // 0. the task (same check as myTaskFindRecord_)
    { table: 'TD_Task', query: { select: taskColumns, ID_Task: 'eq.' + taskId, limit: 2 } },

    // 1. first page of subtasks
    { table: 'TD_Task', query: myTaskSubtaskQuery_(taskId, 0) },

    // 2. standard / actual time, postpone count, waiting since (001 + 002)
    { table: 'TD_Task', query: { select: MYTASK_EXTRA_COLUMNS_, ID_Task: 'eq.' + taskId, limit: 1 } },

    // 3. standard time of each subtask (001)
    {
      table: 'TD_Task',
      query: { select: 'ID_Task,Std_Minutes', Parent_Task_ID: 'eq.' + taskId, order: 'ID_Task.asc', limit: 1000 }
    },
    // 4. checklist answers of the subtasks (021)
    { table: 'TD_TaskCheck', query: { select: 'ID_Task,Result,Note', ID_Parent: 'eq.' + taskId, limit: 1000 } }

  ]);

  const taskRows = myTaskParallelValue_(reads[0]);

  const task = (
    taskRows.length === 1 &&
    taskRows[0].ID_Task === taskId
  )
    ? taskRows[0]
    : null;


  // SECURITY CHECK

  if (
    !task ||
    !myTaskCanReadTask_(user, task)
  ) {

    throw new Error(
      'ACCESS_DENIED_OR_TASK_NOT_FOUND'
    );

  }


  // READ PARENT TASK

  let parent = null;

  if (

    task.Parent_Task_ID &&

    task.Parent_Task_ID !== taskId

  ) {

    const candidate = myTaskFindRecord_(

      task.Parent_Task_ID,

      [

        'ID_Task',
        'Task_Name',

        'Task_Name_TrTH',
        'Task_Name_TrEN',
        'Task_Name_TrJP',

        'Person_In_Charge',
        'Related_Person_In_Charge',

        'ID_Status',
        'Waiting_Reason'

      ].join(',')

    );

    if (
      candidate &&
      myTaskCanReadTask_(user, candidate)
    ) {

      parent = candidate;

    }

  }


  // READ SUBTASKS (more pages only if the first one was full)

  const subtasks = myTaskReadSubtasks_(
    taskId,
    myTaskParallelValue_(reads[1])
  );


  // EXTRA VALUES (if 002 is missing, fall back to the 001 columns)

  const extra = reads[2].ok
    ? myTaskTaskExtraFromRow_(reads[2].value[0] || {})
    : myTaskReadTaskExtra_(taskId);

  // SQL 014: a Waiting task — how long it may wait, and its extensions
  if (task.ID_Status === MYTASK_CONFIG.STATUS.WAITING) {
    extra.waiting = myTaskReadWaiting_(taskId, extra.waitingSince);
  }


  // SUBTASK STANDARD TIMES

  let subtaskMinutes = null;

  if (reads[3].ok) {

    const minutes = {};

    reads[3].value.forEach(function(row) {
      minutes[row.ID_Task] = row.Std_Minutes == null ? null : Number(row.Std_Minutes);
    });

    subtaskMinutes = {};

    subtasks.forEach(function(sub) {
      subtaskMinutes[sub.ID_Task] =
        minutes[sub.ID_Task] === undefined ? null : minutes[sub.ID_Task];
    });

  }


  // CALCULATE SUBTASK PROGRESS

  const subtaskSummary =
    myTaskSubtaskSummary_(subtasks);


  // USER PERMISSION

  const canEdit = myTaskDetailCanEdit_(
    user,
    task
  );

  const canCreateSubtask =
    myTaskDetailCanCreateSubtask_(
      user,
      task
    );


  // BUILD RESPONSE

  return {

    success: true,

    task: task,

    parent: parent,

    subtasks: subtasks,

    subtaskSummary: subtaskSummary,

    // Design C: standard time + postpone count
    extra: extra,

    // Speed: subtask standard times come with the detail (null = ask separately)
    subtaskMinutes: subtaskMinutes,

    // Checklist lines (SQL 021): { subtaskId: { result, note } }
    subtaskChecks: reads[4].ok ? myTaskCheckViews_(reads[4].value, subtasks) : {},

    permissions: {

      canEdit: canEdit,

      canCreateSubtask: canCreateSubtask,

      // "Delete" (= Cancelled, SQL 009): also the person who created the task
      canDelete: Boolean(task) &&
        task.ID_Status !== MYTASK_CONFIG.STATUS.CANCEL &&
        myTaskCanReadTask_(user, task) &&
        (
          myTaskCanAccessAll_(user) ||
          myTaskMatchesPerson_(task.Person_In_Charge, user) ||
          myTaskMatchesPerson_(task.Created_By, user)
        )

    }

  };

}


// ==========================================
// 8. TEST TASK DETAIL SERVICE
// ==========================================

function testMyTaskDetailService() {

  const started = Date.now();

  let passed = 0;
  let failed = 0;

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


  function isRejected(callback, message) {

    try {

      callback();

      return false;

    } catch (error) {

      return String(error.message)
        .includes(message);

    }

  }


  function hasWaitingReason(task) {

    return Boolean(task) &&

      Object.prototype.hasOwnProperty.call(
        task,
        'Waiting_Reason'
      );

  }


  Logger.log('================================');
  Logger.log('MYTASK V2 TASK DETAIL TEST');
  Logger.log('VERSION: 1.1.0');
  Logger.log('MODE: READ ONLY');
  Logger.log('================================');


  // ========================================
  // A. MOCK USER
  // ========================================

  const mockUser = {

    staffId: 'TEST01',

    email: 'staff@example.com',

    role: 'Staff'

  };


  // ========================================
  // B. MOCK TASKS
  // ========================================

  const mockTasks = [

    {

      ID_Task: 'T001',

      Parent_Task_ID: 'P001',

      Person_In_Charge: 'staff@example.com',

      ID_Status: STATUS.COMPLETED,

      Waiting_Reason: null

    },

    {

      ID_Task: 'T002',

      Parent_Task_ID: 'P001',

      Person_In_Charge: 'other@example.com',

      Related_Person_In_Charge:
        'staff@example.com',

      ID_Status: STATUS.WAITING,

      Waiting_Reason: 'Waiting for approval'

    },

    {

      ID_Task: 'T003',

      Parent_Task_ID: 'P001',

      Person_In_Charge: 'other@example.com',

      ID_Status: STATUS.ONGOING,

      Waiting_Reason: null

    },

    {

      ID_Task: 'T004',

      Parent_Task_ID: 'P002',

      Person_In_Charge: 'staff@example.com',

      ID_Status: STATUS.CANCEL,

      Waiting_Reason: null

    }

  ];


  const mockParent = {

    ID_Task: 'P001',

    Parent_Task_ID: null,

    Person_In_Charge: 'staff@example.com',

    ID_Status: STATUS.ONGOING,

    Waiting_Reason: null

  };


  // ========================================
  // C. VALIDATION AND PERMISSION TESTS
  // ========================================

  assertTest(

    'Invalid task ID rejected',

    isRejected(function() {

      getMyTaskDetail('');

    }, 'INVALID_TASK_ID')

  );


  const visible = myTaskVisibleSubtasks_(

    mockTasks,

    'P001'

  );


  assertTest(

    'All subtasks of the task are listed',

    visible.length === 3

  );


  assertTest(

    'Related task is read only',

    myTaskDetailCanEdit_(
      mockUser,
      mockTasks[1]
    ) === false

  );


  assertTest(

    'Primary assignee can edit task',

    myTaskDetailCanEdit_(
      mockUser,
      mockTasks[0]
    ) === true

  );


  assertTest(

    'Parent task can create subtask',

    myTaskDetailCanCreateSubtask_(
      mockUser,
      mockParent
    ) === true

  );


  assertTest(

    'Nested subtask creation blocked',

    myTaskDetailCanCreateSubtask_(
      mockUser,
      mockTasks[0]
    ) === false

  );


  assertTest(

    'Missing task permission denied',

    myTaskDetailCanEdit_(
      mockUser,
      null
    ) === false

  );


  // ========================================
  // D. MOCK STATUS SUMMARY
  // ========================================

  const mockSummary =
    myTaskSubtaskSummary_(visible);


  assertTest(

    'Waiting subtask counted correctly',

    mockSummary.waiting === 1

  );


  assertTest(

    'Completed subtask counted correctly',

    mockSummary.completed === 1

  );


  assertTest(

    'Mock progress calculated correctly',

    mockSummary.progress === 33

  );


  const allStatuses = Object.values(STATUS)
    .map(function(statusId) {

      return {
        ID_Status: statusId
      };

    });


  const allSummary =
    myTaskSubtaskSummary_(allStatuses);


  assertTest(

    'All 6 statuses counted correctly',

    allSummary.total === 6 &&

    allSummary.notStart === 1 &&

    allSummary.ongoing === 1 &&

    allSummary.waiting === 1 &&

    allSummary.pending === 1 &&

    allSummary.completed === 1 &&

    allSummary.cancelled === 1 &&

    allSummary.unknown === 0

  );


  const unknownSummary =
    myTaskSubtaskSummary_([

      { ID_Status: null },

      { ID_Status: 'S99' }

    ]);


  assertTest(

    'Unknown statuses handled safely',

    unknownSummary.total === 2 &&

    unknownSummary.unknown === 2

  );


  const emptySummary =
    myTaskSubtaskSummary_([]);


  assertTest(

    'Empty subtask summary handled',

    emptySummary.total === 0 &&

    emptySummary.completed === 0 &&

    emptySummary.progress === 0

  );


  // ========================================
  // E. REAL USER
  // ========================================

  const user = requireMyTaskUser_();

  Logger.log(
    'CURRENT ROLE: ' + user.role
  );


  const list = getMyTaskList({

    scope: 'accessible',

    page: 1,

    pageSize: 100

  });


  if (!list.tasks.length) {

    throw new Error(
      'NO_ACCESSIBLE_TASK_FOR_TEST'
    );

  }


  // Prefer a subtask for parent link testing.

  const selected = list.tasks.find(
    function(task) {

      return Boolean(task.Parent_Task_ID);

    }
  ) || list.tasks[0];


  const detail = getMyTaskDetail(
    selected.ID_Task
  );


  // ========================================
  // F. REAL TASK DETAIL TESTS
  // ========================================

  assertTest(

    'Task detail API success',

    detail.success === true

  );


  assertTest(

    'Correct task ID returned',

    detail.task.ID_Task === selected.ID_Task

  );


  assertTest(

    'Task Waiting_Reason field returned',

    hasWaitingReason(detail.task)

  );


  assertTest(

    'Parent task respects permissions',

    detail.parent === null ||

    (

      detail.parent.ID_Task ===
        detail.task.Parent_Task_ID &&

      myTaskCanReadTask_(
        user,
        detail.parent
      )

    )

  );


  assertTest(

    'Subtask relationship correct',

    detail.subtasks.every(function(task) {

      return task.Parent_Task_ID ===
        detail.task.ID_Task;

    })

  );


  assertTest(

    'All subtasks respect permissions',

    detail.subtasks.every(function(task) {

      return myTaskCanReadTask_(user, task);

    })

  );


  assertTest(

    'Subtask summary consistency',

    detail.subtaskSummary.total ===
      detail.subtasks.length &&

    detail.subtaskSummary.completed ===
      detail.subtasks.filter(function(task) {

        return task.ID_Status ===
          STATUS.COMPLETED;

      }).length &&

    detail.subtaskSummary.progress === (

      detail.subtasks.length

        ? Math.round(

            detail.subtaskSummary.completed *
            100 /
            detail.subtasks.length

          )

        : 0

    )

  );


  const summary = detail.subtaskSummary;


  assertTest(

    'Status summary totals consistent',

    summary.total === (

      summary.notStart +

      summary.ongoing +

      summary.waiting +

      summary.pending +

      summary.completed +

      summary.cancelled +

      summary.unknown

    )

  );


  assertTest(

    'Create subtask permission consistent',

    detail.permissions.canCreateSubtask === (

      detail.permissions.canEdit &&

      !String(
        detail.task.Parent_Task_ID || ''
      ).trim()

    )

  );


  assertTest(

    'Unknown task rejected',

    isRejected(function() {

      getMyTaskDetail(
        Utilities.getUuid()
      );

    }, 'ACCESS_DENIED_OR_TASK_NOT_FOUND')

  );


  // ========================================
  // G. CONDITIONAL RELATIONSHIP CHECKS
  // ========================================

  if (detail.parent) {

    assertTest(

      'Parent Waiting_Reason field returned',

      hasWaitingReason(detail.parent)

    );

  } else {

    Logger.log(
      'SKIP | No accessible parent for field test'
    );

  }


  if (detail.subtasks.length > 0) {

    assertTest(

      'Subtask Waiting_Reason fields returned',

      detail.subtasks.every(hasWaitingReason)

    );

  } else {

    Logger.log(
      'SKIP | No accessible subtasks for field test'
    );

  }


  // ========================================
  // H. SUMMARY
  // ========================================

  Logger.log('--------------------------------');

  Logger.log(
    'SUBTASKS: ' + summary.total
  );

  Logger.log(
    'NOT START: ' + summary.notStart
  );

  Logger.log(
    'ONGOING: ' + summary.ongoing
  );

  Logger.log(
    'WAITING: ' + summary.waiting
  );

  Logger.log(
    'PENDING: ' + summary.pending
  );

  Logger.log(
    'COMPLETED: ' + summary.completed
  );

  Logger.log(
    'CANCELLED: ' + summary.cancelled
  );

  Logger.log(
    'UNKNOWN: ' + summary.unknown
  );

  Logger.log(
    'SUBTASK PROGRESS: ' +
    summary.progress + '%'
  );

  Logger.log(
    'CAN EDIT: ' +
    detail.permissions.canEdit
  );

  Logger.log(
    'CAN CREATE SUBTASK: ' +
    detail.permissions.canCreateSubtask
  );

  Logger.log('================================');
  Logger.log('TASK DETAIL TEST COMPLETED');
  Logger.log('PASSED: ' + passed);
  Logger.log('FAILED: ' + failed);

  Logger.log(

    'EXECUTION TIME: ' +

    ((Date.now() - started) / 1000)
      .toFixed(2) +

    ' seconds'

  );

  if (failed > 0) {

    throw new Error(
      'TASK DETAIL TEST FAILED'
    );

  }

  Logger.log(
    'ALL TASK DETAIL TESTS PASSED'
  );

  Logger.log('================================');

}
