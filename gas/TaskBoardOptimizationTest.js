/**
 * MyTask V2 - Task Board Optimization Test
 * Version: 1.0.0
 *
 * READ ONLY
 */

function testMyTaskBoardOptimization() {

  const started = Date.now();

  const user = requireMyTaskUser_();

  let passed = 0;
  let failed = 0;

  const benchmarks = [];


  function assertTest(label, condition) {

    if (condition) {

      passed++;

      Logger.log('PASS | ' + label);

    } else {

      failed++;

      Logger.log('FAIL | ' + label);

    }

  }


  function normalizeObject(value) {

    if (Array.isArray(value)) {

      return value.map(normalizeObject);

    }

    if (
      value !== null &&
      typeof value === 'object'
    ) {

      const result = {};

      Object.keys(value)
        .sort()
        .forEach(function(key) {

          result[key] =
            normalizeObject(value[key]);

        });

      return result;

    }

    return value;

  }


  function sameData(a, b) {

    return JSON.stringify(
      normalizeObject(a)
    ) === JSON.stringify(
      normalizeObject(b)
    );

  }


  // Current paginated API

  function fetchPaginatedTasks(options) {

    let page = 1;

    let totalPages = 1;

    let total = 0;

    const tasks = [];

    do {

      if (page > 50) {

        throw new Error(
          'TEST_PAGE_LIMIT_EXCEEDED'
        );

      }

      const response = getMyTaskList({

        scope: options.scope || 'my',

        status: options.status || '',

        priority: options.priority || '',

        search: options.search || '',

        page: page,

        pageSize: 100

      });

      if (
        !response ||
        response.success !== true
      ) {

        throw new Error(
          'PAGINATED_API_FAILED'
        );

      }

      total = response.total;

      totalPages = response.totalPages;

      response.tasks.forEach(function(task) {

        tasks.push(task);

      });

      page++;

    } while (page <= totalPages);


    if (tasks.length !== total) {

      throw new Error(
        'PAGINATED_COUNT_MISMATCH'
      );

    }

    return {

      success: true,

      total: total,

      tasks: tasks

    };

  }


  // Comparison function

  function compareCase(name, options) {

    Logger.log(
      '--------------------------------'
    );

    Logger.log('CASE: ' + name);

    try {

      const oldStarted = Date.now();

      const oldResult =
        fetchPaginatedTasks(options);

      const oldTime =
        Date.now() - oldStarted;


      const newStarted = Date.now();

      const newResult =
        getMyTaskBoard(options);

      const newTime =
        Date.now() - newStarted;


      assertTest(

        name + ' | API success',

        newResult.success === true

      );


      assertTest(

        name + ' | Total count',

        oldResult.total ===
          newResult.total

      );


      assertTest(

        name + ' | Returned row count',

        oldResult.tasks.length ===
          newResult.tasks.length

      );


      assertTest(

        name + ' | Task IDs and ordering',

        sameData(

          oldResult.tasks.map(function(t) {
            return t.ID_Task;
          }),

          newResult.tasks.map(function(t) {
            return t.ID_Task;
          })

        )

      );


      assertTest(

        name + ' | All task field values',

        sameData(
          oldResult.tasks,
          newResult.tasks
        )

      );


      assertTest(

        name + ' | Read permission',

        newResult.tasks.every(function(t) {

          return myTaskCanReadTask_(
            user,
            t
          );

        })

      );


      assertTest(

        name + ' | No duplicate task IDs',

        new Set(

          newResult.tasks.map(function(t) {

            return t.ID_Task;

          })

        ).size === newResult.tasks.length

      );


      assertTest(

        name + ' | Waiting Reason preserved',

        newResult.tasks.every(function(t) {

          return Object.prototype
            .hasOwnProperty.call(
              t,
              'Waiting_Reason'
            );

        })

      );


      const improvement = oldTime > 0

        ? (
            (oldTime - newTime) /
            oldTime * 100
          )

        : 0;


      benchmarks.push({

        name: name,

        oldTime: oldTime,

        newTime: newTime,

        improvement: improvement

      });


      Logger.log(
        'TOTAL TASKS: ' + newResult.total
      );

      Logger.log(
        'PAGINATED TIME: ' + oldTime + ' ms'
      );

      Logger.log(
        'BULK RPC TIME: ' + newTime + ' ms'
      );

      Logger.log(

        'IMPROVEMENT: ' +
        improvement.toFixed(2) + '%'

      );

      return newResult;

    } catch (error) {

      failed++;

      Logger.log(

        'FAIL | ' + name +
        ' | ' + error.message

      );

      return null;

    }

  }


  Logger.log('================================');

  Logger.log('TASK BOARD OPTIMIZATION TEST');

  Logger.log('VERSION: 1.0.0');

  Logger.log('MODE: READ ONLY');

  Logger.log('ROLE: ' + user.role);

  Logger.log('================================');


  // 1. Scope tests

  const myResult = compareCase(

    'My Tasks',

    { scope: 'my' }

  );


  compareCase(

    'Related Tasks',

    { scope: 'related' }

  );


  compareCase(

    'Accessible Tasks',

    { scope: 'accessible' }

  );


  // 2. Status filters

  [

    'S01',
    'S02',
    'S05',
    'S03',
    'S04',
    'S06'

  ].forEach(function(statusId) {

    compareCase(

      'Status Filter - ' + statusId,

      {
        scope: 'accessible',
        status: statusId
      }

    );

  });


  // 3. Priority filters

  [

    'P01',
    'P02',
    'P03'

  ].forEach(function(priorityId) {

    compareCase(

      'Priority Filter - ' + priorityId,

      {
        scope: 'accessible',
        priority: priorityId
      }

    );

  });


  // 4. Search tests

  if (
    myResult &&
    myResult.tasks.length > 0
  ) {

    const sample = myResult.tasks[0];

    compareCase(

      'Search - Task ID',

      {
        scope: 'my',
        search: sample.ID_Task
      }

    );

  } else {

    assertTest(
      'Search test sample available',
      false
    );

  }


  compareCase(

    'Search - No Results',

    {
      scope: 'my',
      search: Utilities.getUuid()
    }

  );


  // 5. Permission protection

  if (user.role === 'Staff') {

    let blocked = false;

    try {

      getMyTaskBoard({
        scope: 'all'
      });

    } catch (error) {

      blocked = String(error.message)
        .includes('ACCESS_DENIED');

    }

    assertTest(

      'Staff cannot access all tasks',

      blocked

    );


    let rpcBlocked = false;

    try {

      myTaskSupabaseRpc_(

        'mytask_get_task_board_v2',

        {
          p_actor: {
            staffId: user.staffId,
            email: user.email,
            role: user.role
          },
          p_scope: 'all'
        }

      );

    } catch (error) {

      rpcBlocked = String(error.message)
        .includes('400');

    }

    assertTest(

      'SQL rejects Staff scope all',

      rpcBlocked

    );


    let forgedRoleBlocked = false;

    try {

      myTaskSupabaseRpc_(

        'mytask_get_task_board_v2',

        {
          p_actor: {
            staffId: user.staffId,
            email: user.email,
            role: 'Admin'
          },
          p_scope: 'all'
        }

      );

    } catch (error) {

      forgedRoleBlocked =
        String(error.message)
          .includes('400');

    }

    assertTest(

      'SQL rejects forged Admin role',

      forgedRoleBlocked

    );

  } else {

    compareCase(

      'Admin / Owner All Tasks',

      { scope: 'all' }

    );

  }


  // 6. Invalid filters

  let invalidStatusBlocked = false;

  try {

    getMyTaskBoard({
      status: 'S99'
    });

  } catch (error) {

    invalidStatusBlocked =
      String(error.message)
        .includes('INVALID_TASK_STATUS');

  }

  assertTest(

    'Invalid status rejected',

    invalidStatusBlocked

  );


  let invalidPriorityBlocked = false;

  try {

    getMyTaskBoard({
      priority: 'P99'
    });

  } catch (error) {

    invalidPriorityBlocked =
      String(error.message)
        .includes('INVALID_TASK_PRIORITY');

  }

  assertTest(

    'Invalid priority rejected',

    invalidPriorityBlocked

  );


  // 7. Repeat performance

  Logger.log('================================');

  Logger.log('BULK API REPEAT PERFORMANCE');

  Logger.log('================================');

  const repeatTimes = [];

  for (let i = 1; i <= 5; i++) {

    try {

      const testStarted = Date.now();

      const response = getMyTaskBoard({

        scope: 'my'

      });

      const elapsed =
        Date.now() - testStarted;

      repeatTimes.push(elapsed);

      assertTest(

        'Repeat API success - ' + i,

        response.success === true &&
        response.total ===
          response.tasks.length

      );

      Logger.log(

        'TEST ' + i +
        ' | ' + elapsed + ' ms' +
        ' | TASKS: ' + response.total

      );

    } catch (error) {

      failed++;

      Logger.log(

        'FAIL | Repeat API - ' + i +
        ' | ' + error.message

      );

    }

  }


  // 8. Performance summary

  Logger.log('================================');

  Logger.log('PERFORMANCE COMPARISON');

  Logger.log('================================');

  benchmarks.forEach(function(item) {

    Logger.log(

      item.name +
      ' | ' + item.oldTime + ' ms' +
      ' → ' + item.newTime + ' ms' +
      ' | ' +
      item.improvement.toFixed(2) +
      '% improvement'

    );

  });


  if (benchmarks.length > 0) {

    const oldAverage =

      benchmarks.reduce(function(sum, item) {

        return sum + item.oldTime;

      }, 0) / benchmarks.length;


    const newAverage =

      benchmarks.reduce(function(sum, item) {

        return sum + item.newTime;

      }, 0) / benchmarks.length;


    const improvement = oldAverage > 0

      ? (
          (oldAverage - newAverage) /
          oldAverage * 100
        )

      : 0;


    Logger.log(

      'PAGINATED AVERAGE: ' +
      Math.round(oldAverage) + ' ms'

    );

    Logger.log(

      'BULK RPC AVERAGE: ' +
      Math.round(newAverage) + ' ms'

    );

    Logger.log(

      'OVERALL IMPROVEMENT: ' +
      improvement.toFixed(2) + '%'

    );

  }


  if (repeatTimes.length > 0) {

    const average =

      repeatTimes.reduce(function(sum, time) {

        return sum + time;

      }, 0) / repeatTimes.length;


    const underOneSecond =

      repeatTimes.filter(function(time) {

        return time < 1000;

      }).length;


    Logger.log('--------------------------------');

    Logger.log(

      'LIVE BULK AVERAGE: ' +
      Math.round(average) + ' ms'

    );

    Logger.log(

      'FASTEST: ' +
      Math.min.apply(null, repeatTimes) +
      ' ms'

    );

    Logger.log(

      'SLOWEST: ' +
      Math.max.apply(null, repeatTimes) +
      ' ms'

    );

    Logger.log(

      'UNDER 1 SECOND: ' +
      underOneSecond + '/5'

    );

    Logger.log(

      'AVERAGE PERFORMANCE TARGET: ' +

      (average < 1000 ? 'MET' : 'NOT MET')

    );

    Logger.log(

      'ALL REQUESTS UNDER 1 SECOND: ' +

      (underOneSecond === 5
        ? 'MET'
        : 'NOT MET')

    );

  }


  // 9. Final summary

  Logger.log('================================');

  Logger.log('TASK BOARD TEST SUMMARY');

  Logger.log('================================');

  Logger.log(
    'COMPARISON CASES: ' +
    benchmarks.length
  );

  Logger.log(
    'TOTAL PASSED: ' + passed
  );

  Logger.log(
    'TOTAL FAILED: ' + failed
  );

  Logger.log(

    'EXECUTION TIME: ' +
    ((Date.now() - started) / 1000)
      .toFixed(2) +
    ' seconds'

  );

  Logger.log('================================');


  if (failed > 0) {

    throw new Error(
      'TASK BOARD OPTIMIZATION TEST FAILED'
    );

  }

  Logger.log(

    'ALL TASK BOARD OPTIMIZATION TESTS PASSED'

  );

}