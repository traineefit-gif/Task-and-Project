
/**
 * MyTask V2
 * Server-side Cache Service
 * Version: 1.0.0
 *
 * Shared reference data, and the sign-in check
 * (MD_Staff, AUTH_TTL seconds, keyed by the Google session email: Auth.js)
 * No permission results are cached
 */


// ==========================================
// 1. BUILD CACHE KEY
// ==========================================

function myTaskCacheKey_(key) {

  const name = String(key || '').trim();

  if (!name) {
    throw new Error('INVALID_CACHE_KEY');
  }

  const fullKey = 'MYTASK_V2:V1:' + name;

  if (fullKey.length > 250) {
    throw new Error('CACHE_KEY_TOO_LONG');
  }

  return fullKey;

}


// ==========================================
// 2. READ CACHE
// ==========================================

function myTaskCacheGet_(key) {

  const fullKey = myTaskCacheKey_(key);

  try {

    const cache = CacheService.getScriptCache();

    const raw = cache.get(fullKey);

    if (raw === null) {
      return null;
    }

    try {

      return JSON.parse(raw);

    } catch (error) {

      myTaskCacheRemove_(key);

      return null;

    }

  } catch (error) {

    Logger.log(
      'CACHE READ WARNING | ' + error.message
    );

    return null;

  }

}


// ==========================================
// 3. WRITE CACHE
// ==========================================

function myTaskCachePut_(key, value, ttlSeconds) {

  const fullKey = myTaskCacheKey_(key);

  const ttl = ttlSeconds === undefined
    ? 600
    : Number(ttlSeconds);

  if (
    !Number.isInteger(ttl) ||
    ttl < 1 ||
    ttl > 21600
  ) {

    throw new Error('INVALID_CACHE_TTL');

  }

  try {

    const raw = JSON.stringify(value);

    if (typeof raw !== 'string') {
      return false;
    }

    const bytes = Utilities
      .newBlob(raw)
      .getBytes()
      .length;

    // Keep below the 100 KB per-key limit.

    if (bytes > 95000) {

      Logger.log(
        'CACHE SKIPPED | VALUE_TOO_LARGE'
      );

      return false;

    }

    CacheService.getScriptCache().put(
      fullKey,
      raw,
      ttl
    );

    return true;

  } catch (error) {

    Logger.log(
      'CACHE WRITE WARNING | ' + error.message
    );

    return false;

  }

}


// ==========================================
// 4. REMOVE CACHE
// ==========================================

function myTaskCacheRemove_(key) {

  const fullKey = myTaskCacheKey_(key);

  try {

    CacheService
      .getScriptCache()
      .remove(fullKey);

    return true;

  } catch (error) {

    Logger.log(
      'CACHE REMOVE WARNING | ' + error.message
    );

    return false;

  }

}


// ==========================================
// 5. REMOVE MULTIPLE CACHE KEYS
// ==========================================

function myTaskCacheRemoveAll_(keys) {

  if (!Array.isArray(keys)) {

    throw new Error('INVALID_CACHE_KEYS');

  }

  const fullKeys = keys.map(function(key) {

    return myTaskCacheKey_(key);

  });

  if (fullKeys.length === 0) {
    return true;
  }

  try {

    CacheService
      .getScriptCache()
      .removeAll(fullKeys);

    return true;

  } catch (error) {

    Logger.log(
      'CACHE REMOVE ALL WARNING | ' +
      error.message
    );

    return false;

  }

}


// ==========================================
// 6. GET OR LOAD DATA
// ==========================================

function myTaskCacheRemember_(
  key,
  ttlSeconds,
  loader,
  validator
) {

  if (typeof loader !== 'function') {

    throw new Error('INVALID_CACHE_LOADER');

  }

  if (
    validator !== undefined &&
    typeof validator !== 'function'
  ) {

    throw new Error('INVALID_CACHE_VALIDATOR');

  }

  const isValid = validator || function(value) {

    return value !== null &&
      value !== undefined;

  };

  const cached = myTaskCacheGet_(key);

  if (cached !== null) {

    if (isValid(cached)) {

      return cached;

    }

    myTaskCacheRemove_(key);

  }


  // CACHE MISS
  // Read fresh data from the original source.

  const fresh = loader();


  // Never cache invalid source data.

  if (!isValid(fresh)) {

    throw new Error('INVALID_CACHE_SOURCE_DATA');

  }


  // Cache failure must not block valid data.

  myTaskCachePut_(
    key,
    fresh,
    ttlSeconds
  );

  return fresh;

}
// ==========================================
// 7. BATCH CACHE READ
// Version: 1.1.0
// ==========================================

function myTaskCacheGetAll_(keys) {

  if (!Array.isArray(keys)) {
    throw new Error('INVALID_CACHE_KEYS');
  }

  const result = Object.create(null);

  const entries = keys.map(function(key) {

    return {
      key: key,
      fullKey: myTaskCacheKey_(key)
    };

  });

  if (entries.length === 0) {
    return result;
  }

  try {

    const cache = CacheService.getScriptCache();

    const rawValues = cache.getAll(

      entries.map(function(entry) {
        return entry.fullKey;
      })

    );

    entries.forEach(function(entry) {

      const raw = rawValues[entry.fullKey];

      if (typeof raw !== 'string') {
        return;
      }

      try {

        result[entry.key] = JSON.parse(raw);

      } catch (error) {

        myTaskCacheRemove_(entry.key);

      }

    });

  } catch (error) {

    Logger.log(
      'BATCH CACHE READ WARNING | ' +
      error.message
    );

  }

  return result;

}