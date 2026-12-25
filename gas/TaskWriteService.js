/**
 * MyTask V2
 * Task Create Service
 * Version: 1.0.0
 * Database: Supabase
 */


// ==========================================
// 1. SUPABASE RPC SERVICE
// ==========================================

function myTaskSupabaseRpc_(functionName, payload) {

  const request = myTaskSupabaseRpcRequest_(functionName, payload);

  return myTaskSupabaseRpcResult_(
    functionName,
    UrlFetchApp.fetch(request.url, request.options)
  );

}

// Builds the request without sending it (used alone or in parallel).
function myTaskSupabaseRpcRequest_(functionName, payload) {

  // Settings are read once per execution (Supabase.js)
  const config = myTaskSupabaseConfig_();

  const url = config.SUPABASE_URL;

  const key = config.SUPABASE_SERVER_KEY;

  if (!url || !key) {

    throw new Error(
      'Missing Supabase server configuration'
    );

  }

  const endpoint = url +
    '/rest/v1/rpc/' +
    encodeURIComponent(functionName);

  return {

    url: endpoint,

    options: {

      method: 'post',

      contentType: 'application/json',

      headers: {

        apikey: key,

        Accept: 'application/json'

      },

      payload: JSON.stringify(payload),

      muteHttpExceptions: true

    }

  };

}

// Checks one RPC response and returns its result.
function myTaskSupabaseRpcResult_(functionName, response) {

  const status = response.getResponseCode();

  if (status < 200 || status >= 300) {

    throw new Error(
      'SUPABASE RPC ERROR: ' +
      status +
      ' | ' +
      functionName
    );

  }

  return JSON.parse(
    response.getContentText()
  );

}


// ==========================================
// 2. VALIDATE NEW TASK
// ==========================================

