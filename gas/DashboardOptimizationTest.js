
/**
 * MyTask V2
 * Dashboard Optimization Test
 * Version: 1.1.0
 * Mode: READ ONLY
 *
 * Compare:
 * Legacy Dashboard API
 * Optimized Production Dashboard API
 */


// ==========================================
// 01. OPTIMIZED DASHBOARD TEST API
// ==========================================

function myTaskGetOptimizedDashboardTest_() {

  return getMyTaskDashboard();

}


// ==========================================
// 02. NORMALIZE OBJECTS
// ==========================================

function myTaskDashboardTestNormalize_(value) {

  if (Array.isArray(value)) {

    return value.map(
      myTaskDashboardTestNormalize_
    );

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
          myTaskDashboardTestNormalize_(
            value[key]
          );

      });

    return result;

  }


  return value;

}


// ==========================================
// 03. MAIN OPTIMIZATION COMPARISON TEST
// ==========================================

function testMyTaskDashboardOptimization() {

  const startedAt = Date.now();

  let passed = 0;

  let failed = 0;


  const user = requireMyTaskUser_();


  Logger.log('================================');
  Logger.log('DASHBOARD OPTIMIZATION TEST');
  Logger.log('VERSION: 1.1.0');
  Logger.log('MODE: READ ONLY');
  Logger.log('ROLE: ' + user.role);


  // VERIFY ACTIVE PRODUCTION BACKEND

  const activeBackend =
    getMyTaskDashboard.toString().includes(
      'myTaskBuildOptimizedDashboard_'
    );


  Logger.log(

    'ACTIVE BACKEND: ' +

    (activeBackend ? 'OPTIMIZED RPC' : 'UNKNOWN')

  );


  if (!activeBackend) {

    throw new Error(
      'OPTIMIZED_DASHBOARD_BACKEND_NOT_ACTIVE'
    );

  }


  Logger.log('================================');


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


  function equal(a, b) {

    return JSON.stringify(

      myTaskDashboardTestNormalize_(a)

    ) === JSON.stringify(

      myTaskDashboardTestNormalize_(b)

    );

  }


  function compare(label, oldValue, newValue) {

    const matched =

      oldValue !== undefined &&

      newValue !== undefined &&

      equal(oldValue, newValue);


    check(label, matched);


    if (!matched) {

      Logger.log(

        'LEGACY TYPE: ' + typeof oldValue

      );

      Logger.log(

        'OPTIMIZED TYPE: ' + typeof newValue

      );

    }

  }


  // ========================================
  // 01. LEGACY TASK DATA
  // ========================================

  const legacyTasks = myTaskFetchTaskRows_(

    user,

    {
      scope: 'accessible',
      status: '',
      priority: ''
    }

  );


  // ========================================
  // 02. LEGACY PROJECT DATA
  // ========================================

  const legacyProjects = myTaskProjectPaged_(

    'TD_Project',

    {

      select: [

        'ID_Project',
        'Person_In_Charge',
        'Related_Person_In_Charge',
        'ID_Status',
        'Due_Date'

      ].join(','),

      order: 'ID_Project.asc'

    },

    function(project) {

      return myTaskCanReadProject_(
        user,
        project
      );

    }

  );


  // ========================================
  // 03. OPTIMIZED SNAPSHOT
  // ========================================

  const snapshotStart = Date.now();

  const snapshot =
    myTaskDashboardSnapshot_(user);

  const snapshotTime =
    Date.now() - snapshotStart;


  Logger.log(

    'SNAPSHOT TIME: ' +
    snapshotTime +
    ' ms'

  );


  // ========================================
  // 04. SNAPSHOT VALIDATION
  // ========================================

  check(

    'Snapshot API success',

    snapshot.success === true

  );


  check(

    'Snapshot role matches',

    snapshot.role === user.role

  );


  compare(

    'Accessible task count',

    legacyTasks.length,

    snapshot.taskCount

  );


  compare(

    'Accessible project count',

    legacyProjects.length,

    snapshot.projectCount

  );


  compare(

    'Task IDs and ordering',

    legacyTasks.map(t => t.ID_Task),

    snapshot.tasks.map(t => t.ID_Task)

  );


  compare(

    'Project IDs and ordering',

    legacyProjects.map(p => p.ID_Project),

    snapshot.projects.map(p => p.ID_Project)

  );


  compare(

    'All task field values',

    legacyTasks,

    snapshot.tasks

  );


  compare(

    'All project field values',

    legacyProjects,

    snapshot.projects

  );


  check(

    'All task permissions valid',

    snapshot.tasks.every(function(task) {

      return myTaskCanReadTask_(
        user,
        task
      );

    })

  );


  check(

    'All project permissions valid',

    snapshot.projects.every(function(project) {

      return myTaskCanReadProject_(
        user,
        project
      );

    })

  );


  check(

    'No duplicate task IDs',

    new Set(

      snapshot.tasks.map(t => t.ID_Task)

    ).size === snapshot.tasks.length

  );


  check(

    'No duplicate project IDs',

    new Set(

      snapshot.projects.map(p => p.ID_Project)

    ).size === snapshot.projects.length

  );


  check(

    'Waiting Reason field preserved',

    snapshot.tasks.every(function(task) {

      return Object.prototype.hasOwnProperty.call(

        task,

        'Waiting_Reason'

      );

    })

  );


  // ========================================
  // 05. LEGACY DASHBOARD PERFORMANCE
  // ========================================

  Logger.log('--------------------------------');
  Logger.log('LEGACY DASHBOARD');


  const oldStart = Date.now();


  // CALL LEGACY API DIRECTLY

  const legacyDashboard =
    myTaskGetLegacyDashboard_();


  const oldTime =
    Date.now() - oldStart;


  Logger.log(

    'LEGACY TIME: ' +
    oldTime +
    ' ms'

  );


  // ========================================
  // 06. OPTIMIZED PRODUCTION PERFORMANCE
  // ========================================

  Logger.log('--------------------------------');
  Logger.log('OPTIMIZED PRODUCTION DASHBOARD');


  const newStart = Date.now();


  // CALL REAL PRODUCTION API

  const optimizedDashboard =
    myTaskGetOptimizedDashboardTest_();


  const newTime =
    Date.now() - newStart;


  Logger.log(

    'OPTIMIZED TIME: ' +
    newTime +
    ' ms'

  );


  // ========================================
  // 07. DASHBOARD RESULT COMPARISON
  // ========================================

  check(

    'Dashboard API success',

    legacyDashboard.success === true &&

    optimizedDashboard.success === true

  );


  compare(

    'Dashboard date',

    legacyDashboard.today,

    optimizedDashboard.today

  );


  compare(

    'Dashboard role',

    legacyDashboard.role,

    optimizedDashboard.role

  );


  compare(

    'My Tasks summary',

    legacyDashboard.myTasks,

    optimizedDashboard.myTasks

  );


  compare(

    'Related Tasks summary',

    legacyDashboard.relatedTasks,

    optimizedDashboard.relatedTasks

  );


  compare(

    'Accessible Tasks summary',

    legacyDashboard.accessibleTasks,

    optimizedDashboard.accessibleTasks

  );


  compare(

    'Projects summary',

    legacyDashboard.projects,

    optimizedDashboard.projects

  );


  compare(

    'Overdue Tasks list',

    legacyDashboard.overdueTasks,

    optimizedDashboard.overdueTasks

  );


  compare(

    'Due Today Tasks list',

    legacyDashboard.dueTodayTasks,

    optimizedDashboard.dueTodayTasks

  );


  compare(

    'Upcoming Tasks list',

    legacyDashboard.upcomingTasks,

    optimizedDashboard.upcomingTasks

  );


  // ========================================
  // 08. REPEAT PRODUCTION PERFORMANCE TEST
  // ========================================

  const times = [];


  Logger.log('--------------------------------');

  Logger.log(
    'OPTIMIZED REPEAT PERFORMANCE'
  );


  for (let i = 1; i <= 5; i++) {

    const start = Date.now();


    const result =
      myTaskGetOptimizedDashboardTest_();


    const elapsed =
      Date.now() - start;


    times.push(elapsed);


    check(

      'Repeat API success - ' + i,

      result.success === true

    );


    Logger.log(

      'TEST ' + i +

      ' | ' + elapsed + ' ms'

    );

  }


  // ========================================
  // 09. PERFORMANCE CALCULATION
  // ========================================

  const average = times.reduce(

    (sum, time) => sum + time,

    0

  ) / times.length;


  const improvement = oldTime > 0

    ? (oldTime - newTime) /
      oldTime * 100

    : 0;


  const fastest = Math.min(...times);

  const slowest = Math.max(...times);


  const underOneSecond = times.filter(

    time => time < 1000

  ).length;


  // ========================================
  // 10. FINAL SUMMARY
  // ========================================

  Logger.log('================================');

  Logger.log(
    'DASHBOARD OPTIMIZATION SUMMARY'
  );

  Logger.log('================================');


  Logger.log(

    'ACTIVE BACKEND: OPTIMIZED RPC'

  );


  Logger.log(

    'MY TASKS: ' +

    optimizedDashboard.myTasks.total

  );


  Logger.log(

    'RELATED TASKS: ' +

    optimizedDashboard.relatedTasks.total

  );


  Logger.log(

    'ACCESSIBLE TASKS: ' +

    optimizedDashboard.accessibleTasks.total

  );


  Logger.log(

    'ACCESSIBLE PROJECTS: ' +

    optimizedDashboard.projects.total

  );


  Logger.log(

    'LEGACY TIME: ' +
    oldTime +
    ' ms'

  );


  Logger.log(

    'OPTIMIZED TIME: ' +
    newTime +
    ' ms'

  );


  Logger.log(

    'IMPROVEMENT: ' +

    improvement.toFixed(2) +

    '%'

  );


  Logger.log(

    'AVERAGE: ' +

    average.toFixed(0) +

    ' ms'

  );


  Logger.log(

    'FASTEST: ' +

    fastest +

    ' ms'

  );


  Logger.log(

    'SLOWEST: ' +

    slowest +

    ' ms'

  );


  Logger.log(

    'UNDER 1 SECOND: ' +

    underOneSecond +

    '/5'

  );


  Logger.log(

    'AVERAGE PERFORMANCE TARGET: ' +

    (average < 1000 ? 'PASS' : 'NOT MET')

  );


  Logger.log(

    'ALL REQUESTS UNDER 1 SECOND: ' +

    (underOneSecond === times.length
      ? 'PASS'
      : 'NOT MET')

  );


  Logger.log('--------------------------------');


  Logger.log(

    'TOTAL PASSED: ' + passed

  );


  Logger.log(

    'TOTAL FAILED: ' + failed

  );


  Logger.log(

    'EXECUTION TIME: ' +

    ((Date.now() - startedAt) / 1000)

      .toFixed(2) +

    ' seconds'

  );


  Logger.log('================================');


  if (failed > 0) {

    throw new Error(

      'DASHBOARD OPTIMIZATION TEST FAILED'

    );

  }


  Logger.log(

    'ALL DASHBOARD OPTIMIZATION TESTS PASSED'

  );

}


