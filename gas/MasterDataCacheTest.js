
/**
 * MyTask V2
 * Master Data Cache Comparison Test
 * Version: 1.0.0
 *
 * No database modifications
 */


function testMyTaskMasterDataCache() {

  // เทสต์นี้ล้างแคช master data ของระบบจริง
  // จึงจำกัดเฉพาะ Admin และ Owner

  const testUser = requireMyTaskUser_();

  if (!myTaskCanAccessAll_(testUser)) {
    throw new Error('ACCESS_DENIED: ADMIN_ONLY_TEST');
  }

  const started = Date.now();

  let passed = 0;
  let failed = 0;

  const keys = MYTASK_CONFIG.CACHE.KEYS;

  const cacheKeys = Object.values(keys);

  function check(name, callback) {

    try {

      if (!callback()) {

        throw new Error('Unexpected result');

      }

      passed++;

      Logger.log('PASS | ' + name);

    } catch (error) {

      failed++;

      Logger.log(

        'FAIL | ' + name +
        ' | ' + error.message

      );

    }

  }


  function normalize(value) {

    if (Array.isArray(value)) {

      return value.map(normalize);

    }

    if (
      value !== null &&
      typeof value === 'object'
    ) {

      const result = {};

      Object.keys(value)
        .sort()
        .forEach(function(key) {

          result[key] = normalize(value[key]);

        });

      return result;

    }

    return value;

  }


  function sameData(a, b) {

    return JSON.stringify(normalize(a)) ===
      JSON.stringify(normalize(b));

  }


  Logger.log('================================');
  Logger.log('MASTER DATA CACHE COMPARISON TEST');
  Logger.log('VERSION: 1.0.0');
  Logger.log('MODE: READ ONLY DATABASE');
  Logger.log('================================');


  // ========================================
  // 1. DIRECT SUPABASE BENCHMARK
  // ========================================

  const freshStart = Date.now();

  const fresh = myTaskGetFreshMasterData_();

  const freshTime = Date.now() - freshStart;

  Logger.log(
    'DIRECT SUPABASE: ' + freshTime + ' ms'
  );


  // TEST 1

  check('Direct source readable', function() {

    return Array.isArray(fresh.statuses) &&
      Array.isArray(fresh.priorities) &&
      Array.isArray(fresh.categories);

  });


  // ========================================
  // 2. CACHE INVALIDATION
  // ========================================

  // TEST 2

  check('Master Data cache invalidated', function() {

    return myTaskInvalidateMasterDataCache_();

  });


  // TEST 3

  check('All cache keys are empty', function() {

    return cacheKeys.every(function(key) {

      return myTaskCacheGet_(key) === null;

    });

  });


  // ========================================
  // 3. CACHE MISS BENCHMARK
  // ========================================

  const coldStart = Date.now();

  const cold = getMasterData();

  const coldTime = Date.now() - coldStart;

  Logger.log(
    'COLD CACHE: ' + coldTime + ' ms'
  );


  // TEST 4

  check('Cold cache matches direct source', function() {

    return sameData(fresh, cold);

  });


  // TEST 5

  check('Status cache populated', function() {

    return sameData(

      myTaskCacheGet_(keys.STATUS),

      fresh.statuses

    );

  });


  // TEST 6

  check('Priority cache populated', function() {

    return sameData(

      myTaskCacheGet_(keys.PRIORITY),

      fresh.priorities

    );

  });


  // TEST 7

  check('Category cache populated', function() {

    return sameData(

      myTaskCacheGet_(keys.CATEGORY),

      fresh.categories

    );

  });


  // ========================================
  // 4. CACHE HIT BENCHMARK
  // ========================================

  const warmStart = Date.now();

  const warm = getMasterData();

  const warmTime = Date.now() - warmStart;

  Logger.log(
    'WARM CACHE: ' + warmTime + ' ms'
  );


  // TEST 8

  check('Warm cache matches direct source', function() {

    return sameData(fresh, warm);

  });


  // TEST 9

  check('Cold and warm data identical', function() {

    return sameData(cold, warm);

  });


  // TEST 10

  check('Status API data preserved', function() {

    return sameData(
      getStatusList(),
      fresh.statuses
    );

  });


  // TEST 11

  check('Priority API data preserved', function() {

    return sameData(
      getPriorityList(),
      fresh.priorities
    );

  });


  // TEST 12

  check('Category API data preserved', function() {

    return sameData(
      getTaskCategoryList(),
      fresh.categories
    );

  });


  // ========================================
  // 5. STATUS REGRESSION
  // ========================================

  // TEST 13

  check('All six statuses preserved', function() {

    return warm.statuses.length === 6 &&
      warm.statuses.map(function(row) {

        return row.ID_Status;

      }).join(',') ===
        MYTASK_CONFIG.STATUS_ORDER.join(',');

  });


  // TEST 14

  check('Kanban columns preserved', function() {

    return getKanbanStatusList()
      .map(function(row) {

        return row.ID_Status;

      }).join(',') ===
        MYTASK_CONFIG.KANBAN_STATUS.join(',');

  });


  // TEST 15

  check('Waiting status preserved', function() {

    const row = getStatusById_('S05');

    return row !== null &&
      row.Status_Name === 'Waiting';

  });


  // TEST 16

  check('Cancel status preserved', function() {

    const row = getStatusById_('S06');

    return row !== null &&
      row.Status_Name === 'Cancel';

  });


  // TEST 17

  check('Unknown status returns null', function() {

    return getStatusById_('S99') === null;

  });


  // ========================================
  // 6. DATA VALIDATION TESTS
  // ========================================

  // TEST 18

  check('Invalid master data rejected', function() {

    return !myTaskValidateMasterRows_(

      { invalid: true },

      'ID_Status',

      'Status_Name'

    );

  });


  // TEST 19

  check('Duplicate master IDs rejected', function() {

    return !myTaskValidateMasterRows_(

      [

        {
          ID_Status: 'S01',
          Status_Name: 'NotStart',
          Sort_Order: 1
        },

        {
          ID_Status: 'S01',
          Status_Name: 'Duplicate',
          Sort_Order: 2
        }

      ],

      'ID_Status',

      'Status_Name'

    );

  });


  // TEST 20

  check('Missing master fields rejected', function() {

    return !myTaskValidateMasterRows_(

      [{ ID_Status: 'S01' }],

      'ID_Status',

      'Status_Name'

    );

  });


  // ========================================
  // 7. INVALIDATION AND RELOAD
  // ========================================

  // TEST 21

  check('Cache invalidation and reload works', function() {

    if (!myTaskInvalidateMasterDataCache_()) {

      return false;

    }

    if (!cacheKeys.every(function(key) {

      return myTaskCacheGet_(key) === null;

    })) {

      return false;

    }

    const reloaded = getMasterData();

    return sameData(fresh, reloaded);

  });


  // TEST 22

  check('All caches restored after reload', function() {

    return sameData(
      myTaskCacheGet_(keys.STATUS),
      fresh.statuses
    ) && sameData(
      myTaskCacheGet_(keys.PRIORITY),
      fresh.priorities
    ) && sameData(
      myTaskCacheGet_(keys.CATEGORY),
      fresh.categories
    );

  });


  // ========================================
  // 8. REPEAT PERFORMANCE
  // ========================================

  Logger.log('================================');
  Logger.log('WARM CACHE REPEAT PERFORMANCE');
  Logger.log('================================');

  const times = [];

  for (let i = 1; i <= 5; i++) {

    const start = Date.now();

    const result = getMasterData();

    const elapsed = Date.now() - start;

    times.push(elapsed);

    check(

      'Repeat data match - ' + i,

      function() {

        return sameData(fresh, result);

      }

    );

    Logger.log(

      'WARM REQUEST ' + i +
      ' | ' + elapsed + ' ms'

    );

  }


  const average = times.reduce(

    function(sum, time) {

      return sum + time;

    },

    0

  ) / times.length;


  const improvement = freshTime > 0

    ? (freshTime - average) /
      freshTime * 100

    : 0;


  const under100ms = times.filter(
    function(time) {

      return time < 100;

    }
  ).length;


  Logger.log('================================');
  Logger.log('PERFORMANCE SUMMARY');
  Logger.log('================================');

  Logger.log(
    'DIRECT SUPABASE: ' + freshTime + ' ms'
  );

  Logger.log(
    'COLD CACHE: ' + coldTime + ' ms'
  );

  Logger.log(
    'FIRST WARM CACHE: ' + warmTime + ' ms'
  );

  Logger.log(
    'WARM AVERAGE: ' +
    average.toFixed(2) + ' ms'
  );

  Logger.log(
    'FASTEST: ' +
    Math.min.apply(null, times) + ' ms'
  );

  Logger.log(
    'SLOWEST: ' +
    Math.max.apply(null, times) + ' ms'
  );

  Logger.log(
    'IMPROVEMENT: ' +
    improvement.toFixed(2) + '%'
  );

  Logger.log(
    'UNDER 100 MS: ' + under100ms + '/5'
  );

  Logger.log(

    'PERFORMANCE TARGET: ' +

    (average < 100 ? 'MET' : 'NOT MET')

  );


  Logger.log('================================');
  Logger.log('MASTER DATA CACHE TEST SUMMARY');
  Logger.log('================================');

  Logger.log(
    'TOTAL TESTS: ' + (passed + failed)
  );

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
      'MASTER DATA CACHE TEST FAILED'
    );

  }

  Logger.log(
    'ALL MASTER DATA CACHE TESTS PASSED'
  );

  Logger.log('================================');

}