function myTaskNewTaskPayload_(input, user) {

  input = input || {};

  const taskName = String(
    input.taskName || ''
  ).trim();

  const taskDetail = String(
    input.taskDetail || ''
  ).trim();

  const priorityId = String(
    input.priorityId || 'P02'
  );

  const categoryId = String(
    input.categoryId || 'C03'
  );


  // VALIDATE TASK NAME

  if (!taskName || taskName.length > 300) {

    throw new Error('INVALID_TASK_NAME');

  }


  // VALIDATE TASK DETAIL

  if (taskDetail.length > 10000) {

    throw new Error('INVALID_TASK_DETAIL');

  }


  // VALIDATE PRIORITY

  if (!['P01', 'P02', 'P03'].includes(priorityId)) {

    throw new Error('INVALID_PRIORITY');

  }


  // VALIDATE CATEGORY

  if (
    !['C01', 'C02', 'C03', 'C04', 'C05']
      .includes(categoryId)
  ) {

    throw new Error('INVALID_CATEGORY');

  }


  // VALIDATE DATE

  function dateValue(value) {

    const text = String(value || '').trim();

    if (!text) {
      return null;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {

      throw new Error('INVALID_DATE');

    }

    const date = new Date(
      text + 'T00:00:00Z'
    );

    if (
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== text
    ) {

      throw new Error('INVALID_DATE');

    }

    return text;

  }

  const startDate = dateValue(input.startDate);

  const dueDate = dateValue(input.dueDate);


  // DATE RANGE PROTECTION

  if (
    startDate &&
    dueDate &&
    startDate > dueDate
  ) {

    throw new Error('INVALID_DATE_RANGE');

  }


  // BUILD TASK

  return {

    taskId: Utilities.getUuid(),

    logId: Utilities.getUuid(),

    taskName: taskName,

    taskDetail: taskDetail,

    priorityId: priorityId,

    categoryId: categoryId,

    startDate: startDate,

    dueDate: dueDate,

    email: user.email,

    staffId: user.staffId

  };

}


// ==========================================
// 3. CREATE TASK API
// ==========================================

function createMyTask(input) {

  const user = requireMyTaskUser_();

  const task = myTaskNewTaskPayload_(

    input,

    user

  );

  // Design C: optional standard time (TD_Task.Std_Minutes)
  const standardMinutes = myTaskStandardMinutes_(
    input && input.standardMinutes
  );

  // Design C: optional template → its subtasks are created too (WF-06)
  const templateId = String(
    (input && input.templateId) || ''
  ).trim();

  if (templateId.length > 200) {

    throw new Error('INVALID_TEMPLATE_ID');

  }

  // "Use template" page: the task and its template subtasks go to this person
  const assignee = myTaskNewTaskAssignee_(
    input && input.assignee,
    user
  );

  const result = myTaskSupabaseRpc_(

    'mytask_create_task_v2',

    {

      p_task: task,

      p_dry_run: false

    }

  );

  if (
    !result ||
    result.success !== true ||
    result.dryRun !== false ||
    result.taskId !== task.taskId
  ) {

    throw new Error('TASK_CREATE_FAILED');

  }

  // Optional project (SQL 008). Before the template subtasks, so they get the same project.
  myTaskApplyProject_(
    result,
    input && input.projectId,
    user
  );

  // Optional heading of that project (SQL 026)
  myTaskApplyHeading_(result, input && input.headingId, user);

  myTaskApplyStandardTime_(
    result,
    standardMinutes,
    user
  );

  myTaskCreateTemplateSubtasks_(
    result,
    templateId,
    input,
    user
  );

  if (assignee) {
    myTaskHandOverNewTasks_(result, assignee, user);
  }

  return result;

}


// ==========================================
// 3c. GIVE THE NEW TASKS TO SOMEONE ELSE ("Use template")
// ==========================================

// '' = keep them (no one chosen, or the user)
function myTaskNewTaskAssignee_(value, user) {

  if (value == null || value === '') {
    return '';
  }

  const assignee = String(value).trim();

  if (
    typeof value !== 'string' ||
    !assignee ||
    assignee.length > 200
  ) {
    throw new Error('INVALID_ASSIGNEE');
  }

  return myTaskMatchesPerson_(assignee, user) ? '' : assignee;

}


// The main task first (SQL 005 checks the person), then its template subtasks
// together (one wait). Staff stay on them as a watcher (SQL 005).
// Never fails the create: the tasks are saved; result.assigneeSaved tells the page.
function myTaskHandOverNewTasks_(result, assignee, user) {

  try {

    myTaskExecutePeople_(result.taskId, { assignee: assignee }, user, false);

  } catch (error) {

    console.warn('New task not given to ' + assignee + ': ' + error.message);

    result.assigneeSaved = false;

    return result;

  }

  const kids = (result.templateSubtasks && result.templateSubtasks.taskIds) || [];

  let failed = 0;

  for (let i = 0; i < kids.length; i += 20) {

    const ids = kids.slice(i, i + 20);

    myTaskSupabaseParallel_(ids.map(function(id) {
      return {
        rpc: 'mytask_set_task_people_v1',
        payload: {
          p_task_id: id,
          p_patch: { assignee: assignee },
          p_actor: { staffId: user.staffId, email: user.email, role: user.role },
          p_log_id: Utilities.getUuid(),
          p_dry_run: false
        }
      };
    })).forEach(function(entry, index) {
      try {
        const answer = myTaskParallelValue_(entry);
        if (!answer || answer.success !== true || answer.taskId !== ids[index]) failed++;
      } catch (error) {
        console.warn('Template subtask not given to ' + assignee + ': ' + error.message);
        failed++;
      }
    });

  }

  result.assigneeSaved = failed === 0;

  return result;

}


// ==========================================
// 3b. PUT THE NEW TASK INTO A PROJECT
// ==========================================

// Never fails the create: the task is already saved. The page is told through
// result.projectSaved (false) and result.projectError.
function myTaskApplyProject_(result, projectId, user) {

  projectId = String(projectId || '').trim();

  if (!projectId) {
    return result;
  }

  result.projectSaved = false;

  if (projectId.length > 200 || myTaskProjectTrashSet_()[projectId]) {
    result.projectError = 'PROJECT_NOT_FOUND';
    return result;
  }

  try {

    const answer = myTaskSupabaseRpc_(
      'mytask_set_task_project_v1',
      {
        p_task_id: result.taskId,
        p_project_id: projectId,
        p_actor: {
          staffId: user.staffId,
          email: user.email,
          role: user.role
        },
        p_log_id: Utilities.getUuid(),
        p_dry_run: false
      }
    );

    if (answer && answer.success === true && answer.projectId === projectId) {
      result.projectSaved = true;
      result.projectId = projectId;
    } else {
      result.projectError = String((answer && answer.error) || 'PROJECT_LINK_FAILED');
    }

  } catch (error) {

    console.warn('Project not saved: ' + error.message);

    result.projectError = /SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))
      ? 'PROJECT_LINK_NOT_INSTALLED'
      : 'PROJECT_LINK_FAILED';

  }

  return result;

}


// ==========================================
// 3d. CHANGE THE PROJECT OF A TASK ("" = no project)
// ==========================================