// ==========================================
// 04. LIVE DASHBOARD PERFORMANCE TEST
// PRODUCTION API ONLY
// ==========================================

function testMyTaskLiveDashboardPerformance() {

  requireMyTaskUser_();

  Logger.log('================================');

  Logger.log(
    'LIVE DASHBOARD API PERFORMANCE TEST'
  );

  Logger.log('================================');


  const activeBackend =
    getMyTaskDashboard.toString().includes(
      'myTaskBuildOptimizedDashboard_'
    );


  Logger.log(

    'ACTIVE BACKEND: ' +

    (activeBackend ? 'OPTIMIZED RPC' : 'UNKNOWN')

  );


  if (!activeBackend) {

    throw new Error(
      'OPTIMIZED_DASHBOARD_BACKEND_NOT_ACTIVE'
    );

  }


  const times = [];


  for (let i = 1; i <= 5; i++) {

    const start = Date.now();

    const result = getMyTaskDashboard();

    const elapsed = Date.now() - start;


    if (
      !result ||
      result.success !== true ||
      !result.myTasks ||
      !result.relatedTasks ||
      !result.accessibleTasks ||
      !result.projects ||
      !Array.isArray(result.overdueTasks) ||
      !Array.isArray(result.dueTodayTasks) ||
      !Array.isArray(result.upcomingTasks)
    ) {

      throw new Error(
        'INVALID_LIVE_DASHBOARD_RESPONSE'
      );

    }


    times.push(elapsed);


    Logger.log(

      'TEST ' + i +

      ' | ' + elapsed + ' ms' +

      ' | MY TASKS: ' +

      result.myTasks.total +

      ' | PROJECTS: ' +

      result.projects.total

    );

  }


  const average = times.reduce(

    (sum, time) => sum + time,

    0

  ) / times.length;


  Logger.log('================================');


  Logger.log(

    'AVERAGE: ' +

    average.toFixed(0) +

    ' ms'

  );


  Logger.log(

    'FASTEST: ' +

    Math.min(...times) +

    ' ms'

  );


  Logger.log(

    'SLOWEST: ' +

    Math.max(...times) +

    ' ms'

  );


  Logger.log(

    'UNDER 1 SECOND: ' +

    times.filter(time => time < 1000).length +

    '/5'

  );


  Logger.log(

    'AVERAGE TARGET: ' +

    (average < 1000 ? 'PASS' : 'NOT MET')

  );


  Logger.log('================================');

  Logger.log(
    'LIVE DASHBOARD PERFORMANCE TEST COMPLETED'
  );

}
