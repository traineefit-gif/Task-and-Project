/**
 * ==========================================
 * COMMENTS: EDIT, DELETE, BELL (SQL 029)
 * ==========================================
 *
 * changeMyTaskComment(change)      { id, text } · { id, remove: true }
 * getMyTaskCommentAlerts()         { installed, alerts: [{ id, type, entityId, name, text, by, at, unread }] }
 * readMyTaskComments(ids)          these comments were read
 *
 * Who may do what is checked again in the database functions.
 */

function myTaskCommentActor_(user) {
  return { staffId: user.staffId, email: user.email, role: user.role };
}

function myTaskCommentRpc_(name, payload) {
  try {
    return myTaskSupabaseRpc_(name, payload);
  } catch (error) {
    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) {
      return { success: false, error: 'COMMENTS_NOT_INSTALLED' };
    }
    throw error;
  }
}

// Edit: whoever wrote it. Delete: also Admin / Owner. Without SQL 029: neither
function myTaskCommentRights_(rows, user) {
  return rows.map(function(row) {
    const ready = 'Edited_At' in row;
    const mine = ready && myTaskMatchesPerson_(row.InputBy, user);
    return Object.assign({}, row, {
      canEdit: Boolean(mine),
      canDelete: Boolean(mine || (ready && myTaskCanAccessAll_(user)))
    });
  });
}

function changeMyTaskComment(change) {
  const user = requireMyTaskUser_();
  const id = String((change && change.id) || '').trim();
  if (!id || id.length > 200) throw new Error('INVALID_COMMENT_ID');

  if (change.remove === true) {
    return myTaskCommentRpc_('mytask_change_comment_v1', { p_change: { id: id, remove: true }, p_actor: myTaskCommentActor_(user) });
  }

  const text = String(change.text == null ? '' : change.text).trim();
  if (!text || text.length > 5000) return { success: false, error: 'INVALID_COMMENT' };
  return myTaskCommentRpc_('mytask_change_comment_v1', { p_change: { id: id, text: text }, p_actor: myTaskCommentActor_(user) });
}

function getMyTaskCommentAlerts() {
  const user = requireMyTaskUser_();
  const answer = myTaskCommentRpc_('mytask_comment_alerts_v1', { p_actor: myTaskCommentActor_(user), p_limit: 50 });
  if (!Array.isArray(answer)) return { success: true, installed: false, alerts: [] };
  const trash = answer.length ? myTaskProjectTrashSet_() : {};
  return {
    success: true,
    installed: true,
    alerts: answer.filter(function(item) { return !trash[String(item.projectId || '').trim()]; })
  };
}

function readMyTaskComments(ids) {
  const user = requireMyTaskUser_();
  const list = (Array.isArray(ids) ? ids : []).map(function(id) { return String(id || '').trim(); })
    .filter(function(id) { return id && id.length <= 200; }).slice(0, 200);
  if (!list.length) return { success: true };
  return myTaskCommentRpc_('mytask_read_comments_v1', { p_ids: list, p_actor: myTaskCommentActor_(user) });
}
