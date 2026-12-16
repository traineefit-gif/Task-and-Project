
/**
 * MyTask V2
 * Cache Optimization Test
 * Version: 1.0.0
 *
 * No database modifications
 * Uses isolated temporary cache keys
 */

function testMyTaskCacheService() {

  requireMyTaskUser_();

  const started = Date.now();

  let passed = 0;
  let failed = 0;

  const prefix =
    'TEST:' + Utilities.getUuid();

  const keyA = prefix + ':A';
  const keyB = prefix + ':B';
  const keyC = prefix + ':C';

  const testKeys = [
    keyA,
    keyB,
    keyC
  ];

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

  function sameData(a, b) {

    return JSON.stringify(a) ===
      JSON.stringify(b);

  }

  Logger.log('================================');
  Logger.log('MYTASK V2 CACHE SERVICE TEST');
  Logger.log('VERSION: 1.0.0');
  Logger.log('MODE: TEMPORARY CACHE ONLY');
  Logger.log('================================');

  try {

    // TEST 1

    check('Cache key namespace correct', function() {

      return myTaskCacheKey_('MASTER:STATUS') ===
        'MYTASK_V2:V1:MASTER:STATUS';

    });


    // TEST 2

    check('Empty cache key rejected', function() {

      try {

        myTaskCacheKey_('');

        return false;

      } catch (error) {

        return error.message ===
          'INVALID_CACHE_KEY';

      }

    });


    // TEST 3

    check('Oversized cache key rejected', function() {

      try {

        myTaskCacheKey_('A'.repeat(251));

        return false;

      } catch (error) {

        return error.message ===
          'CACHE_KEY_TOO_LONG';

      }

    });


    // TEST 4

    check('Cache MISS returns null', function() {

      myTaskCacheRemove_(keyA);

      return myTaskCacheGet_(keyA) === null;

    });


    // TEST 5

    check('Cache PUT successful', function() {

      return myTaskCachePut_(
        keyA,
        { name: 'MyTask V2' },
        60
      );

    });


    // TEST 6

    check('Cache HIT returns correct object', function() {

      return sameData(

        myTaskCacheGet_(keyA),

        { name: 'MyTask V2' }

      );

    });


    // TEST 7

    check('Array data preserved', function() {

      const rows = [

        { ID_Status: 'S01' },

        { ID_Status: 'S02' }

      ];

      return myTaskCachePut_(keyB, rows, 60) &&
        sameData(
          myTaskCacheGet_(keyB),
          rows
        );

    });


    // TEST 8

    check('Multilingual data preserved', function() {

      const value = {

        TH: 'ทดสอบระบบ',

        EN: 'System Test',

        JP: 'システムテスト'

      };

      return myTaskCachePut_(keyC, value, 60) &&
        sameData(
          myTaskCacheGet_(keyC),
          value
        );

    });


    // TEST 9

    check('Cache remove successful', function() {

      return myTaskCacheRemove_(keyA) &&
        myTaskCacheGet_(keyA) === null;

    });


    // TEST 10

    check('Remove multiple cache keys', function() {

      return myTaskCacheRemoveAll_(
        [keyB, keyC]
      ) &&
        myTaskCacheGet_(keyB) === null &&
        myTaskCacheGet_(keyC) === null;

    });


    // TEST 11

    check('Invalid TTL rejected', function() {

      try {

        myTaskCachePut_(
          keyA,
          { test: true },
          0
        );

        return false;

      } catch (error) {

        return error.message ===
          'INVALID_CACHE_TTL';

      }

    });


    // TEST 12

    check('Oversized value not cached', function() {

      myTaskCacheRemove_(keyA);

      return myTaskCachePut_(
        keyA,
        'A'.repeat(100001),
        60
      ) === false &&
        myTaskCacheGet_(keyA) === null;

    });


    // TEST 13

    check('Invalid JSON safely removed', function() {

      CacheService.getScriptCache().put(

        myTaskCacheKey_(keyA),

        '{invalid-json',

        60

      );

      return myTaskCacheGet_(keyA) === null &&
        CacheService.getScriptCache().get(
          myTaskCacheKey_(keyA)
        ) === null;

    });


    // TEST 14

    check('Remember loads on cache MISS', function() {

      myTaskCacheRemove_(keyA);

      let calls = 0;

      const result = myTaskCacheRemember_(

        keyA,

        60,

        function() {

          calls++;

          return { value: 100 };

        }

      );

      return calls === 1 &&
        result.value === 100;

    });


    // TEST 15

    check('Remember skips loader on HIT', function() {

      myTaskCachePut_(
        keyA,
        { value: 100 },
        60
      );

      let calls = 0;

      const result = myTaskCacheRemember_(

        keyA,

        60,

        function() {

          calls++;

          return { value: 200 };

        }

      );

      return calls === 0 &&
        result.value === 100;

    });


    // TEST 16

    check('Invalid cached data is reloaded', function() {

      myTaskCachePut_(
        keyA,
        { invalid: true },
        60
      );

      let calls = 0;

      const result = myTaskCacheRemember_(

        keyA,

        60,

        function() {

          calls++;

          return [1, 2, 3];

        },

        Array.isArray

      );

      return calls === 1 &&
        sameData(result, [1, 2, 3]);

    });


    // TEST 17

    check('Invalid source data not cached', function() {

      myTaskCacheRemove_(keyA);

      try {

        myTaskCacheRemember_(

          keyA,

          60,

          function() {

            return { invalid: true };

          },

          Array.isArray

        );

        return false;

      } catch (error) {

        return error.message ===
          'INVALID_CACHE_SOURCE_DATA' &&
          myTaskCacheGet_(keyA) === null;

      }

    });


    // TEST 18

    check('Loader error is propagated', function() {

      myTaskCacheRemove_(keyA);

      try {

        myTaskCacheRemember_(

          keyA,

          60,

          function() {

            throw new Error('TEST_SOURCE_ERROR');

          }

        );

        return false;

      } catch (error) {

        return error.message ===
          'TEST_SOURCE_ERROR' &&
          myTaskCacheGet_(keyA) === null;

      }

    });


    // TEST 19

    check('Cache invalidation reloads fresh data', function() {

      myTaskCachePut_(
        keyA,
        { value: 100 },
        60
      );

      myTaskCacheRemove_(keyA);

      const result = myTaskCacheRemember_(

        keyA,

        60,

        function() {

          return { value: 200 };

        }

      );

      return result.value === 200 &&
        myTaskCacheGet_(keyA).value === 200;

    });


    // TEST 20

    check('Cache expiration works', function() {

      myTaskCachePut_(
        keyB,
        { expires: true },
        1
      );

      Utilities.sleep(2500);

      return myTaskCacheGet_(keyB) === null;

    });


    // PERFORMANCE TEST

    Logger.log('================================');
    Logger.log('CACHE READ PERFORMANCE');
    Logger.log('================================');

    myTaskCachePut_(

      keyC,

      {
        statuses: ['S01', 'S02', 'S05'],
        priorities: ['P01', 'P02', 'P03'],
        categories: ['C01', 'C02', 'C03']
      },

      60

    );

    const times = [];

    for (let i = 1; i <= 5; i++) {

      const start = Date.now();

      const value = myTaskCacheGet_(keyC);

      const elapsed = Date.now() - start;

      times.push(elapsed);

      Logger.log(

        'CACHE HIT ' + i +
        ' | ' + elapsed + ' ms' +
        ' | ' + (value !== null ? 'OK' : 'MISS')

      );

    }

    const average = times.reduce(

      function(sum, time) {

        return sum + time;

      },

      0

    ) / times.length;

    Logger.log(
      'AVERAGE CACHE READ: ' +
      average.toFixed(2) + ' ms'
    );

  } finally {

    // Remove temporary test data.

    myTaskCacheRemoveAll_(testKeys);

  }

  Logger.log('================================');
  Logger.log('CACHE SERVICE TEST SUMMARY');
  Logger.log('================================');

  Logger.log('TOTAL TESTS: ' + (passed + failed));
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
      'CACHE SERVICE TEST FAILED'
    );

  }

  Logger.log('ALL CACHE SERVICE TESTS PASSED');
  Logger.log('================================');

}
