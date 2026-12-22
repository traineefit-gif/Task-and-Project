/**
 * ==========================================
 * WAITING TIME (SQL 014)
 * ==========================================
 *
 * A task moved to "Waiting" (S05) gets the last day it may wait
 * (Waiting_Until). After that day the person in charge is reminded.
 * If the wait goes on, the time can be extended, with a reason; every
 * extension is kept (TD_TaskWaitLog).
 *
 * setMyTaskWaitingUntil(taskId, until)          first waiting time of this wait
 *                                               (a task that went to Waiting before 014)
 * extendMyTaskWaiting(taskId, until, reason)    a later day, reason required
 *
 * Moving a task to Waiting sets it too: updateMyTask(..., { statusId:'S05',
 * waitingReason, waitingUntil }) and updateMyTaskStatus(..., waitingUntil).
 *
 * myTaskReadWaiting_(taskId, waitingSince)      for the task detail (never fails)
 *
 * Who may: Owner / Admin, a person in charge, the person who created the
 * task, or (subtask) a person in charge of its main task. Checked by the RPC.
 * Before SQL 014: { success:false, error:'WAIT_NOT_INSTALLED' }.
 */

var MYTASK_WAIT_MAX_DAYS_ = 366;

// 'YYYY-MM-DD' or null
function myTaskWaitingDay_(value) {
  const text = String(value == null ? '' : value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(text + 'T00:00:00Z');
  if (isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) return null;
  return text;
}

function myTaskWaitingRpc_(taskId, until, reason, action, user) {

  const id = String(taskId || '').trim();
  if (!id || id.length > 200) return { success: false, error: 'NOT_FOUND' };

  const day = myTaskWaitingDay_(until);
  if (!day) return { success: false, error: 'INVALID_DATE' };

  const text = String(reason == null ? '' : reason).trim();
  if (text.length > 500) return { success: false, error: 'REASON_TOO_LONG' };
  if (action === 'extend' && !text) return { success: false, error: 'REASON_REQUIRED' };

  try {
    return myTaskSupabaseRpc_('mytask_set_waiting_until_v1', {
      p_task_id: id,
      p_until: day,
      p_reason: text,
      p_action: action,
      p_actor: { staffId: user.staffId, email: user.email, role: user.role }
    });
  } catch (error) {
    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) {
      return { success: false, error: 'WAIT_NOT_INSTALLED' };
    }
    throw error;
  }

}

function setMyTaskWaitingUntil(taskId, until) {
  const user = requireMyTaskUser_();
  return myTaskWaitingRpc_(taskId, until, '', 'set', user);
}

function extendMyTaskWaiting(taskId, until, reason) {
  const user = requireMyTaskUser_();
  return myTaskWaitingRpc_(taskId, until, reason, 'extend', user);
}

// After a task moved to Waiting: save its waiting time. The status change
// stands even if this does not work (it is reported in the answer).
function myTaskWaitingAfterStatus_(taskId, until, user) {
  try {
    return myTaskWaitingRpc_(taskId, until, '', 'set', user);
  } catch (error) {
    console.warn('Waiting time not saved for ' + taskId + ': ' + error.message);
    return { success: false, error: 'WAIT_NOT_SAVED' };
  }
}

// For the task detail of a Waiting task:
//   { available, until, extendCount, history:[{ action, oldUntil, newUntil, reason, byEmail, at }] }
// history: this wait only (since the task last went to Waiting), newest first.
function myTaskReadWaiting_(taskId, waitingSince) {

  const empty = { available: false, until: null, extendCount: 0, history: [] };

  try {

    const row = myTaskSupabaseGet_('TD_Task', {
      select: 'ID_Task,Waiting_Until',
      ID_Task: 'eq.' + taskId,
      limit: 1
    }, true)[0] || {};

    let rows = [];
    try {
      rows = myTaskSupabaseGet_('TD_TaskWaitLog', {
        select: 'Action,Old_Until,New_Until,Reason,By_Email,Created_At',
        ID_Task: 'eq.' + taskId,
        order: 'Created_At.desc',
        limit: 50
      }, true);
    } catch (error) {
      console.warn('Waiting history unavailable: ' + error.message);
    }

    // Waiting_Since is a Bangkok time ('YYYY-MM-DD HH:mm:ss') or an ISO time
    const sinceMs = waitingSince ? Date.parse(
      /T|Z|\+/.test(String(waitingSince)) ? String(waitingSince) : String(waitingSince).replace(' ', 'T') + '+07:00'
    ) : NaN;

    const history = (rows || []).filter(function(item) {
      const at = Date.parse(item.Created_At);
      return isNaN(sinceMs) || isNaN(at) || at >= sinceMs - 1000;
    }).map(function(item) {
      return {
        action: item.Action,
        oldUntil: item.Old_Until || null,
        newUntil: item.New_Until || null,
        reason: item.Reason || '',
        byEmail: item.By_Email || '',
        at: item.Created_At || ''
      };
    });

    return {
      available: true,
      until: row.Waiting_Until || null,
      extendCount: history.filter(function(item) { return item.action === 'extend'; }).length,
      history: history
    };

  } catch (error) {
    // Before SQL 014 the column is missing
    return empty;
  }

}

function testMyTaskWaitingDay() {
  const ok = myTaskWaitingDay_('2026-12-24') === '2026-12-24' &&
    myTaskWaitingDay_('2026-02-30') === null &&
    myTaskWaitingDay_('24/12/2026') === null &&
    myTaskWaitingDay_(null) === null;
  Logger.log('WAITING DAY: ' + (ok ? 'PASS' : 'FAIL'));
  return ok;
}
