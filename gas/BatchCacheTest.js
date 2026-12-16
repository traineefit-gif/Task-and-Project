
/**
 * MyTask V2
 * Batch Cache Test
 * Version: 1.0.0
 *
 * No database modifications
 */

function testMyTaskBatchCache() {

  requireMyTaskUser_();

  let passed = 0;
  let failed = 0;

  const prefix = 'TEST:BATCH:' +
    Utilities.getUuid();

  const keyA = prefix + ':A';
  const keyB = prefix + ':B';
  const keyC = prefix + ':C';

  const keys = [keyA, keyB, keyC];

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

  Logger.log('================================');
  Logger.log('MYTASK V2 BATCH CACHE TEST');
  Logger.log('================================');

  try {

    // TEST 1

    check('Empty key list supported', function() {

      return Object.keys(
        myTaskCacheGetAll_([])
      ).length === 0;

    });

    // TEST 2

    check('Invalid key list rejected', function() {

      try {

        myTaskCacheGetAll_('INVALID');

        return false;

      } catch (error) {

        return error.message ===
          'INVALID_CACHE_KEYS';

      }

    });

    // TEST 3

    check('Batch cache MISS', function() {

      myTaskCacheRemoveAll_(keys);

      return Object.keys(
        myTaskCacheGetAll_(keys)
      ).length === 0;

    });

    // TEST 4

    check('Batch cache HIT', function() {

      myTaskCachePut_(keyA, { value: 1 }, 60);
      myTaskCachePut_(keyB, { value: 2 }, 60);
      myTaskCachePut_(keyC, { value: 3 }, 60);

      const data = myTaskCacheGetAll_(keys);

      return data[keyA].value === 1 &&
        data[keyB].value === 2 &&
        data[keyC].value === 3;

    });

    // TEST 5

    check('Partial cache HIT supported', function() {

      myTaskCacheRemove_(keyB);

      const data = myTaskCacheGetAll_(keys);

      return data[keyA].value === 1 &&
        data[keyB] === undefined &&
        data[keyC].value === 3;

    });

    // TEST 6

    check('Multilingual values preserved', function() {

      const value = {
        TH: 'ทดสอบระบบ',
        EN: 'System Test',
        JP: 'システムテスト'
      };

      myTaskCachePut_(keyB, value, 60);

      const data = myTaskCacheGetAll_(keys);

      return JSON.stringify(data[keyB]) ===
        JSON.stringify(value);

    });

    // TEST 7

    check('Invalid JSON handled safely', function() {

      CacheService.getScriptCache().put(
        myTaskCacheKey_(keyB),
        '{invalid-json',
        60
      );

      const data = myTaskCacheGetAll_(keys);

      return data[keyB] === undefined &&
        data[keyA].value === 1 &&
        data[keyC].value === 3 &&
        myTaskCacheGet_(keyB) === null;

    });

    // TEST 8

    check('Batch and individual values match', function() {

      myTaskCachePut_(keyB, { value: 2 }, 60);

      const data = myTaskCacheGetAll_(keys);

      return keys.every(function(key) {

        return JSON.stringify(data[key]) ===
          JSON.stringify(myTaskCacheGet_(key));

      });

    });

    // TEST 9

    check('Batch invalidation works', function() {

      myTaskCacheRemoveAll_(keys);

      return Object.keys(
        myTaskCacheGetAll_(keys)
      ).length === 0;

    });

    // TEST 10

    check('Batch reload after invalidation', function() {

      myTaskCachePut_(keyA, { value: 100 }, 60);
      myTaskCachePut_(keyB, { value: 200 }, 60);
      myTaskCachePut_(keyC, { value: 300 }, 60);

      const data = myTaskCacheGetAll_(keys);

      return data[keyA].value === 100 &&
        data[keyB].value === 200 &&
        data[keyC].value === 300;

    });

    // PERFORMANCE TEST

    Logger.log('================================');
    Logger.log('BATCH CACHE PERFORMANCE');
    Logger.log('================================');

    const singleTimes = [];
    const batchTimes = [];

    for (let i = 1; i <= 5; i++) {

      let start = Date.now();

      const single = keys.map(function(key) {
        return myTaskCacheGet_(key);
      });

      const singleTime = Date.now() - start;

      start = Date.now();

      const batch = myTaskCacheGetAll_(keys);

      const batchTime = Date.now() - start;

      singleTimes.push(singleTime);
      batchTimes.push(batchTime);

      check('Performance data match - ' + i, function() {

        return keys.every(function(key, index) {

          return single[index] != null &&
            batch[key] != null &&
            JSON.stringify(single[index]) ===
            JSON.stringify(batch[key]);

        });

      });

      Logger.log(
        'TEST ' + i +
        ' | SINGLE: ' + singleTime + ' ms' +
        ' | BATCH: ' + batchTime + ' ms'
      );

    }

    function average(times) {

      return times.reduce(function(sum, time) {

        return sum + time;

      }, 0) / times.length;

    }

    const singleAvg = average(singleTimes);
    const batchAvg = average(batchTimes);

    Logger.log(
      'SINGLE AVERAGE: ' +
      singleAvg.toFixed(2) + ' ms'
    );

    Logger.log(
      'BATCH AVERAGE: ' +
      batchAvg.toFixed(2) + ' ms'
    );

    const improvement = singleAvg > 0
      ? (singleAvg - batchAvg) / singleAvg * 100
      : 0;

    Logger.log(
      'IMPROVEMENT: ' +
      improvement.toFixed(2) + '%'
    );

  } finally {

    myTaskCacheRemoveAll_(keys);

  }

  Logger.log('================================');
  Logger.log('BATCH CACHE TEST SUMMARY');
  Logger.log('================================');

  Logger.log('TOTAL TESTS: ' + (passed + failed));
  Logger.log('PASSED: ' + passed);
  Logger.log('FAILED: ' + failed);

  if (failed > 0) {

    throw new Error('BATCH CACHE TEST FAILED');

  }

  Logger.log('ALL BATCH CACHE TESTS PASSED');

}
