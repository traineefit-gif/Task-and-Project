
/**
 * MyTask V2 - Central Configuration
 * Version: 2.1.0
 */

const MYTASK_CONFIG = Object.freeze({

  APP_NAME: "MyTask V2",

  TIMEZONE: "Asia/Bangkok",

  DEFAULT_LANGUAGE: "TH",

  // Task & Project Status
  STATUS: Object.freeze({
    NOT_START: "S01",
    ONGOING: "S02",
    PENDING: "S03",
    COMPLETED: "S04",
    WAITING: "S05",
    CANCEL: "S06"
  }),

  STATUS_ORDER: Object.freeze([
    "S01",
    "S02",
    "S05",
    "S03",
    "S04",
    "S06"
  ]),

  KANBAN_STATUS: Object.freeze([
    "S01",
    "S02",
    "S05",
    "S04"
  ]),

  ROLE: Object.freeze({
    STAFF: "Staff",
    ADMIN: "Admin",
    OWNER: "Owner"
  }),

  LANGUAGES: Object.freeze([
    "TH",
    "EN",
    "JP"
  ]),

  DEFAULT_PAGE_SIZE: 25,

  MAX_PAGE_SIZE: 100,

  // ========================================
  // CACHE CONFIGURATION
  // ========================================

  CACHE: Object.freeze({

    // Speed: status / priority / category codes rarely change (6 hours, the maximum)
    MASTER_DATA_TTL: 21600,

    // Speed: the sign-in check (MD_Staff) is remembered for 5 minutes.
    // A changed role or a removed account takes effect within this time.
    // Set 0 to check Supabase on every call.
    AUTH_TTL: 300,

    KEYS: Object.freeze({

      STATUS: "MASTER:STATUS",

      PRIORITY: "MASTER:PRIORITY",

      CATEGORY: "MASTER:CATEGORY"

    })

  })

});


// ==========================================
// CONFIGURATION TEST
// ==========================================

function testMyTaskConfig() {

  requireMyTaskUser_();

  let passed = 0;
  let failed = 0;

  function check(name, condition) {

    if (condition) {

      passed++;
      Logger.log("PASS | " + name);

    } else {

      failed++;
      Logger.log("FAIL | " + name);

    }

  }

  const status = MYTASK_CONFIG.STATUS;
  const cache = MYTASK_CONFIG.CACHE;

  Logger.log("================================");
  Logger.log("MYTASK V2 CONFIGURATION TEST");
  Logger.log("VERSION: 2.1.0");
  Logger.log("================================");

  check("NotStart = S01", status.NOT_START === "S01");
  check("Ongoing = S02", status.ONGOING === "S02");
  check("Pending = S03", status.PENDING === "S03");
  check("Completed = S04", status.COMPLETED === "S04");
  check("Waiting = S05", status.WAITING === "S05");
  check("Cancel = S06", status.CANCEL === "S06");

  check(
    "All 6 status IDs are unique",
    new Set(Object.values(status)).size === 6
  );

  check(
    "Status order correct",
    MYTASK_CONFIG.STATUS_ORDER.join(",") ===
    "S01,S02,S05,S03,S04,S06"
  );

  check(
    "Kanban has 4 main columns",
    MYTASK_CONFIG.KANBAN_STATUS.join(",") ===
    "S01,S02,S05,S04"
  );

  check(
    "Supported languages correct",
    MYTASK_CONFIG.LANGUAGES.join(",") === "TH,EN,JP"
  );

  check(
    "User roles correct",
    MYTASK_CONFIG.ROLE.STAFF === "Staff" &&
    MYTASK_CONFIG.ROLE.ADMIN === "Admin" &&
    MYTASK_CONFIG.ROLE.OWNER === "Owner"
  );

  check(
    "Pagination configuration correct",
    MYTASK_CONFIG.DEFAULT_PAGE_SIZE === 25 &&
    MYTASK_CONFIG.MAX_PAGE_SIZE === 100
  );

  // NEW CACHE TESTS

  check(
    "Master Data Cache TTL = 21600 seconds",
    cache.MASTER_DATA_TTL === 21600
  );

  check(
    "All cache keys are unique",
    new Set(Object.values(cache.KEYS)).size === 3
  );

  check(
    "Cache keys correct",
    cache.KEYS.STATUS === "MASTER:STATUS" &&
    cache.KEYS.PRIORITY === "MASTER:PRIORITY" &&
    cache.KEYS.CATEGORY === "MASTER:CATEGORY"
  );

  check(
    "Cache configuration is frozen",
    Object.isFrozen(cache) &&
    Object.isFrozen(cache.KEYS)
  );

  Logger.log("================================");
  Logger.log("CONFIGURATION TEST COMPLETED");
  Logger.log("PASSED: " + passed);
  Logger.log("FAILED: " + failed);

  if (failed > 0) {

    throw new Error("CONFIGURATION TEST FAILED");

  }

  Logger.log("ALL CONFIGURATION TESTS PASSED");
  Logger.log("================================");

}
