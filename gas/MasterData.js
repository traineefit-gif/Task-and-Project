
/**
 * MyTask V2
 * Master Data Service
 * Version: 2.1.0
 *
 * Server-side Cache Optimization
 * Shared reference data only
 */


// ==========================================
// 1. MASTER DATA VALIDATION
// ==========================================

function myTaskValidateMasterRows_(
  rows,
  idField,
  nameField
) {

  if (!Array.isArray(rows)) {

    return false;

  }

  const ids = new Set();

  return rows.every(function(row) {

    if (!row || typeof row !== 'object') {

      return false;

    }

    const id = String(
      row[idField] || ''
    ).trim();

    if (!id || ids.has(id)) {

      return false;

    }

    if (
      !Object.prototype.hasOwnProperty.call(
        row,
        nameField
      ) ||
      !Object.prototype.hasOwnProperty.call(
        row,
        'Sort_Order'
      )
    ) {

      return false;

    }

    ids.add(id);

    return true;

  });

}


// ==========================================
// 2. MASTER DATA SOURCE
// ==========================================

function myTaskLoadMasterRows_(
  table,
  idField,
  nameField
) {

  return myTaskSupabaseGet_(
    table,
    myTaskMasterQuery_(idField, nameField)
  );

}

function myTaskMasterQuery_(idField, nameField) {

  return {

    select: [
      idField,
      nameField,
      'Sort_Order'
    ].join(','),

    order: 'Sort_Order.asc'

  };

}


// ==========================================
// 3. CACHED MASTER DATA LOADER
// ==========================================

function myTaskGetCachedMasterRows_(
  cacheKey,
  table,
  idField,
  nameField
) {

  return myTaskCacheRemember_(

    cacheKey,

    MYTASK_CONFIG.CACHE.MASTER_DATA_TTL,

    function() {

      return myTaskLoadMasterRows_(
        table,
        idField,
        nameField
      );

    },

    function(rows) {

      return myTaskValidateMasterRows_(
        rows,
        idField,
        nameField
      );

    }

  );

}


// ==========================================
// 4. GET STATUS LIST
// ==========================================

function getStatusList() {

  requireMyTaskUser_();

  return myTaskGetCachedMasterRows_(

    MYTASK_CONFIG.CACHE.KEYS.STATUS,

    'CD_Status',

    'ID_Status',

    'Status_Name'

  );

}


// ==========================================
// 5. GET PRIORITY LIST
// ==========================================

function getPriorityList() {

  requireMyTaskUser_();

  return myTaskGetCachedMasterRows_(

    MYTASK_CONFIG.CACHE.KEYS.PRIORITY,

    'CD_Priority',

    'ID_Priority',

    'Priority_Name'

  );

}


// ==========================================
// 6. GET TASK CATEGORY LIST
// ==========================================

function getTaskCategoryList() {

  requireMyTaskUser_();

  return myTaskGetCachedMasterRows_(

    MYTASK_CONFIG.CACHE.KEYS.CATEGORY,

    'CD_TaskCategory',

    'ID_Category',

    'Category_Name'

  );

}


// ==========================================
// 7. GET ALL MASTER DATA
// ==========================================

// ==========================================
// 7. GET ALL MASTER DATA
// Batch Cache Optimization
// Version: 2.2.0
// ==========================================