// Who: the person in charge, who created it, Owner / Admin (SQL 019 checks it).
// Any open project may be chosen; the subtasks move with their main task.
function updateMyTaskProject(taskId, projectId) {

  const user = requireMyTaskUser_();

  taskId = String(taskId || '').trim();
  projectId = String(projectId || '').trim();

  if (!taskId || taskId.length > 200) {
    throw new Error('INVALID_TASK_ID');
  }

  if (projectId.length > 200 || (projectId && myTaskProjectTrashSet_()[projectId])) {
    return { success: false, error: 'PROJECT_NOT_FOUND' };
  }

  const answer = myTaskSupabaseRpc_(
    'mytask_set_task_project_v1',
    {
      p_task_id: taskId,
      p_project_id: projectId,
      p_actor: {
        staffId: user.staffId,
        email: user.email,
        role: user.role
      },
      p_log_id: Utilities.getUuid(),
      p_dry_run: false
    }
  );

  if (!answer || answer.taskId !== taskId) {
    throw new Error('PROJECT_LINK_FAILED');
  }

  return answer;

}


// ==========================================
// 4. TEST CREATE TASK SERVICE
// ==========================================

function testMyTaskCreateService() {

  let passed = 0;
  let failed = 0;

  const started = Date.now();

  function assertTest(label, condition) {

    if (condition) {

      passed++;
      Logger.log('PASS | ' + label);

    } else {

      failed++;
      Logger.log('FAIL | ' + label);

    }

  }

  function isRejected(callback) {

    try {

      callback();
      return false;

    } catch (error) {

      return true;

    }

  }

  Logger.log('================================');
  Logger.log('MYTASK V2 CREATE TASK TEST');
  Logger.log('MODE: DRY RUN / ROLLBACK');
  Logger.log('================================');


  const user = requireMyTaskUser_();

  Logger.log('CURRENT ROLE: ' + user.role);


  // VALIDATION TEST

  assertTest(

    'Empty task name rejected',

    isRejected(function() {

      myTaskNewTaskPayload_(
        { taskName: '' },
        user
      );

    })

  );

  assertTest(

    'Invalid priority rejected',

    isRejected(function() {

      myTaskNewTaskPayload_(
        {
          taskName: 'Test',
          priorityId: 'P99'
        },
        user
      );

    })

  );

  assertTest(

    'Invalid date rejected',

    isRejected(function() {

      myTaskNewTaskPayload_(
        {
          taskName: 'Test',
          dueDate: '2026-02-30'
        },
        user
      );

    })

  );

  assertTest(

    'Invalid date range rejected',

    isRejected(function() {

      myTaskNewTaskPayload_(
        {
          taskName: 'Test',
          startDate: '2026-12-20',
          dueDate: '2026-12-10'
        },
        user
      );

    })

  );


  // BUILD TEST TASK

  const task = myTaskNewTaskPayload_({

    taskName: '[DRY RUN] MyTask V2',

    taskDetail: 'ทดสอบการสร้างงาน 日本語 English',

    priorityId: 'P02',

    categoryId: 'C03'

  }, user);


  assertTest(

    'Task owner assigned securely',

    task.email === user.email &&
    task.staffId === user.staffId

  );


  // REAL DATABASE TRANSACTION TEST

  const result = myTaskSupabaseRpc_(

    'mytask_create_task_v2',

    {

      p_task: task,

      p_dry_run: true

    }

  );

  assertTest(

    'Task and audit log transaction success',

    result.success === true &&
    result.dryRun === true &&
    result.taskId === task.taskId &&
    result.logId === task.logId

  );


  // VERIFY TASK ROLLBACK

  const savedTasks = myTaskSupabaseGet_(

    'TD_Task',

    {

      select: 'ID_Task',

      ID_Task: 'eq.' + task.taskId

    },

    true

  );

  assertTest(

    'Test task rolled back successfully',

    savedTasks.length === 0

  );


  // VERIFY AUDIT LOG ROLLBACK

  const savedLogs = myTaskSupabaseGet_(

    'TD_TaskLog',

    {

      select: 'ID_Log',

      ID_Log: 'eq.' + task.logId

    },

    true

  );

  assertTest(

    'Test audit log rolled back successfully',

    savedLogs.length === 0

  );


  // SUMMARY

  Logger.log('================================');
  Logger.log('CREATE TASK TEST COMPLETED');
  Logger.log('PASSED: ' + passed);
  Logger.log('FAILED: ' + failed);

  Logger.log(

    'EXECUTION TIME: ' +

    ((Date.now() - started) / 1000)
      .toFixed(2) +

    ' seconds'

  );

  if (failed > 0) {

    throw new Error('CREATE TASK TEST FAILED');

  }

  Logger.log('ALL CREATE TASK TESTS PASSED');
  Logger.log('================================');

}