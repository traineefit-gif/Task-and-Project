/**
 * MyTask V2
 * Comment & Activity Read Service
 * Version: 1.0.0
 * Database: Supabase
 * Mode: READ ONLY
 */


// ==========================================
// 1. VALIDATE ENTITY AND PERMISSION
// ==========================================

function myTaskRequireTimelineEntity_(
  user,
  entityType,
  entityId
) {

  const spec = myTaskTimelineEntitySpec_(
    entityType,
    entityId
  );

  return myTaskTimelineEntityCheck_(
    user,
    spec,
    myTaskSupabaseGet_(
      spec.table,
      spec.query,
      true
    )
  );

}

// Which record to read (no database request yet)
function myTaskTimelineEntitySpec_(
  entityType,
  entityId
) {

  const type = String(entityType || '')
    .trim()
    .toLowerCase();

  const id = String(entityId || '')
    .trim();

  if (!['task', 'project'].includes(type)) {
    throw new Error('INVALID_ENTITY_TYPE');
  }

  if (!id || id.length > 200) {
    throw new Error('INVALID_ENTITY_ID');
  }

  const table = type === 'task'
    ? 'TD_Task'
    : 'TD_Project';

  const idField = type === 'task'
    ? 'ID_Task'
    : 'ID_Project';

  const query = {

    select: [
      idField,
      'Person_In_Charge',
      'Related_Person_In_Charge'
    ].join(','),

    limit: 2

  };

  query[idField] = 'eq.' + id;

  return {
    type: type,
    id: id,
    table: table,
    idField: idField,
    query: query
  };

}

// Permission check on the rows read for that record
function myTaskTimelineEntityCheck_(
  user,
  spec,
  rows
) {

  const type = spec.type;
  const id = spec.id;
  const idField = spec.idField;

  const record = rows.length === 1
    ? rows[0]
    : null;

  if (
    !record ||
    record[idField] !== id
  ) {
    throw new Error(
      'ACCESS_DENIED_OR_ENTITY_NOT_FOUND'
    );
  }

  const allowed = type === 'task'

    ? myTaskCanReadTask_(user, record)

    : myTaskCanReadProject_(user, record);

  if (!allowed) {
    throw new Error(
      'ACCESS_DENIED_OR_ENTITY_NOT_FOUND'
    );
  }

  return {

    type: type,

    id: id,

    idField: idField,

    record: record

  };

}


// ==========================================
// 2. VALIDATE COMMENT RELATIONSHIP
// ==========================================

function myTaskCommentBelongs_(
  row,
  type,
  id
) {

  if (!String(row.ID_Comment || '').trim()) {
    return false;
  }

  if (type === 'task') {

    return row.ID_Task === id;

  }

  if (type === 'project') {

    return (

      row.ID_Project === id &&

      !String(row.ID_Task || '').trim()

    );

  }

  return false;

}


// ==========================================
// 3. NORMALIZE TIMELINE DATE
// ==========================================

function myTaskTimelineDateKey_(value) {

  const text = String(value || '').trim();

  // YYYY-MM-DD or YYYY/MM/DD

  let match = text.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/
  );

  if (match) {

    return Date.UTC(

      Number(match[1]),

      Number(match[2]) - 1,

      Number(match[3]),

      Number(match[4] || 0),

      Number(match[5] || 0),

      Number(match[6] || 0)

    );

  }

  // LEGACY DATE FORMAT

  match = text.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/
  );

  if (match) {

    const first = Number(match[1]);
    const second = Number(match[2]);

    // ใช้ DD/MM/YYYY เป็นค่าเริ่มต้น
    // รองรับ MM/DD/YYYY เมื่อแยกเดือนได้ชัดเจน

    const day = second > 12
      ? second
      : first;

    const month = second > 12
      ? first
      : second;

    return Date.UTC(

      Number(match[3]),

      month - 1,

      day,

      Number(match[4] || 0),

      Number(match[5] || 0),

      Number(match[6] || 0)

    );

  }

  return 0;

}