function getMasterData() {

  requireMyTaskUser_();

  const keys = MYTASK_CONFIG.CACHE.KEYS;

  const cached = myTaskCacheGetAll_([
    keys.STATUS,
    keys.PRIORITY,
    keys.CATEGORY
  ]);

  // Speed: tables missing from the cache are read together, not one by one
  const sources = [
    [keys.STATUS, 'CD_Status', 'ID_Status', 'Status_Name'],
    [keys.PRIORITY, 'CD_Priority', 'ID_Priority', 'Priority_Name'],
    [keys.CATEGORY, 'CD_TaskCategory', 'ID_Category', 'Category_Name']
  ];

  const missing = sources.filter(function(source) {
    return !myTaskValidateMasterRows_(cached[source[0]], source[2], source[3]);
  });

  const fetched = {};

  if (missing.length > 1) {
    myTaskSupabaseParallel_(missing.map(function(source) {
      return {
        table: source[1],
        query: myTaskMasterQuery_(source[2], source[3]),
        useServerKey: false
      };
    })).forEach(function(entry, index) {
      // A failed read is simply read again below, one at a time
      if (entry.ok) fetched[missing[index][0]] = entry.value;
    });
  }

  function resolve(
    key,
    table,
    idField,
    nameField
  ) {

    const rows = cached[key];

    // CACHE HIT

    if (
      myTaskValidateMasterRows_(
        rows,
        idField,
        nameField
      )
    ) {

      return rows;

    }

    // CACHE MISS OR INVALID DATA

    const fresh = fetched[key] || myTaskLoadMasterRows_(
      table,
      idField,
      nameField
    );

    if (
      !myTaskValidateMasterRows_(
        fresh,
        idField,
        nameField
      )
    ) {

      throw new Error(
        'INVALID_CACHE_SOURCE_DATA'
      );

    }

    myTaskCachePut_(
      key,
      fresh,
      MYTASK_CONFIG.CACHE.MASTER_DATA_TTL
    );

    return fresh;

  }

  return {

    statuses: resolve(
      keys.STATUS,
      'CD_Status',
      'ID_Status',
      'Status_Name'
    ),

    priorities: resolve(
      keys.PRIORITY,
      'CD_Priority',
      'ID_Priority',
      'Priority_Name'
    ),

    categories: resolve(
      keys.CATEGORY,
      'CD_TaskCategory',
      'ID_Category',
      'Category_Name'
    )

  };

}


// ==========================================
// 8. GET KANBAN STATUS LIST
// ==========================================

function getKanbanStatusList() {

  requireMyTaskUser_();

  const statuses = getStatusList();

  return MYTASK_CONFIG.KANBAN_STATUS.map(
    function(id) {

      const status = statuses.find(
        function(row) {

          return row.ID_Status === id;

        }
      );

      if (!status) {

        throw new Error(
          'Missing Kanban status: ' + id
        );

      }

      return status;

    }
  );

}


// ==========================================
// 9. GET STATUS BY ID
// ==========================================

function getStatusById_(statusId) {

  const statuses = getStatusList();

  return statuses.find(function(row) {

    return row.ID_Status === statusId;

  }) || null;

}


// ==========================================
// 10. CHECK VALID STATUS
// ==========================================

function isValidTaskStatus_(statusId) {

  return Object.values(
    MYTASK_CONFIG.STATUS
  ).includes(statusId);

}


// ==========================================
// 11. INVALIDATE MASTER DATA CACHE
// Internal function only
// ==========================================

function myTaskInvalidateMasterDataCache_() {

  return myTaskCacheRemoveAll_(

    Object.values(
      MYTASK_CONFIG.CACHE.KEYS
    )

  );

}


// ==========================================
// 12. DIRECT SOURCE FOR COMPARISON TEST
// ==========================================

function myTaskGetFreshMasterData_() {

  return {

    statuses: myTaskLoadMasterRows_(

      'CD_Status',

      'ID_Status',

      'Status_Name'

    ),

    priorities: myTaskLoadMasterRows_(

      'CD_Priority',

      'ID_Priority',

      'Priority_Name'

    ),

    categories: myTaskLoadMasterRows_(

      'CD_TaskCategory',

      'ID_Category',

      'Category_Name'

    )

  };

}


// ==========================================
// 13. MASTER DATA REGRESSION TEST
// ==========================================

