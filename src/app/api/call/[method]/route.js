// google.script.run on Next.js: POST /api/call/<function> { args: [...] }
// Answer: { ok: true, value } or { ok: false, message } (the error text of the script)
import 'server-only';
import { runGas } from '@/server/gasRuntime';
import { currentEmail } from '@/server/currentUser';
import { translateNow } from '@/server/translateNow';

// Only the functions the MyTask pages call (Apps Script allowed every function
// whose name does not end with "_"; here the list is explicit)
const ALLOWED = new Set([
  'createMyTask', 'createMyTaskComment', 'changeMyTaskComment', 'getMyTaskCommentAlerts', 'readMyTaskComments', 'createMyTaskProject', 'getMyTaskProjectOptions', 'createMyTaskSubtask', 'deleteMyTask', 'restoreMyTask', 'deleteMyTaskTemplate',
  'getMasterData', 'getMyTaskActivity', 'getMyTaskBoard', 'getMyTaskComments',
  'getMyTaskCurrentUser', 'getMyTaskDashboard', 'getMyTaskDetail', 'getMyTaskExtras',
  'getMyTaskList', 'getMyTaskPeople', 'getMyTaskProjectDetail', 'getMyTaskProjectList', 'getMyTaskProjectMasterData',
  'getMyTaskStaffPhotos', 'getMyTaskTeamOverview', 'getMyTaskDailySummary', 'getMyTaskTeamDailySummary', 'getMyTaskPhotos', 'addMyTaskPhoto', 'deleteMyTaskPhoto', 'getMyTaskProjectChecklists', 'addMyTaskProjectChecklist', 'setMyTaskProjectCheck', 'deleteMyTaskProjectChecklist', 'setMyTaskCheck', 'getMyTaskProjectHeadings', 'saveMyTaskProjectHeading', 'getMyTaskProjectLinks', 'saveMyTaskProjectLink', 'setMyTaskTaskHeading', 'listMyTaskTemplates', 'saveMyTaskTemplate', 'setMyTaskTemplateStar', 'saveMyTaskTemplateGroup',
  'getMyTaskAdminData', 'getMyTaskAdminLog', 'saveMyTaskStaff', 'saveMyTaskStaffPhoto',
  'getMyTaskProjectTrash', 'deleteMyTaskProject', 'restoreMyTaskProject', 'purgeMyTaskProject', 'setMyTaskWaitingUntil', 'extendMyTaskWaiting', 'saveMyTaskMasterItem', 'saveMyTaskSetting',
  'saveMyTaskTemplateFromTask', 'updateMyTask', 'updateMyTaskExtra',
  'translateMyTaskName', 'updateMyTaskPeople', 'updateMyTaskProject', 'updateMyTaskStatus'
]);

// Answers hold the user's own data: never kept by a browser cache or a proxy
const NO_STORE = { headers: { 'Cache-Control': 'private, no-store' } };
const answer = (body, status) => Response.json(body, Object.assign({ status: status || 200 }, NO_STORE));

export async function POST(request, { params }) {
  const { method } = await params;

  if (!ALLOWED.has(method)) {
    return answer({ ok: false, message: 'UNKNOWN_FUNCTION' }, 404);
  }

  // Only this site's own pages may call
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return answer({ ok: false, message: 'FORBIDDEN' }, 403);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return answer({ ok: false, message: 'INVALID_REQUEST' }, 400);
  }

  const args = Array.isArray(body && body.args) ? body.args : [];
  // Signed out or the session ended: the page goes to the sign-in page
  const email = await currentEmail();
  if (!email) {
    return answer({ ok: false, message: 'AUTH_REQUIRED' }, 401);
  }

  try {
    // Waits for Google, so it does not run in the (synchronous) script code. Staff only
    if (method === 'translateMyTaskName') {
      runGas('requireMyTaskUser_', [], { email });
      return answer({ ok: true, value: await translateNow(args[0]) });
    }
    return answer({ ok: true, value: runGas(method, args, { email }) });
  } catch (error) {
    return answer({ ok: false, message: String((error && error.message) || error) });
  }
}
