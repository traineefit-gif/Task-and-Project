
/**
 * MyTask V2
 * Task Read Service
 * Version: 2.1.0
 * Database: Supabase
 * Mode: READ ONLY
 *
 * Supports:
 * - New 6-status mapping
 * - Waiting Reason
 * - Central Configuration
 * - SCR-01 Kanban
 */


// ==========================================
// 1. FETCH TASK DATA FROM SUPABASE
// ==========================================

function myTaskFetchTaskRows_(user, options) {

  const query = {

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
      'Start_Date',
      'Due_Date',
      'Completed_Date',
      'Waiting_Reason'
    ].join(','),

    order: 'ID_Task.asc',
    limit: 500

  };

  if (options.status) {
    query.ID_Status = 'eq.' + options.status;
  }

  if (options.priority) {
    query.ID_Priority = 'eq.' + options.priority;
  }

  let offset = 0;

  const visible = [];

  for (let i = 0; i < 200; i++) {

    const rows = myTaskSupabaseGet_(

      'TD_Task',

      {
        ...query,
        offset: offset
      },

      true

    );

    if (!rows.length) {
      return visible;
    }

    rows.forEach(function(task) {

      // Check task read permission

      if (!myTaskCanReadTask_(user, task)) {
        return;
      }

      // Directly assigned tasks

      if (
        options.scope === 'my' &&
        !myTaskMatchesPerson_(
          task.Person_In_Charge,
          user
        )
      ) {
        return;
      }

      // Related tasks

      if (
        options.scope === 'related' &&
        !myTaskMatchesPerson_(
          task.Related_Person_In_Charge,
          user
        )
      ) {
        return;
      }

      visible.push(task);

    });

    offset += rows.length;

    // Speed: a short page is the last page, so no extra empty request
    if (rows.length < query.limit) {
      return visible;
    }

  }

  throw new Error('TASK_SCAN_LIMIT_EXCEEDED');

}


// ==========================================
// 2. VALIDATE REQUEST OPTIONS
// ==========================================

function myTaskTaskOptions_(options, user) {

  options = options || {};

  const scope = String(options.scope || 'my');

  const allowedScopes = [
    'my',
    'related',
    'accessible',
    'all'
  ];

  if (!allowedScopes.includes(scope)) {

    throw new Error('INVALID_TASK_SCOPE');

  }

  if (
    scope === 'all' &&
    !myTaskCanAccessAll_(user)
  ) {

    throw new Error('ACCESS_DENIED: ALL_TASKS');

  }

  const status = String(
    options.status || ''
  ).trim();

  const priority = String(
    options.priority || ''
  ).trim();


  // Central Status Configuration

  const allowedStatuses = Object.values(
    MYTASK_CONFIG.STATUS
  );

  const allowedPriorities = [
    'P01',
    'P02',
    'P03'
  ];

  if (
    status &&
    !allowedStatuses.includes(status)
  ) {

    throw new Error('INVALID_TASK_STATUS');

  }

  if (
    priority &&
    !allowedPriorities.includes(priority)
  ) {

    throw new Error('INVALID_TASK_PRIORITY');

  }


  // Central Pagination Configuration

  const page = Math.max(
    1,
    Math.floor(Number(options.page) || 1)
  );

  const pageSize = Math.max(
    1,
    Math.min(
      MYTASK_CONFIG.MAX_PAGE_SIZE,
      Math.floor(
        Number(options.pageSize) ||
        MYTASK_CONFIG.DEFAULT_PAGE_SIZE
      )
    )
  );

  if (!Number.isSafeInteger(page)) {

    throw new Error('INVALID_PAGE');

  }

  return {

    scope: scope,
    status: status,
    priority: priority,
    page: page,
    pageSize: pageSize,

    search: String(options.search || '')
      .trim()
      .toLowerCase()
      .slice(0, 200)

  };

}


// ==========================================
// 3. TASK LIST API
// ==========================================