// ==========================================
// 4. TIMELINE SORTING AND PAGINATION
// ==========================================

function myTaskTimelinePage_(
  rows,
  options,
  dateField,
  idField
) {

  options = options || {};

  const page = Math.max(
    1,
    Math.floor(Number(options.page) || 1)
  );

  const pageSize = Math.max(

    1,

    Math.min(
      100,
      Math.floor(Number(options.pageSize) || 25)
    )

  );

  if (!Number.isSafeInteger(page)) {
    throw new Error('INVALID_PAGE');
  }

  const sorted = rows.slice();

  sorted.sort(function(a, b) {

    const difference =

      myTaskTimelineDateKey_(b[dateField]) -

      myTaskTimelineDateKey_(a[dateField]);

    return difference ||

      String(a[idField]).localeCompare(
        String(b[idField])
      );

  });

  const start = (page - 1) * pageSize;

  return {

    items: sorted.slice(
      start,
      start + pageSize
    ),

    total: sorted.length,

    page: page,

    pageSize: pageSize,

    totalPages: Math.ceil(
      sorted.length / pageSize
    )

  };

}


// ==========================================
// 5. COMMENT READ API
// ==========================================

function getMyTaskComments(
  entityType,
  entityId,
  options
) {

  const user = requireMyTaskUser_();

  // Speed: the access check is read together with the first page (below)
  const entity = myTaskTimelineEntitySpec_(

    entityType,

    entityId

  );

  const query = {

    select: [

      'ID_Comment',
      'ID_Task',
      'ID_Project',

      'Comment',

      'InputDate',
      'InputBy',

      'UpdateDate',
      'UpdateBy',

      'Source',

      'Comment_TrTH',
      'Comment_TrEN',
      'Comment_TrJP'

    ].join(','),

    order: 'ID_Comment.asc'

  };

  query[entity.idField] =
    'eq.' + entity.id;

  // Access check and first page are read at the same time;
  // the rows are used only after the check passes.
  const reads = myTaskSupabaseParallel_([
    { table: entity.table, query: entity.query },
    { table: 'TD_Comment', query: myTaskProjectFirstPage_(query) }
  ]);

  myTaskTimelineEntityCheck_(
    user,
    entity,
    myTaskParallelValue_(reads[0])
  );

  const comments = myTaskProjectPaged_(

    'TD_Comment',

    query,

    function(row) {

      return myTaskCommentBelongs_(

        row,

        entity.type,

        entity.id

      );

    },

    myTaskParallelValue_(reads[1])

  );

  const result = myTaskTimelinePage_(

    comments,

    options,

    'InputDate',

    'ID_Comment'

  );

  return {

    success: true,

    entityType: entity.type,

    entityId: entity.id,

    comments: result.items,

    total: result.total,

    page: result.page,

    pageSize: result.pageSize,

    totalPages: result.totalPages

  };

}


// ==========================================
// 6. ACTIVITY READ API
// ==========================================

function getMyTaskActivity(
  entityType,
  entityId,
  options
) {

  const user = requireMyTaskUser_();

  // The work history is for Admin / Owner only; everyone else gets an empty list
  if (!myTaskCanAccessAll_(user)) {
    return {
      success: true,
      entityType: String(entityType || ''),
      entityId: String(entityId || ''),
      activity: [],
      total: 0,
      page: 1,
      pageSize: 0,
      totalPages: 0,
      hidden: true
    };
  }

  // Speed: the access check is read together with the first page (below)
  const entity = myTaskTimelineEntitySpec_(

    entityType,

    entityId

  );

  const table = entity.type === 'task'

    ? 'TD_TaskLog'

    : 'TD_ProjectLog';

  const query = {

    select: [

      'ID_Log',

      entity.idField,

      'ID_Staff',

      'Action_Type',

      'Old_Status',

      'New_Status',

      'Log_Text',

      'Created_Date'

    ].join(','),

    order: 'ID_Log.asc'

  };

  query[entity.idField] =
    'eq.' + entity.id;

  // Access check and first page are read at the same time;
  // the rows are used only after the check passes.
  const reads = myTaskSupabaseParallel_([
    { table: entity.table, query: entity.query },
    { table: table, query: myTaskProjectFirstPage_(query) }
  ]);

  myTaskTimelineEntityCheck_(
    user,
    entity,
    myTaskParallelValue_(reads[0])
  );

  const logs = myTaskProjectPaged_(

    table,

    query,

    function(row) {

      return (

        Boolean(
          String(row.ID_Log || '').trim()
        ) &&

        row[entity.idField] === entity.id

      );

    },

    myTaskParallelValue_(reads[1])

  );

  const result = myTaskTimelinePage_(

    logs,

    options,

    'Created_Date',

    'ID_Log'

  );

  return {

    success: true,

    entityType: entity.type,

    entityId: entity.id,

    activity: result.items,

    total: result.total,

    page: result.page,

    pageSize: result.pageSize,

    totalPages: result.totalPages

  };

}