function testMasterData() {

  requireMyTaskUser_();

  let passed = 0;
  let failed = 0;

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
  Logger.log('MYTASK V2 MASTER DATA TEST');
  Logger.log('VERSION: 2.1.0');
  Logger.log('MODE: READ ONLY');
  Logger.log('================================');

  const config = MYTASK_CONFIG;
  const status = config.STATUS;

  let statuses = [];
  let priorities = [];
  let categories = [];


  // TEST 1

  check('CD_Status readable', function() {

    statuses = getStatusList();

    return Array.isArray(statuses) &&
      statuses.length > 0;

  });


  // TEST 2

  check('Exactly 6 statuses', function() {

    return statuses.length === 6;

  });


  // TEST 3

  check('All status IDs exist', function() {

    return Object.values(status).every(
      function(id) {

        return statuses.some(function(row) {

          return row.ID_Status === id;

        });

      }
    );

  });


  // TEST 4

  check('Status IDs are unique', function() {

    return new Set(

      statuses.map(function(row) {

        return row.ID_Status;

      })

    ).size === statuses.length;

  });


  // TEST 5

  check('Status names match new mapping', function() {

    const expected = {

      [status.NOT_START]: 'NotStart',

      [status.ONGOING]: 'Ongoing',

      [status.PENDING]: 'Pending',

      [status.COMPLETED]: 'Completed',

      [status.WAITING]: 'Waiting',

      [status.CANCEL]: 'Cancel'

    };

    return statuses.length === 6 &&
      statuses.every(function(row) {

        return expected[row.ID_Status] ===
          row.Status_Name;

      });

  });


  // TEST 6

  check('Status order matches Config.gs', function() {

    const actual = statuses.map(function(row) {

      return row.ID_Status;

    });

    return actual.join(',') ===
      config.STATUS_ORDER.join(',');

  });


  // TEST 7

  check('Sort_Order values correct', function() {

    return statuses.length === 6 &&
      statuses.every(function(row, index) {

        return Number(row.Sort_Order) === index + 1;

      });

  });


  // TEST 8

  check('Kanban has 4 correct columns', function() {

    const kanban = getKanbanStatusList();

    return kanban.length === 4 &&
      kanban.map(function(row) {

        return row.ID_Status;

      }).join(',') ===
        config.KANBAN_STATUS.join(',');

  });


  // TEST 9

  check('Waiting status lookup correct', function() {

    const row = getStatusById_(status.WAITING);

    return row !== null &&
      row.ID_Status === 'S05' &&
      row.Status_Name === 'Waiting';

  });


  // TEST 10

  check('All configured statuses are valid', function() {

    return Object.values(status).every(
      function(id) {

        return isValidTaskStatus_(id);

      }
    );

  });


  // TEST 11

  check('Invalid status rejected', function() {

    return !isValidTaskStatus_('S99') &&
      !isValidTaskStatus_('') &&
      !isValidTaskStatus_(null);

  });


  // TEST 12

  check('CD_Priority readable and valid', function() {

    priorities = getPriorityList();

    const expected = ['P01', 'P02', 'P03'];

    return expected.every(function(id) {

      return priorities.some(function(row) {

        return row.ID_Priority === id &&
          String(row.Priority_Name || '').trim();

      });

    });

  });


  // TEST 13

  check('CD_TaskCategory readable and valid', function() {

    categories = getTaskCategoryList();

    const expected = [
      'C01',
      'C02',
      'C03',
      'C04',
      'C05'
    ];

    return expected.every(function(id) {

      return categories.some(function(row) {

        return row.ID_Category === id &&
          String(row.Category_Name || '').trim();

      });

    });

  });


  // TEST 14

  check('getMasterData API success', function() {

    const data = getMasterData();

    return Array.isArray(data.statuses) &&
      Array.isArray(data.priorities) &&
      Array.isArray(data.categories) &&
      data.statuses.length === 6 &&
      data.priorities.length === priorities.length &&
      data.categories.length === categories.length;

  });


  Logger.log('--------------------------------');
  Logger.log('STATUS LIST');
  Logger.log('--------------------------------');

  statuses.forEach(function(row) {

    Logger.log(

      row.ID_Status + ' | ' +
      row.Status_Name + ' | ' +
      row.Sort_Order

    );

  });

  Logger.log('--------------------------------');

  Logger.log('TOTAL STATUS: ' + statuses.length);
  Logger.log('TOTAL PRIORITY: ' + priorities.length);
  Logger.log('TOTAL CATEGORY: ' + categories.length);

  Logger.log('================================');
  Logger.log('MASTER DATA TEST COMPLETED');
  Logger.log('PASSED: ' + passed);
  Logger.log('FAILED: ' + failed);

  if (failed > 0) {

    throw new Error('MASTER DATA TEST FAILED');

  }

  Logger.log('ALL MASTER DATA TESTS PASSED');
  Logger.log('================================');

}
