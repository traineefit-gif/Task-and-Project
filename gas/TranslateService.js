/**
 * ==========================================
 * AUTOMATIC TRANSLATION (RULE-08, SQL 023)
 * ==========================================
 *
 * The Apps Script project "Task and Project - Email Alerts" (file Translate.gs) calls
 * /api/translate every 5 minutes, protected by NOTIFY_SECRET:
 *   GET   myTaskTranslatePending_(limit)  -> { success, items:[{ kind, id, field, text, lang }] }
 *   POST  myTaskTranslateSave_(items)     <- the same items with TH, EN, JP
 * lang: TH, JP, or EN (every other script). Before SQL 023: TRANSLATE_NOT_INSTALLED.
 */

function myTaskTranslateRpc_(name, payload) {
  try {
    return myTaskSupabaseRpc_(name, payload);
  } catch (error) {
    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) {
      return { success: false, error: 'TRANSLATE_NOT_INSTALLED' };
    }
    throw error;
  }
}

function myTaskTranslatePending_(limit) {
  const ask = { p_limit: Math.min(Math.max(Number(limit) || 40, 1), 200) };
  // v2 (SQL 029): new comments too
  let answer = myTaskTranslateRpc_('mytask_translation_pending_v2', ask);
  if (!Array.isArray(answer)) answer = myTaskTranslateRpc_('mytask_translation_pending_v1', ask);
  return Array.isArray(answer) ? { success: true, items: answer } : answer;
}

function myTaskTranslateSave_(items) {
  if (!Array.isArray(items) || items.length > 200) throw new Error('INVALID_ITEMS');
  const payload = {
    p_items: items.map(function(item) {
      const row = {};
      ['kind', 'id', 'field', 'text', 'TH', 'EN', 'JP'].forEach(function(key) {
        row[key] = String((item && item[key]) || '').slice(0, 12000);
      });
      return row;
    })
  };
  const answer = myTaskTranslateRpc_('mytask_save_translations_v2', payload);
  return answer && answer.error === 'TRANSLATE_NOT_INSTALLED' ? myTaskTranslateRpc_('mytask_save_translations_v1', payload) : answer;
}