// ==========================================
// 7. TEST COMMENT & ACTIVITY READ SERVICE
// ==========================================

function testMyTaskCommentReadService() {

  const started = Date.now();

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

      return String(error.message)
        .includes(message);

    }

  }

  Logger.log('================================');
  Logger.log('MYTASK V2 COMMENT & ACTIVITY TEST');
  Logger.log('MODE: READ ONLY');
  Logger.log('================================');


  // MOCK COMMENT DATA

  const mockComments = [

    {

      ID_Comment: 'C01',
      ID_Task: 'T01',
      ID_Project: 'P01',
      InputDate: '2026/12/08 12:00:00'

    },

    {

      ID_Comment: 'C02',
      ID_Project: 'P01',
      InputDate: '2026-12-09T08:00:00'

    },

    {

      ID_Comment: 'C03',
      Case_ID: 'CASE01',
      InputDate: '2026-12-07 09:00:00'

    }

  ];


  // TEST COMMENT RELATIONSHIP

  assertTest(

    'Task comments filtered correctly',

    mockComments.filter(function(row) {

      return myTaskCommentBelongs_(
        row,
        'task',
        'T01'
      );

    }).length === 1

  );


  assertTest(

    'Project comments exclude task comments',

    mockComments.filter(function(row) {

      return myTaskCommentBelongs_(
        row,
        'project',
        'P01'
      );

    }).length === 1

  );


  assertTest(

    'Unrelated case comments excluded',

    !myTaskCommentBelongs_(
      mockComments[2],
      'project',
      'P01'
    )

  );


  // TEST DATE SORTING

  const timeline = myTaskTimelinePage_(

    mockComments,

    {
      page: 1,
      pageSize: 2
    },

    'InputDate',

    'ID_Comment'

  );

  assertTest(

    'Newest comments displayed first',

    timeline.items[0].ID_Comment === 'C02'

  );


  assertTest(

    'Maximum page size protected',

    myTaskTimelinePage_(

      mockComments,

      { pageSize: 999 },

      'InputDate',

      'ID_Comment'

    ).pageSize === 100

  );


  assertTest(

    'Invalid entity type rejected',

    isRejected(function() {

      getMyTaskComments(
        'unknown',
        'TEST-ID'
      );

    }, 'INVALID_ENTITY_TYPE')

  );


  // REAL USER

  const user = requireMyTaskUser_();

  Logger.log(
    'CURRENT ROLE: ' + user.role
  );


  // FIND ACCESSIBLE TASK

  const taskList = getMyTaskList({

    scope: 'accessible',

    page: 1,

    pageSize: 1

  });

  if (!taskList.tasks.length) {

    throw new Error(
      'NO_ACCESSIBLE_TASK_FOR_TEST'
    );

  }

  const task = taskList.tasks[0];


  // REAL TASK COMMENTS

  const taskComments = getMyTaskComments(

    'task',

    task.ID_Task

  );

  assertTest(

    'Task comment API success',

    taskComments.success === true &&

    taskComments.comments.every(function(row) {

      return myTaskCommentBelongs_(
        row,
        'task',
        task.ID_Task
      );

    })

  );


  // REAL TASK ACTIVITY

  const taskActivity = getMyTaskActivity(

    'task',

    task.ID_Task

  );

  assertTest(

    'Task activity API success',

    taskActivity.success === true &&

    taskActivity.activity.every(function(row) {

      return row.ID_Task === task.ID_Task;

    })

  );


  // FIND ACCESSIBLE PROJECT

  const projectList = getMyTaskProjectList({

    scope: 'accessible',

    page: 1,

    pageSize: 1

  });

  if (!projectList.projects.length) {

    throw new Error(
      'NO_ACCESSIBLE_PROJECT_FOR_TEST'
    );

  }

  const project = projectList.projects[0];


  // REAL PROJECT COMMENTS

  const projectComments = getMyTaskComments(

    'project',

    project.ID_Project

  );

  assertTest(

    'Project comment API success',

    projectComments.success === true &&

    projectComments.comments.every(function(row) {

      return myTaskCommentBelongs_(
        row,
        'project',
        project.ID_Project
      );

    })

  );


  // REAL PROJECT ACTIVITY

  const projectActivity = getMyTaskActivity(

    'project',

    project.ID_Project

  );

  assertTest(

    'Project activity API success',

    projectActivity.success === true &&

    projectActivity.activity.every(function(row) {

      return row.ID_Project ===
        project.ID_Project;

    })

  );


  // SECURITY TESTS

  assertTest(

    'Unknown task comments blocked',

    isRejected(function() {

      getMyTaskComments(

        'task',

        Utilities.getUuid()

      );

    }, 'ACCESS_DENIED_OR_ENTITY_NOT_FOUND')

  );


  assertTest(

    'Unknown project activity blocked',

    isRejected(function() {

      getMyTaskActivity(

        'project',

        Utilities.getUuid()

      );

    }, 'ACCESS_DENIED_OR_ENTITY_NOT_FOUND')

  );


  // SUMMARY

  Logger.log('--------------------------------');

  Logger.log(
    'TASK COMMENTS: ' + taskComments.total
  );

  Logger.log(
    'TASK ACTIVITY: ' + taskActivity.total
  );

  Logger.log(
    'PROJECT COMMENTS: ' + projectComments.total
  );

  Logger.log(
    'PROJECT ACTIVITY: ' + projectActivity.total
  );

  Logger.log('================================');
  Logger.log('COMMENT & ACTIVITY TEST COMPLETED');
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
      'COMMENT READ TEST FAILED'
    );

  }

  Logger.log(
    'ALL COMMENT & ACTIVITY READ TESTS PASSED'
  );

  Logger.log('================================');

}