function getMyTaskList(options) {
  const user = requireMyTaskUser_();
  const config = myTaskTaskOptions_(options, user);
  const result = myTaskSupabaseRpc_('mytask_get_tasks_v2', {
    p_actor: { staffId: user.staffId, email: user.email, role: user.role },
    p_scope: config.scope,
    p_status: config.status,
    p_priority: config.priority,
    p_search: config.search,
    p_page: config.page,
    p_page_size: config.pageSize
  });
  if (!result || result.success !== true ||
      !Array.isArray(result.tasks) ||
      !Number.isSafeInteger(result.total) || result.total < 0 ||
      result.page !== config.page || result.pageSize !== config.pageSize ||
      result.totalPages !== Math.ceil(result.total / config.pageSize) ||
      result.tasks.length !== Math.max(0, Math.min(config.pageSize,
        result.total - (config.page - 1) * config.pageSize))) {
    throw new Error('INVALID_TASK_RPC_RESPONSE');
  }
  if (!result.tasks.every(function(task) {
    return myTaskCanReadTask_(user, task) &&
      (config.scope !== 'my' || myTaskMatchesPerson_(task.Person_In_Charge, user)) &&
      (config.scope !== 'related' || myTaskMatchesPerson_(task.Related_Person_In_Charge, user)) &&
      (!config.status || task.ID_Status === config.status) &&
      (!config.priority || task.ID_Priority === config.priority);
  })) {
    throw new Error('TASK_RPC_PERMISSION_OR_FILTER_MISMATCH');
  }
  return result;
}


// ==========================================
// 4. TEST TASK READ SERVICE
// ==========================================

function testMyTaskReadService() {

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

  function runTest(label, callback) {

    try {

      assertTest(label, Boolean(callback()));

    } catch (error) {

      failed++;

      Logger.log(
        'FAIL | ' + label + ' | ' + error.message
      );

    }

  }

  Logger.log('================================');
  Logger.log('MYTASK V2 TASK READ SERVICE TEST');
  Logger.log('VERSION: 2.1.0');
  Logger.log('MODE: READ ONLY');
  Logger.log('================================');


  // AUTHENTICATION

  const user = requireMyTaskUser_();

  const status = MYTASK_CONFIG.STATUS;

  Logger.log('CURRENT ROLE: ' + user.role);

  assertTest(
    'Authenticated user',
    Boolean(user.staffId && user.email)
  );


  // REAL TASK API

  const result = getMyTaskList({

    scope: 'accessible',
    page: 1,
    pageSize: 25

  });

  assertTest(
    'Task list API success',
    result.success === true
  );

  assertTest(
    'Pagination limit',
    result.tasks.length <= 25
  );

  assertTest(
    'Total pages consistency',
    result.totalPages ===
      Math.ceil(result.total / 25)
  );


  // RECORD PERMISSION

  assertTest(
    'All returned tasks respect permissions',

    result.tasks.every(function(task) {

      return myTaskCanReadTask_(user, task);

    })

  );

  assertTest(
    'No empty task IDs',

    result.tasks.every(function(task) {

      return Boolean(
        String(task.ID_Task || '').trim()
      );

    })

  );


  // STAFF ACCESS PROTECTION

  if (user.role === 'Staff') {

    let blocked = false;

    try {

      myTaskTaskOptions_(
        { scope: 'all' },
        user
      );

    } catch (error) {

      blocked = String(error.message)
        .includes('ACCESS_DENIED');

    }

    assertTest(
      'Staff cannot access all tasks',
      blocked
    );

  } else {

    assertTest(
      'Admin or Owner can access all tasks',
      myTaskCanAccessAll_(user)
    );

  }


  // ========================================
  // NEW STATUS MIGRATION TESTS
  // ========================================


  // TEST 8: ALL SIX STATUS IDs

  runTest(
    'All 6 status IDs accepted',

    function() {

      return Object.values(status).every(
        function(id) {

          const options = myTaskTaskOptions_(
            { status: id },
            user
          );

          return options.status === id;

        }
      );

    }
  );


  // TEST 9: INVALID STATUS

  runTest(
    'Invalid status S99 rejected',

    function() {

      try {

        myTaskTaskOptions_(
          { status: 'S99' },
          user
        );

        return false;

      } catch (error) {

        return String(error.message)
          .includes('INVALID_TASK_STATUS');

      }

    }
  );


  // TEST 10: WAITING REASON FIELD

  runTest(
    'Waiting_Reason field available',

    function() {

      return result.tasks.length > 0 &&
        result.tasks.every(function(task) {

          return Object.prototype
            .hasOwnProperty.call(
              task,
              'Waiting_Reason'
            );

        });

    }
  );


  // TEST 11: WAITING STATUS FILTER

  let waitingTotal = null;

  runTest(
    'Waiting filter S05 works',

    function() {

      const waiting = getMyTaskList({

        scope: 'accessible',
        status: status.WAITING,
        page: 1,
        pageSize: 25

      });

      waitingTotal = waiting.total;

      return waiting.success === true &&
        waiting.tasks.every(function(task) {

          return task.ID_Status ===
            status.WAITING;

        });

    }
  );


  // TEST 12: CANCEL STATUS FILTER

  let cancelTotal = null;

  runTest(
    'Cancel filter S06 works',

    function() {

      const cancelled = getMyTaskList({

        scope: 'accessible',
        status: status.CANCEL,
        page: 1,
        pageSize: 25

      });

      cancelTotal = cancelled.total;

      return cancelled.success === true &&
        cancelled.tasks.every(function(task) {

          return task.ID_Status ===
            status.CANCEL;

        });

    }
  );


  // TEST 13: DEFAULT PAGE SIZE

  runTest(
    'Default page size matches Config.gs',

    function() {

      const options = myTaskTaskOptions_(
        {},
        user
      );

      return options.pageSize ===
        MYTASK_CONFIG.DEFAULT_PAGE_SIZE;

    }
  );


  // TEST 14: MAXIMUM PAGE SIZE

  runTest(
    'Maximum page size enforced',

    function() {

      const options = myTaskTaskOptions_(
        { pageSize: 9999 },
        user
      );

      return options.pageSize ===
        MYTASK_CONFIG.MAX_PAGE_SIZE;

    }
  );


  // TEST 15: KANBAN STATUS CONFIGURATION

  runTest(
    'Kanban status configuration valid',

    function() {

      return MYTASK_CONFIG.KANBAN_STATUS
        .join(',') === [

          status.NOT_START,
          status.ONGOING,
          status.WAITING,
          status.COMPLETED

        ].join(',');

    }
  );


  // ========================================
  // SUMMARY
  // ========================================

  Logger.log('--------------------------------');

  Logger.log(
    'ACCESSIBLE TASKS: ' + result.total
  );

  Logger.log(
    'TASKS RETURNED: ' + result.tasks.length
  );

  Logger.log(
    'TOTAL PAGES: ' + result.totalPages
  );

  Logger.log(
    'WAITING TASKS: ' + waitingTotal
  );

  Logger.log(
    'CANCEL TASKS: ' + cancelTotal
  );

  Logger.log('================================');
  Logger.log('TASK READ SERVICE TEST COMPLETED');

  Logger.log('PASSED: ' + passed);
  Logger.log('FAILED: ' + failed);

  Logger.log(

    'EXECUTION TIME: ' +
    ((Date.now() - started) / 1000).toFixed(2) +
    ' seconds'

  );

  if (failed > 0) {

    throw new Error('TASK READ SERVICE TEST FAILED');

  }

  Logger.log('ALL TASK READ SERVICE TESTS PASSED');
  Logger.log('================================');

}

