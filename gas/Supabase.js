
/**
 * MyTask V2
 * Supabase Connection Service
 * Version 1.0.0
 */

// ==========================================
// 0. SETTINGS (read once per execution)
// ==========================================

// Speed: Script Properties are read once per server call, not once per request.
var MYTASK_SUPABASE_CONFIG_ = null;

function myTaskSupabaseConfig_() {

  if (!MYTASK_SUPABASE_CONFIG_) {

    const props = PropertiesService.getScriptProperties().getProperties();

    MYTASK_SUPABASE_CONFIG_ = {
      SUPABASE_URL: String(props.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
      SUPABASE_KEY: String(props.SUPABASE_KEY || '').trim(),
      SUPABASE_SERVER_KEY: String(props.SUPABASE_SERVER_KEY || '').trim()
    };

  }

  return MYTASK_SUPABASE_CONFIG_;

}


// ==========================================
// 1. SUPABASE GET REQUEST
// ==========================================

// Builds the request without sending it (used alone or in parallel).
function myTaskSupabaseGetRequest_(table, query, useServerKey) {
  const config = myTaskSupabaseConfig_();

  const url = config.SUPABASE_URL;

  const keyProperty = useServerKey
    ? 'SUPABASE_SERVER_KEY'
    : 'SUPABASE_KEY';

  const key = config[keyProperty];

  if (!url) throw new Error('Missing SUPABASE_URL');
  if (!key) throw new Error('Missing ' + keyProperty);

  const params = Object.keys(query || {}).map(function(name) {
    return encodeURIComponent(name) + '=' + encodeURIComponent(query[name]);
  }).join('&');

  const endpoint = url + '/rest/v1/' + encodeURIComponent(table)
    + (params ? '?' + params : '');

  return {
    url: endpoint,
    options: {
      method: 'get',
      headers: {
        apikey: key,
        Accept: 'application/json'
      },
      muteHttpExceptions: true
    }
  };
}

function myTaskSupabaseGet_(table, query, useServerKey = false) {
  const request = myTaskSupabaseGetRequest_(table, query, useServerKey);

  return myTaskSupabaseGetRows_(
    table,
    UrlFetchApp.fetch(request.url, request.options)
  );
}

// Checks one GET response and returns its rows.
function myTaskSupabaseGetRows_(table, response) {
  const status = response.getResponseCode();

  if (status < 200 || status >= 300) {
    throw new Error('Supabase HTTP ' + status + ' | ' + table);
  }

  const rows = JSON.parse(response.getContentText());

  if (!Array.isArray(rows)) {
    throw new Error('Invalid response from ' + table);
  }

  return rows;
}


// ==========================================
// 1b. SEVERAL REQUESTS AT THE SAME TIME
// ==========================================

// Speed: requests that do not depend on each other are sent together
// (UrlFetchApp.fetchAll), so they cost one wait instead of one wait each.
//
// items: [{ table, query, useServerKey }]  GET (server key unless useServerKey === false)
//        [{ rpc, payload }]                POST /rpc
// Returns one entry per item: { ok: true, value } or { ok: false, error }.
// Read an entry with myTaskParallelValue_(entry): it throws the same error
// the one-at-a-time helpers would have thrown.
function myTaskSupabaseParallel_(items) {

  const built = items.map(function(item) {
    try {
      return {
        request: item.rpc
          ? myTaskSupabaseRpcRequest_(item.rpc, item.payload)
          : myTaskSupabaseGetRequest_(item.table, item.query, item.useServerKey !== false)
      };
    } catch (error) {
      return { error: error };
    }
  });

  const sending = built.filter(function(entry) { return entry.request; });

  const responses = sending.length
    ? UrlFetchApp.fetchAll(sending.map(function(entry) {
        return Object.assign({ url: entry.request.url }, entry.request.options);
      }))
    : [];

  let next = 0;

  return built.map(function(entry, index) {

    if (entry.error) return { ok: false, error: entry.error };

    const item = items[index];
    const response = responses[next++];

    try {
      return {
        ok: true,
        value: item.rpc
          ? myTaskSupabaseRpcResult_(item.rpc, response)
          : myTaskSupabaseGetRows_(item.table, response)
      };
    } catch (error) {
      return { ok: false, error: error };
    }

  });

}

function myTaskParallelValue_(entry) {
  if (!entry.ok) throw entry.error;
  return entry.value;
}


// ==========================================
// 2. CONNECTION TEST
// ==========================================

function testMyTaskSupabase() {

  requireMyTaskUser_();

  const rows = myTaskSupabaseGet_('CD_Status', {
    select: 'ID_Status,Status_Name,Sort_Order',
    order: 'Sort_Order.asc'
  });

  const expected = ['S01', 'S02', 'S03', 'S04', 'S05'];

  const missing = expected.filter(function(id) {
    return !rows.some(function(row) {
      return row.ID_Status === id;
    });
  });

  if (missing.length > 0) {
    throw new Error(
      'Missing status IDs: ' + missing.join(', ')
    );
  }

  Logger.log('PASS | Supabase connection');
  Logger.log('PASS | CD_Status readable');
  Logger.log('TOTAL STATUS: ' + rows.length);

  rows.forEach(function(row) {
    Logger.log(
      row.ID_Status + ' | ' + row.Status_Name
    );
  });

  Logger.log('ALL CONNECTION TESTS PASSED');
}
