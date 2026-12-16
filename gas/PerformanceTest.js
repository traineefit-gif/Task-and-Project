
/**
 * ==========================================
 * MYTASK V2 - PERFORMANCE BENCHMARK
 * Version: 1.0.0
 * ==========================================
 *
 * Read-only performance testing.
 * No database modifications.
 */

function testMyTaskPerformance() {

  requireMyTaskUser_();

  const startedAt = Date.now();
  const results = [];

  let selectedTaskId = null;
  let selectedProjectId = null;

  Logger.log(
    '===== MYTASK V2 PERFORMANCE BENCHMARK ====='
  );

  Logger.log(
    'Started: ' + new Date().toISOString()
  );

  // ==========================================
  // BENCHMARK HELPER
  // ==========================================

  function benchmark(name, callback) {

    const start = Date.now();

    try {

      const data = callback();

      if (
        data &&
        data.success === false
      ) {
        throw new Error('API returned failure');
      }

      const elapsed = Date.now() - start;

      let rating;

      if (elapsed <= 300) {
        rating = 'EXCELLENT';
      } else if (elapsed <= 1000) {
        rating = 'FAST';
      } else if (elapsed <= 2000) {
        rating = 'ACCEPTABLE';
      } else if (elapsed <= 5000) {
        rating = 'SLOW';
      } else {
        rating = 'VERY SLOW';
      }

      results.push({
        name: name,
        milliseconds: elapsed,
        seconds: elapsed / 1000,
        rating: rating,
        success: true
      });

      Logger.log(
        'PASS | ' +
        name + ' | ' +
        elapsed + ' ms | ' +
        rating
      );

      return data;

    } catch (error) {

      const elapsed = Date.now() - start;

      results.push({
        name: name,
        milliseconds: elapsed,
        seconds: elapsed / 1000,
        rating: 'ERROR',
        success: false
      });

      Logger.log(
        'FAIL | ' +
        name + ' | ' +
        elapsed + ' ms | ' +
        error.message
      );

      return null;

    }

  }

  function skip(name, reason) {

    Logger.log(
      'SKIP | ' + name + ' | ' + reason
    );

    results.push({
      name: name,
      milliseconds: null,
      rating: 'SKIP',
      success: false
    });

  }

  // ==========================================
  // 01. AUTHENTICATION
  // ==========================================

  const user = benchmark(
    '01. Authentication',
    function() {
      myTaskResetAuthCache_();
      return requireMyTaskUser_();
    }
  );

  if (!user) {

    Logger.log(
      'BENCHMARK STOPPED: Authentication failed'
    );

    return;

  }

  Logger.log('User Role: ' + user.role);

  // ==========================================
  // 02. SUPABASE BASIC QUERY
  // ==========================================

  benchmark(
    '02. Supabase Basic Query',
    function() {

      return myTaskSupabaseGet_(
        'CD_Status',
        {
          select: 'ID_Status',
          limit: 1
        },
        true
      );

    }
  );

  // ==========================================
  // 03. MASTER DATA
  // ==========================================

  benchmark(
    '03. Master Data',
    function() {
      return getMasterData();
    }
  );

  // ==========================================
  // 04. DASHBOARD
  // ==========================================

  benchmark(
    '04. Dashboard',
    function() {
      return getMyTaskDashboard();
    }
  );

  // ==========================================
  // 05. MY TASK LIST
  // ==========================================

  const myTasks = benchmark(
    '05. My Task List - 25 rows',
    function() {

      return getMyTaskList({
        scope: 'my',
        page: 1,
        pageSize: 25
      });

    }
  );

  if (
    myTasks &&
    Array.isArray(myTasks.tasks) &&
    myTasks.tasks.length > 0
  ) {

    selectedTaskId =
      myTasks.tasks[0].ID_Task;

    Logger.log(
      'My Tasks Total: ' + myTasks.total
    );

    Logger.log(
      'Returned Rows: ' + myTasks.tasks.length
    );

  }

  // ==========================================
  // 06. ACCESSIBLE TASK LIST
  // ==========================================

  benchmark(
    '06. Accessible Task List - 25 rows',
    function() {

      return getMyTaskList({
        scope: 'accessible',
        page: 1,
        pageSize: 25
      });

    }
  );

  // ==========================================
  // 07. KANBAN DATA
  // ==========================================

  benchmark(
    '07. Kanban Data - All My Tasks',
    function() {

      const tasks = [];
      let page = 1;
      let totalPages = 1;

      do {

        const response = getMyTaskList({
          scope: 'my',
          page: page,
          pageSize: 100
        });

        if (
          !response ||
          response.success === false ||
          !Array.isArray(response.tasks)
        ) {
          throw new Error(
            'Invalid task list response'
          );
        }

        tasks.push.apply(
          tasks,
          response.tasks
        );

        totalPages =
          Number(response.totalPages) || 1;

        page++;

        if (page > 100) {
          throw new Error(
            'Benchmark page limit exceeded'
          );
        }

      } while (page <= totalPages);

      Logger.log(
        'Kanban Rows: ' + tasks.length
      );

      return tasks;

    }
  );

  // ==========================================
  // 08. TASK DETAIL
  // ==========================================

  if (selectedTaskId) {

    benchmark(
      '08. Task Detail',
      function() {

        return getMyTaskDetail(
          selectedTaskId
        );

      }
    );

  } else {

    skip(
      '08. Task Detail',
      'No accessible task'
    );

  }

  // ==========================================
  // 09. PROJECT LIST
  // ==========================================

  const projects = benchmark(
    '09. Project List - 25 rows',
    function() {

      return getMyTaskProjectList({
        scope: 'accessible',
        page: 1,
        pageSize: 25
      });

    }
  );

  if (
    projects &&
    Array.isArray(projects.projects) &&
    projects.projects.length > 0
  ) {

    selectedProjectId =
      projects.projects[0].ID_Project;

    Logger.log(
      'Projects Total: ' + projects.total
    );

  }

  // ==========================================
  // 10. PROJECT DETAIL
  // ==========================================

  if (selectedProjectId) {

    benchmark(
      '10. Project Detail',
      function() {

        return getMyTaskProjectDetail(
          selectedProjectId
        );

      }
    );

  } else {

    skip(
      '10. Project Detail',
      'No accessible project'
    );

  }

  // ==========================================
  // 11. COMMENTS
  // ==========================================

  if (selectedTaskId) {

    benchmark(
      '11. Task Comments',
      function() {

        return getMyTaskComments(
          'task',
          selectedTaskId,
          {
            page: 1,
            pageSize: 25
          }
        );

      }
    );

  } else {

    skip(
      '11. Task Comments',
      'No accessible task'
    );

  }

  // ==========================================
  // 12. ACTIVITY LOG
  // ==========================================

  if (selectedTaskId) {

    benchmark(
      '12. Task Activity Log',
      function() {

        return getMyTaskActivity(
          'task',
          selectedTaskId,
          {
            page: 1,
            pageSize: 25
          }
        );

      }
    );

  } else {

    skip(
      '12. Task Activity Log',
      'No accessible task'
    );

  }

  // ==========================================
  // 13. REPEATED AUTHENTICATION
  // ==========================================

  benchmark(
    '13. Authentication - Repeat',
    function() {
      return requireMyTaskUser_();
    }
  );

  // ==========================================
  // 14. REPEATED MASTER DATA
  // ==========================================

  benchmark(
    '14. Master Data - Repeat',
    function() {
      return getMasterData();
    }
  );

  // ==========================================
  // SUMMARY
  // ==========================================

  const passed = results.filter(
    item => item.success
  );

  const failed = results.filter(
    item => item.rating === 'ERROR'
  );

  const skipped = results.filter(
    item => item.rating === 'SKIP'
  );

  const sorted = passed.slice().sort(
    (a, b) =>
      b.milliseconds - a.milliseconds
  );

  Logger.log(
    '=========================================='
  );

  Logger.log(
    'PERFORMANCE RANKING - SLOWEST FIRST'
  );

  Logger.log(
    '=========================================='
  );

  sorted.forEach(function(item, index) {

    Logger.log(
      (index + 1) + '. ' +
      item.name + ' | ' +
      item.seconds.toFixed(3) + ' s | ' +
      item.rating
    );

  });

  const totalTime =
    Date.now() - startedAt;

  const averageTime = passed.length
    ? passed.reduce(
        (sum, item) =>
          sum + item.milliseconds,
        0
      ) / passed.length
    : 0;

  Logger.log(
    '=========================================='
  );

  Logger.log('Total Tests: ' + results.length);
  Logger.log('Passed: ' + passed.length);
  Logger.log('Failed: ' + failed.length);
  Logger.log('Skipped: ' + skipped.length);

  Logger.log(
    'Average Time: ' +
    averageTime.toFixed(0) + ' ms'
  );

  Logger.log(
    'Total Execution Time: ' +
    (totalTime / 1000).toFixed(3) + ' s'
  );

  Logger.log(
    '=========================================='
  );

  Logger.log(
    'RESULT: ' +
    (failed.length === 0
      ? 'COMPLETED'
      : 'COMPLETED WITH ERRORS')
  );

  return results;

}