/**
 * MyTask V2
 * Activity Status Migration Test
 * Version: 1.1.0
 * Mode: READ ONLY
 */

function testMyTaskActivityStatusMigration() {

  const started = Date.now();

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

  Logger.log('================================');
  Logger.log('MYTASK V2 ACTIVITY STATUS TEST');
  Logger.log('MODE: READ ONLY');
  Logger.log('================================');

  const user = requireMyTaskUser_();

  Logger.log('CURRENT ROLE: ' + user.role);

  const statuses = getStatusList();

  const statusMap = {};

  statuses.forEach(function(row) {

    statusMap[row.ID_Status] = row.Status_Name;

  });


  // ========================================
  // A. STATUS MASTER VALIDATION
  // ========================================

  const expected = {

    S01: 'NotStart',
    S02: 'Ongoing',
    S05: 'Waiting',
    S03: 'Pending',
    S04: 'Completed',
    S06: 'Cancel'

  };

  Object.keys(expected).forEach(function(id) {

    assertTest(

      'Status mapping: ' + id + ' = ' + expected[id],

      statusMap[id] === expected[id]

    );

  });


  // ========================================
  // B. MOCK ACTIVITY LOG
  // ========================================

  const mockLogs = [

    {
      ID_Log: 'LOG01',
      Old_Status: 'S02',
      New_Status: 'S05',
      Action_Type: 'STATUS_CHANGE',
      Created_Date: '2026/12/09 09:00:00'
    },

    {
      ID_Log: 'LOG02',
      Old_Status: 'S05',
      New_Status: 'S06',
      Action_Type: 'STATUS_CHANGE',
      Created_Date: '2026/12/09 10:00:00'
    },

    {
      ID_Log: 'LOG03',
      Old_Status: 'S02',
      New_Status: 'S04',
      Action_Type: 'STATUS_CHANGE',
      Created_Date: '2026/12/09 11:00:00'
    },

    {
      ID_Log: 'LOG04',
      Old_Status: null,
      New_Status: 'S01',
      Action_Type: 'CREATE',
      Created_Date: '2026/12/08 08:00:00'
    },

    {
      ID_Log: 'LOG05',
      Old_Status: '2026/12/08',
      New_Status: '2026/12/10',
      Action_Type: 'UPDATE',
      Created_Date: '2026/12/08 10:00:00'
    }

  ];

  const timeline = myTaskTimelinePage_(

    mockLogs,

    {
      page: 1,
      pageSize: 25
    },

    'Created_Date',

    'ID_Log'

  );

  assertTest(

    'All activity records preserved',

    timeline.total === 5 &&
    timeline.items.length === 5

  );

  assertTest(

    'Newest activity displayed first',

    timeline.items[0].ID_Log === 'LOG03'

  );

  const waitingLog = timeline.items.find(
    function(row) {
      return row.ID_Log === 'LOG01';
    }
  );

  assertTest(

    'Waiting activity preserved',

    waitingLog.New_Status === 'S05' &&
    statusMap[waitingLog.New_Status] === 'Waiting'

  );

  const cancelLog = timeline.items.find(
    function(row) {
      return row.ID_Log === 'LOG02';
    }
  );

  assertTest(

    'Cancel activity preserved',

    cancelLog.New_Status === 'S06' &&
    statusMap[cancelLog.New_Status] === 'Cancel'

  );

  assertTest(

    'Waiting to Cancel transition preserved',

    statusMap[cancelLog.Old_Status] === 'Waiting' &&
    statusMap[cancelLog.New_Status] === 'Cancel'

  );

  const createLog = timeline.items.find(
    function(row) {
      return row.ID_Log === 'LOG04';
    }
  );

  assertTest(

    'Null old status preserved',

    createLog.Old_Status === null &&
    createLog.New_Status === 'S01'

  );

  const legacyLog = timeline.items.find(
    function(row) {
      return row.ID_Log === 'LOG05';
    }
  );

  assertTest(

    'Legacy non-status values preserved',

    legacyLog.Old_Status === '2026/12/08' &&
    legacyLog.New_Status === '2026/12/10'

  );


  // ========================================
  // C. PAGINATION
  // ========================================

  const firstPage = myTaskTimelinePage_(

    mockLogs,

    { page: 1, pageSize: 2 },

    'Created_Date',

    'ID_Log'

  );

  const secondPage = myTaskTimelinePage_(

    mockLogs,

    { page: 2, pageSize: 2 },

    'Created_Date',

    'ID_Log'

  );

  assertTest(

    'Activity pagination correct',

    firstPage.items.length === 2 &&
    secondPage.items.length === 2 &&
    firstPage.totalPages === 3

  );

  assertTest(

    'No duplicate records between pages',

    firstPage.items.every(function(row) {

      return !secondPage.items.some(function(other) {

        return row.ID_Log === other.ID_Log;

      });

    })

  );


  // ========================================
  // D. SUMMARY
  // ========================================

  Logger.log('================================');
  Logger.log('ACTIVITY STATUS TEST COMPLETED');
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
      'ACTIVITY STATUS TEST FAILED'
    );

  }

  Logger.log(
    'ALL ACTIVITY STATUS TESTS PASSED'
  );

  Logger.log('================================');

}
