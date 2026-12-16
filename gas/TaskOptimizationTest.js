
/**
 * MyTask V2
 * Task Optimization Test
 * Version: 1.0.0
 * Mode: READ ONLY
 *
 * Compare legacy Task API with optimized RPC.
 * No database modifications.
 */


// ==========================================
// 01. OPTIMIZED RPC TEST CALL
// ==========================================

function myTaskTestOptimizedRpc_(user, options) {

  const config = myTaskTaskOptions_(
    options,
    user
  );

  return myTaskSupabaseRpc_(
    'mytask_get_tasks_v2',
    {
      p_actor: {
        staffId: user.staffId,
        email: user.email,
        role: user.role
      },

      p_scope: config.scope,
      p_status: config.status,
      p_priority: config.priority,
      p_search: config.search,
      p_page: config.page,
      p_page_size: config.pageSize
    }
  );

}


// ==========================================
// 02. NORMALIZE RESPONSE FOR COMPARISON
// ==========================================

function myTaskTestNormalizeValue_(value) {

  if (Array.isArray(value)) {

    return value.map(
      myTaskTestNormalizeValue_
    );

  }

  if (
    value !== null &&
    typeof value === 'object'
  ) {

    const normalized = {};

    Object.keys(value)
      .sort()
      .forEach(function(key) {

        normalized[key] =
          myTaskTestNormalizeValue_(
            value[key]
          );

      });

    return normalized;

  }

  return value;

}


// ==========================================
// 03. MAIN COMPARISON TEST
// ==========================================

