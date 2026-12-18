/**
 * ==========================================
 * PROJECT TRASH (Admin only, SQL 013)
 * ==========================================
 *
 * "Delete project" puts a project in the trash for 30 days:
 *   - it leaves the project lists (and the project picker of new tasks)
 *   - its tasks stay; on the pages they keep the project, with a trash mark
 *   - an admin can restore it, or delete it for good
 *   - after 30 days it is deleted for good by itself (checked whenever an
 *     admin opens the trash or deletes a project); its tasks stay, without
 *     a project
 *
 * getMyTaskProjectTrash()        the projects in the trash (Admin)
 * deleteMyTaskProject(id)        to the trash (Admin)
 * restoreMyTaskProject(id)       out of the trash (Admin)
 * purgeMyTaskProject(id)         delete for good, from the trash (Admin)
 *
 * myTaskProjectTrashIds_()       IDs of the projects in the trash (for everyone;
 *                                [] before SQL 013), kept 60 seconds
 */

const MYTASK_TRASH_DAYS_ = 30;
const MYTASK_TRASH_CACHE_ = 'PROJECT_TRASH_IDS';


// IDs of the projects in the trash. Never fails: [] when SQL 013 is not run yet.
function myTaskProjectTrashIds_() {

  const cached = myTaskCacheGet_(MYTASK_TRASH_CACHE_);
  if (Array.isArray(cached)) return cached;

  let ids = [];

  try {
    ids = myTaskSupabaseGet_('TD_Project', {
      select: 'ID_Project',
      Deleted_At: 'not.is.null',
      order: 'ID_Project.asc',
      limit: 5000
    }, true).map(function(row) {
      return String(row.ID_Project || '').trim();
    }).filter(Boolean);
  } catch (error) {
    // Before SQL 013 the column is missing: no trash (asked again in 10 minutes)
    myTaskCachePut_(MYTASK_TRASH_CACHE_, [], 600);
    return [];
  }

  myTaskCachePut_(MYTASK_TRASH_CACHE_, ids, 60);
  return ids;

}

// A lookup of the IDs above
function myTaskProjectTrashSet_() {
  const set = {};
  myTaskProjectTrashIds_().forEach(function(id) { set[id] = true; });
  return set;
}

// The trashed projects among these tasks (sent with a board, so the page can mark them)
function myTaskProjectTrashFor_(tasks) {
  const trash = myTaskProjectTrashSet_();
  const out = {};
  (tasks || []).forEach(function(task) {
    const id = String((task && task.ID_Project) || '').trim();
    if (id && trash[id]) out[id] = true;
  });
  return Object.keys(out);
}

function myTaskProjectTrashRpc_(projectId, action, user) {
  try {
    return myTaskSupabaseRpc_('mytask_project_trash_v1', {
      p_project_id: String(projectId || '').trim().slice(0, 200),
      p_action: action,
      p_actor: myTaskAdminActor_(user),
      p_log_id: Utilities.getUuid(),
      p_dry_run: false
    });
  } catch (error) {
    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) {
      return { success: false, error: 'TRASH_NOT_INSTALLED' };
    }
    throw error;
  }
}

// Projects in the trash for 30 days or more: deleted for good (never fails the caller)
function myTaskProjectTrashExpire_(user) {
  try {
    const result = myTaskProjectTrashRpc_('', 'expire', user);
    if (result && Number(result.purged) > 0) myTaskCacheRemove_(MYTASK_TRASH_CACHE_);
    return result;
  } catch (error) {
    console.warn('Project trash not emptied: ' + error.message);
    return null;
  }
}

function myTaskProjectTrashChange_(projectId, action) {
  const user = myTaskRequireAdmin_();
  projectId = String(projectId || '').trim();
  if (!projectId || projectId.length > 200) return { success: false, error: 'NOT_FOUND' };
  const result = myTaskProjectTrashRpc_(projectId, action, user);
  myTaskCacheRemove_(MYTASK_TRASH_CACHE_);
  if (action === 'delete' && result && result.success === true) myTaskProjectTrashExpire_(user);
  return result;
}

function deleteMyTaskProject(projectId) {
  return myTaskProjectTrashChange_(projectId, 'delete');
}

function restoreMyTaskProject(projectId) {
  return myTaskProjectTrashChange_(projectId, 'restore');
}

function purgeMyTaskProject(projectId) {
  return myTaskProjectTrashChange_(projectId, 'purge');
}

function getMyTaskProjectTrash() {

  const user = myTaskRequireAdmin_();

  const expired = myTaskProjectTrashExpire_(user);
  if (expired && expired.error === 'TRASH_NOT_INSTALLED') return expired;

  let projects;
  try {
    projects = myTaskSupabaseGet_('TD_Project', {
      select: 'ID_Project,Project_Name,Project_Name_TrTH,Project_Name_TrEN,Project_Name_TrJP,Person_In_Charge,ID_Status,Deleted_At,Deleted_By',
      Deleted_At: 'not.is.null',
      order: 'Deleted_At.desc',
      limit: 1000
    }, true);
  } catch (error) {
    return { success: false, error: 'TRASH_NOT_INSTALLED' };
  }

  // Main tasks of each project (how many will stay)
  const counts = {};
  if (projects.length) {
    const list = projects.map(function(project) {
      return '"' + String(project.ID_Project || '').trim().replace(/["\\]/g, '\\$&') + '"';
    }).join(',');
    try {
      myTaskSupabaseGet_('TD_Task', {
        select: 'ID_Task,ID_Project',
        ID_Project: 'in.(' + list + ')',
        Parent_Task_ID: 'is.null',
        limit: 20000
      }, true).forEach(function(task) {
        const id = String(task.ID_Project || '').trim();
        counts[id] = (counts[id] || 0) + 1;
      });
    } catch (error) {
      console.warn('Trash task counts not read: ' + error.message);
    }
  }

  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;

  return {
    success: true,
    days: MYTASK_TRASH_DAYS_,
    projects: projects.map(function(project) {
      const deleted = new Date(project.Deleted_At);
      const valid = !isNaN(deleted.getTime());
      const id = String(project.ID_Project || '').trim();
      return {
        ID_Project: id,
        Project_Name: project.Project_Name,
        Project_Name_TrTH: project.Project_Name_TrTH,
        Project_Name_TrEN: project.Project_Name_TrEN,
        Project_Name_TrJP: project.Project_Name_TrJP,
        Person_In_Charge: project.Person_In_Charge,
        ID_Status: project.ID_Status,
        Deleted_By: project.Deleted_By || '',
        Deleted_At: valid ? Utilities.formatDate(deleted, 'Asia/Bangkok', 'yyyy-MM-dd HH:mm') : '',
        daysLeft: valid ? Math.max(0, MYTASK_TRASH_DAYS_ - Math.floor((now - deleted.getTime()) / day)) : MYTASK_TRASH_DAYS_,
        taskCount: counts[id] || 0
      };
    })
  };

}