function testMyTaskLivePerformance() {

  requireMyTaskUser_();

  Logger.log('================================');
  Logger.log('LIVE TASK API PERFORMANCE TEST');
  Logger.log('================================');

  const source = getMyTaskList.toString();

  const usesRPC = source.includes(
    'mytask_get_tasks_v2'
  );

  Logger.log(
    'ACTIVE BACKEND: ' +
    (usesRPC ? 'OPTIMIZED RPC' : 'LEGACY')
  );

  if (!usesRPC) {
    throw new Error('LEGACY FUNCTION IS ACTIVE');
  }

  const times = [];

  for (let i = 1; i <= 5; i++) {

    const start = Date.now();

    const result = getMyTaskList({
      scope: 'my',
      page: 1,
      pageSize: 25
    });

    const elapsed = Date.now() - start;

    if (!result || result.success !== true) {
      throw new Error('TASK API FAILED');
    }

    times.push(elapsed);

    Logger.log(
      'TEST ' + i +
      ' | ' + elapsed + ' ms' +
      ' | TOTAL: ' + result.total +
      ' | RETURNED: ' + result.tasks.length
    );

  }

  const average = times.reduce(
    (a, b) => a + b, 0
  ) / times.length;

  Logger.log('================================');
  Logger.log('AVERAGE: ' + average.toFixed(0) + ' ms');
  Logger.log('FASTEST: ' + Math.min(...times) + ' ms');
  Logger.log('SLOWEST: ' + Math.max(...times) + ' ms');
  Logger.log('UNDER 1 SECOND: ' +
    times.filter(t => t < 1000).length + '/5');
  Logger.log('================================');

}

function debugMyTaskActiveFunction() {

  requireMyTaskUser_();

  Logger.log('================================');
  Logger.log('ACTIVE TASK FUNCTION DEBUG');
  Logger.log('================================');

  Logger.log('GET MY TASK LIST SOURCE:');
  Logger.log(getMyTaskList.toString());

  Logger.log('================================');

  Logger.log('TEST FUNCTION SOURCE:');
  Logger.log(testMyTaskReadService.toString());

  Logger.log('================================');

}