function testMyTaskOptimizedRead() {

  const startedAt = Date.now();

  let passed = 0;
  let failed = 0;
  let skipped = 0;

  const timings = [];

  const user = requireMyTaskUser_();

  Logger.log(
    '========================================'
  );

  Logger.log(
    'MYTASK V2 OPTIMIZED TASK READ TEST'
  );

  Logger.log('MODE: READ ONLY');
  Logger.log('ROLE: ' + user.role);

  Logger.log(
    '========================================'
  );


  // ========================================
  // TEST HELPERS
  // ========================================

  function check(label, condition) {

    if (condition === true) {

      passed++;

      Logger.log('PASS | ' + label);

    } else {

      failed++;

      Logger.log('FAIL | ' + label);

    }

  }


  function skip(label, reason) {

    skipped++;

    Logger.log(
      'SKIP | ' + label + ' | ' + reason
    );

  }


  function equal(a, b) {

    return JSON.stringify(
      myTaskTestNormalizeValue_(a)
    ) === JSON.stringify(
      myTaskTestNormalizeValue_(b)
    );

  }


  function compare(label, options) {

    Logger.log(
      '----------------------------------------'
    );

    Logger.log('CASE: ' + label);

    try {

      // Legacy API

      const oldStart = Date.now();

      const legacy = getMyTaskList(options);

      const oldTime = Date.now() - oldStart;


      // Optimized API including authentication

      const newStart = Date.now();

      const currentUser = requireMyTaskUser_();

      const optimized =
        myTaskTestOptimizedRpc_(
          currentUser,
          options
        );

      const newTime = Date.now() - newStart;


      // Validate response

      if (
        !legacy ||
        !optimized ||
        !Array.isArray(legacy.tasks) ||
        !Array.isArray(optimized.tasks)
      ) {

        throw new Error(
          'INVALID_RESPONSE_STRUCTURE'
        );

      }


      // Compare all response fields

      check(
        label + ' | API success',
        legacy.success === true &&
        optimized.success === true
      );

      check(
        label + ' | Total count',
        legacy.total === optimized.total
      );

      check(
        label + ' | Returned row count',
        legacy.tasks.length ===
          optimized.tasks.length
      );

      check(
        label + ' | Pagination',
        legacy.page === optimized.page &&
        legacy.pageSize ===
          optimized.pageSize &&
        legacy.totalPages ===
          optimized.totalPages
      );

      check(
        label + ' | Task IDs and order',
        equal(
          legacy.tasks.map(
            row => row.ID_Task
          ),
          optimized.tasks.map(
            row => row.ID_Task
          )
        )
      );

      check(
        label + ' | All task field values',
        equal(
          legacy.tasks,
          optimized.tasks
        )
      );

      check(
        label + ' | Read permission',
        optimized.tasks.every(
          task => myTaskCanReadTask_(
            user,
            task
          )
        )
      );

      check(
        label + ' | Scope permission',
        optimized.tasks.every(
          function(task) {

            if (options.scope === 'my') {

              return myTaskMatchesPerson_(
                task.Person_In_Charge,
                user
              );

            }

            if (options.scope === 'related') {

              return myTaskMatchesPerson_(
                task.Related_Person_In_Charge,
                user
              );

            }

            return true;

          }
        )
      );


      const improvement = oldTime > 0
        ? (
            (oldTime - newTime) /
            oldTime * 100
          )
        : 0;


      timings.push({

        name: label,
        oldTime: oldTime,
        newTime: newTime,
        improvement: improvement

      });


      Logger.log(
        'TOTAL ROWS: ' + optimized.total
      );

      Logger.log(
        'RETURNED ROWS: ' +
        optimized.tasks.length
      );

      Logger.log(
        'LEGACY TIME: ' + oldTime + ' ms'
      );

      Logger.log(
        'OPTIMIZED TIME: ' + newTime + ' ms'
      );

      Logger.log(
        'IMPROVEMENT: ' +
        improvement.toFixed(2) + '%'
      );

      return optimized;

    } catch (error) {

      check(
        label + ' | ' + error.message,
        false
      );

      return null;

    }

  }


  // ========================================
  // 01. MY TASKS
  // ========================================

  const myTasks = compare(
    '01. My Tasks - Page 1',
    {
      scope: 'my',
      page: 1,
      pageSize: 25
    }
  );


  // ========================================
  // 02. MY TASKS - PAGE 2
  // ========================================

  compare(
    '02. My Tasks - Page 2',
    {
      scope: 'my',
      page: 2,
      pageSize: 25
    }
  );


  // ========================================
  // 03. RELATED TASKS
  // ========================================

  compare(
    '03. Related Tasks',
    {
      scope: 'related',
      page: 1,
      pageSize: 25
    }
  );


  // ========================================
  // 04. ACCESSIBLE TASKS
  // ========================================

  compare(
    '04. Accessible Tasks',
    {
      scope: 'accessible',
      page: 1,
      pageSize: 25
    }
  );


  // ========================================
  // 05. ALL SIX STATUS FILTERS
  // ========================================

  MYTASK_CONFIG.STATUS_ORDER.forEach(
    function(statusId) {

      compare(
        'Status Filter - ' + statusId,
        {
          scope: 'accessible',
          status: statusId,
          page: 1,
          pageSize: 25
        }
      );

    }
  );


  // ========================================
  // 06. PRIORITY FILTERS
  // ========================================

  ['P01', 'P02', 'P03'].forEach(
    function(priorityId) {

      compare(
        'Priority Filter - ' + priorityId,
        {
          scope: 'accessible',
          priority: priorityId,
          page: 1,
          pageSize: 25
        }
      );

    }
  );


  // ========================================
  // 07. SEARCH
  // ========================================

  if (
    myTasks &&
    myTasks.tasks.length > 0
  ) {

    const sample = myTasks.tasks[0];

    compare(
      'Search - Task ID',
      {
        scope: 'accessible',
        search: sample.ID_Task,
        page: 1,
        pageSize: 25
      }
    );


    [
      ['TH', sample.Task_Name_TrTH],
      ['EN', sample.Task_Name_TrEN],
      ['JP', sample.Task_Name_TrJP]

    ].forEach(function(item) {

      const keyword = String(
        item[1] || ''
      ).trim().slice(0, 12);

      if (keyword) {

        compare(
          'Search - ' + item[0],
          {
            scope: 'accessible',
            search: keyword,
            page: 1,
            pageSize: 25
          }
        );

      } else {

        skip(
          'Search - ' + item[0],
          'Sample translation is empty'
        );

      }

    });

  } else {

    skip(
      'Search by Task ID',
      'No sample task'
    );

    ['TH', 'EN', 'JP'].forEach(
      function(language) {

        skip(
          'Search - ' + language,
          'No sample task'
        );

      }
    );

  }


  // ========================================
  // 08. NO SEARCH RESULTS
  // ========================================

  compare(
    'Search - No Results',
    {
      scope: 'accessible',
      search: 'MYTASK_NO_MATCH_987654321',
      page: 1,
      pageSize: 25
    }
  );


  // ========================================
  // 09. KANBAN PAGE SIZE
  // ========================================

  compare(
    'Kanban - 100 Rows',
    {
      scope: 'my',
      page: 1,
      pageSize: 100
    }
  );


  // ========================================
  // 10. OUT OF RANGE PAGE
  // ========================================

  compare(
    'Pagination - Out of Range',
    {
      scope: 'my',
      page: 9999,
      pageSize: 25
    }
  );


  // ========================================
  // 11. ROLE SECURITY
  // ========================================

  if (user.role === 'Staff') {

    let blocked = false;

    try {

      // Direct RPC call to verify SQL protection,
      // without Apps Script scope validation.

      myTaskSupabaseRpc_(
        'mytask_get_tasks_v2',
        {
          p_actor: {
            staffId: user.staffId,
            email: user.email,
            role: user.role
          },
          p_scope: 'all',
          p_page: 1,
          p_page_size: 25
        }
      );

    } catch (error) {

      blocked = true;

      Logger.log(
        'EXPECTED RPC REJECTION: ' +
        error.message
      );

    }

    check(
      'SQL rejects Staff scope all',
      blocked
    );


    let fakeRoleBlocked = false;

    try {

      myTaskSupabaseRpc_(
        'mytask_get_tasks_v2',
        {
          p_actor: {
            staffId: user.staffId,
            email: user.email,
            role: 'Admin'
          },
          p_scope: 'all',
          p_page: 1,
          p_page_size: 25
        }
      );

    } catch (error) {

      fakeRoleBlocked = true;

      Logger.log(
        'EXPECTED ROLE REJECTION: ' +
        error.message
      );

    }

    check(
      'SQL rejects forged Admin role',
      fakeRoleBlocked
    );

  } else {

    compare(
      'Admin / Owner - All Tasks',
      {
        scope: 'all',
        page: 1,
        pageSize: 25
      }
    );

    skip(
      'Staff scope all rejection',
      'Current user is not Staff'
    );

    skip(
      'Forged Admin role rejection',
      'Current user is not Staff'
    );

  }


  // ========================================
  // 12. PERFORMANCE SUMMARY
  // ========================================

  Logger.log(
    '========================================'
  );

  Logger.log('PERFORMANCE COMPARISON');

  Logger.log(
    '========================================'
  );

  timings.forEach(function(item) {

    Logger.log(

      item.name + ' | ' +

      item.oldTime + ' ms → ' +

      item.newTime + ' ms | ' +

      item.improvement.toFixed(2) +

      '% improvement'

    );

  });


  const oldTotal = timings.reduce(
    (sum, item) => sum + item.oldTime,
    0
  );

  const newTotal = timings.reduce(
    (sum, item) => sum + item.newTime,
    0
  );

  const oldAverage = timings.length
    ? oldTotal / timings.length
    : 0;

  const newAverage = timings.length
    ? newTotal / timings.length
    : 0;

  const improvement = oldTotal > 0
    ? (oldTotal - newTotal) /
      oldTotal * 100
    : 0;


  Logger.log(
    '========================================'
  );

  Logger.log('TOTAL PASSED: ' + passed);
  Logger.log('TOTAL FAILED: ' + failed);
  Logger.log('TOTAL SKIPPED: ' + skipped);

  Logger.log(
    'COMPARISON CASES: ' + timings.length
  );

  Logger.log(
    'LEGACY AVERAGE: ' +
    oldAverage.toFixed(0) + ' ms'
  );

  Logger.log(
    'OPTIMIZED AVERAGE: ' +
    newAverage.toFixed(0) + ' ms'
  );

  Logger.log(
    'OVERALL IMPROVEMENT: ' +
    improvement.toFixed(2) + '%'
  );

  Logger.log(
    'EXECUTION TIME: ' +
    (
      (Date.now() - startedAt) / 1000
    ).toFixed(2) + ' seconds'
  );

  Logger.log(
    '========================================'
  );

  if (failed > 0) {

    throw new Error(
      'OPTIMIZED TASK READ TEST FAILED'
    );

  }

  Logger.log(
    'ALL OPTIMIZED TASK READ TESTS PASSED'
  );

}
