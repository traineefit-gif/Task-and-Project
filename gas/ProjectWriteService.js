/**
 * MyTask V2
 * Project Create Service
 * Version: 1.0.0
 * Database: Supabase
 */


// ==========================================
// 1. PROJECT MASTER DATA
// ==========================================

function getMyTaskProjectMasterData() {

  requireMyTaskUser_();

  const projectTypes = myTaskSupabaseGet_(

    'CD_ProjectType',

    {

      select: 'ID_ProjectType,Type_Name,Sort_Order',

      order: 'Sort_Order.asc'

    },

    true

  );

  const projectClasses = myTaskSupabaseGet_(

    'MD_ProjectClass',

    {

      select: [
        'ID_ProjectClass',
        'Class_Name',
        'Class_Name_JP',
        'Sort_Order'
      ].join(','),

      order: 'Sort_Order.asc'

    },

    true

  );

  // SQL 007: the next PROJ-### and the company list
  const form = myTaskProjectForm_(requireMyTaskUser_());

  return {

    success: true,

    projectTypes: projectTypes,

    projectClasses: projectClasses,

    companies: form.companies,

    nextProjectId: form.nextProjectId

  };

}


// Next project ID + companies (RPC mytask_get_project_form_v1, SQL 007).
// Without SQL 007 the form cannot save: the error says so.
function myTaskProjectForm_(user) {

  let result = null;

  try {

    result = myTaskSupabaseRpc_(
      'mytask_get_project_form_v1',
      {
        p_actor: {
          staffId: user.staffId,
          email: user.email,
          role: user.role
        }
      }
    );

  } catch (error) {

    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) {
      throw new Error('PROJECT_FORM_NOT_INSTALLED');
    }

    throw error;

  }

  if (!result || result.success !== true) {
    throw new Error('PROJECT_FORM_FAILED');
  }

  return {

    nextProjectId: String(result.nextProjectId || ''),

    companies: (Array.isArray(result.companies) ? result.companies : [])
      .filter(function(company) { return company && company.id; })
      .map(function(company) {
        return { id: String(company.id), name: String(company.name || company.id) };
      })

  };

}


// ==========================================
// 2. VALIDATE PROJECT DATE
// ==========================================

function myTaskProjectDate_(value) {

  const text = String(
    value || ''
  ).trim();

  if (!text) {
    return null;
  }

  const date = new Date(
    text + 'T00:00:00Z'
  );

  if (

    !/^\d{4}-\d{2}-\d{2}$/.test(text) ||

    !Number.isFinite(date.getTime()) ||

    date.toISOString().slice(0, 10) !== text

  ) {

    throw new Error('INVALID_DATE');

  }

  return text;

}


// ==========================================
// 3. BUILD PROJECT PAYLOAD
// ==========================================

function myTaskNewProjectPayload_(input, user) {

  if (!myTaskCanManageProject_(user)) {

    throw new Error(
      'ACCESS_DENIED: PROJECT_CREATE'
    );

  }

  input = input || {};

  const projectName = String(
    input.projectName || ''
  ).trim();

  const details = String(
    input.details || ''
  ).trim();

  const typeId = String(
    input.projectTypeId || ''
  ).trim();

  const classId = String(
    input.projectClassId || 'PC01'
  ).trim();

  const priorityId = String(
    input.priorityId || 'P02'
  ).trim();

  const assigneeStaffId = String(

    input.assigneeStaffId ||
    user.staffId

  ).trim();


  // VALIDATION

  if (
    !projectName ||
    projectName.length > 300
  ) {

    throw new Error(
      'INVALID_PROJECT_NAME'
    );

  }

  if (details.length > 10000) {

    throw new Error(
      'INVALID_PROJECT_DETAILS'
    );

  }

  if (

    !/^[A-Za-z0-9_-]{1,100}$/.test(typeId) ||

    !/^[A-Za-z0-9_-]{1,100}$/.test(classId)

  ) {

    throw new Error(
      'INVALID_PROJECT_CLASSIFICATION'
    );

  }

  if (
    !['P01', 'P02', 'P03'].includes(priorityId)
  ) {

    throw new Error('INVALID_PRIORITY');

  }

  if (

    !assigneeStaffId ||

    assigneeStaffId.length > 200

  ) {

    throw new Error('INVALID_ASSIGNEE');

  }


  // DATE VALIDATION

  const startDate = myTaskProjectDate_(

    input.startDate

  );

  const dueDate = myTaskProjectDate_(

    input.dueDate

  );

  if (

    startDate &&

    dueDate &&

    startDate > dueDate

  ) {

    throw new Error('INVALID_DATE_RANGE');

  }


  // BUILD DATA

  return {

    projectId: Utilities.getUuid(),

    logId: Utilities.getUuid(),

    projectName: projectName,

    details: details,

    typeId: typeId,

    classId: classId,

    priorityId: priorityId,

    assigneeStaffId: assigneeStaffId,

    startDate: startDate,

    dueDate: dueDate

  };

}


// ==========================================
// 4. EXECUTE PROJECT CREATE
// ==========================================


function myTaskExecuteProjectCreate_(
  input,
  user,
  dryRun
) {

  const project = myTaskNewProjectPayload_(
    input,
    user
  );

  const result = myTaskSupabaseRpc_(
    'mytask_create_project_v2',
    {
      p_project: project,

      p_actor: {
        staffId: user.staffId,
        email: user.email,
        role: user.role
      },

      p_dry_run: dryRun === true
    }
  );

  if (
    !result ||
    result.success !== true ||
    result.projectId !== project.projectId ||
    result.logId !== project.logId ||
    result.dryRun !== (dryRun === true)
  ) {
    throw new Error(
      'PROJECT_CREATE_FAILED'
    );
  }

  // Validate initial status

  if (
    result.statusId !==
    MYTASK_CONFIG.STATUS.NOT_START
  ) {
    throw new Error(
      'INVALID_PROJECT_INITIAL_STATUS'
    );
  }

  return result;

}



// ==========================================
// 5. CREATE PROJECT API
// ==========================================

function createMyTaskProject(input) {

  const user = requireMyTaskUser_();

  // Setting "Who can create projects" (Administration page)
  if (!myTaskCanCreateProject_(user)) {
    return { success: false, error: 'PROJECT_CREATE_LEADERS_ONLY' };
  }

  // Links (SQL 028) are checked first, saved after the project. LinkService.js
  const links = myTaskProjectLinks_(input && input.links);

  // With headings (SQL 027): each task is under one of them. HeadingService.js
  if (input && Array.isArray(input.headings) && input.headings.length) {
    return myTaskApplyProjectLinks_(myTaskCreateProjectWithHeadings_(input, user), links, user);
  }

  // SQL 007: the form with an editable ID, company, watchers and tasks
  return myTaskApplyProjectLinks_(myTaskExecuteProjectCreateV3_(

    input,

    user,

    false

  ), links, user);

}


// ==========================================
// 5b. CREATE PROJECT WITH TASKS (SQL 007)
// Any signed-in staff member may create a project.
// ==========================================

function myTaskNewProjectPayloadV3_(input, user) {

  input = input || {};

  const text = function(value) { return String(value == null ? '' : value).trim(); };

  const projectCode = text(input.projectCode);
  const projectName = text(input.projectName);
  const details = text(input.details);
  const typeId = text(input.projectTypeId);
  const companyId = text(input.companyId);
  const priorityId = text(input.priorityId) || 'P02';
  const assignee = text(input.assigneeStaffId) || user.email;

  if (projectCode && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,29}$/.test(projectCode)) {
    throw new Error('INVALID_PROJECT_ID');
  }

  if (!projectName || projectName.length > 300) {
    throw new Error('INVALID_PROJECT_NAME');
  }

  if (details.length > 10000) {
    throw new Error('INVALID_PROJECT_DETAILS');
  }

  if (!/^[A-Za-z0-9_-]{1,100}$/.test(typeId)) {
    throw new Error('INVALID_PROJECT_TYPE');
  }

  if (companyId.length > 200) {
    throw new Error('INVALID_COMPANY');
  }

  if (!['P01', 'P02', 'P03'].includes(priorityId)) {
    throw new Error('INVALID_PRIORITY');
  }

  if (assignee.length > 200) {
    throw new Error('INVALID_ASSIGNEE');
  }

  const watchers = Array.isArray(input.watchers) ? input.watchers.map(text).filter(Boolean) : [];

  if (watchers.length > 20 || watchers.some(function(item) { return item.length > 200; })) {
    throw new Error('INVALID_WATCHERS');
  }

  const startDate = myTaskProjectDate_(input.startDate);
  const dueDate = myTaskProjectDate_(input.dueDate);

  if (startDate && dueDate && startDate > dueDate) {
    throw new Error('INVALID_DATE_RANGE');
  }

  const rows = Array.isArray(input.tasks) ? input.tasks : [];

  if (rows.length > 30) {
    throw new Error('INVALID_TASKS');
  }

  const tasks = rows.map(function(row) {

    row = row || {};

    const taskName = text(row.taskName);
    const taskAssignee = text(row.assignee);

    if (!taskName || taskName.length > 300) {
      throw new Error('INVALID_TASK_NAME');
    }

    if (taskAssignee.length > 200) {
      throw new Error('INVALID_ASSIGNEE');
    }

    return {
      taskId: Utilities.getUuid(),
      logId: Utilities.getUuid(),
      taskName: taskName,
      assignee: taskAssignee || assignee,
      dueDate: myTaskProjectDate_(row.dueDate)
    };

  });

  return {
    projectCode: projectCode,
    logId: Utilities.getUuid(),
    projectName: projectName,
    details: details,
    typeId: typeId,
    classId: 'PC01',
    companyId: companyId,
    priorityId: priorityId,
    assignee: assignee,
    watchers: watchers,
    startDate: startDate,
    dueDate: dueDate,
    tasks: tasks
  };

}


function myTaskExecuteProjectCreateV3_(input, user, dryRun) {

  const project = myTaskNewProjectPayloadV3_(input, user);

  let result = null;

  try {

    result = myTaskSupabaseRpc_(
      'mytask_create_project_v3',
      {
        p_project: project,
        p_actor: {
          staffId: user.staffId,
          email: user.email,
          role: user.role
        },
        p_dry_run: dryRun === true
      }
    );

  } catch (error) {

    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) {
      throw new Error('PROJECT_FORM_NOT_INSTALLED');
    }

    throw error;

  }

  // Things the person can fix come back as a code (ID already used, …)
  if (result && result.success === false && /^[A-Z_]{3,40}$/.test(String(result.error || ''))) {
    throw new Error(result.error);
  }

  if (
    !result ||
    result.success !== true ||
    !result.projectId ||
    result.logId !== project.logId ||
    result.dryRun !== (dryRun === true) ||
    result.statusId !== MYTASK_CONFIG.STATUS.NOT_START ||
    Number(result.tasksCreated) !== project.tasks.length
  ) {
    throw new Error('PROJECT_CREATE_FAILED');
  }

  return {
    success: true,
    dryRun: result.dryRun,
    projectId: result.projectId,
    projectCode: result.projectId,
    statusId: result.statusId,
    tasksCreated: project.tasks.length
  };

}


// ==========================================
// 6. TEST PROJECT CREATE SERVICE
// ==========================================

function testMyTaskProjectCreateService() {

  const started = Date.now();

  let passed = 0;
  let failed = 0;

  function assertTest(label, condition) {

    if (condition) {

      passed++;

      Logger.log('PASS | ' + label);

    } else {

      failed++;

      Logger.log('FAIL | ' + label);

    }

  }

  function isRejected(callback, message) {

    try {

      callback();

      return false;

    } catch (error) {

      return String(error.message)
        .includes(message);

    }

  }

  Logger.log('================================');
  Logger.log('MYTASK V2 CREATE PROJECT TEST');
  Logger.log('MODE: VALIDATION / PERMISSION');
  Logger.log('================================');


  // MOCK USERS

  const staff = {

    staffId: 'TEST01',

    email: 'staff@example.com',

    role: 'Staff'

  };

  const admin = {

    staffId: 'TEST02',

    email: 'admin@example.com',

    role: 'Admin'

  };

  const sample = {

    projectName: 'Test Project',

    projectTypeId: 'PT09',

    projectClassId: 'PC01'

  };


  // VALIDATION TESTS

  assertTest(

    'Staff cannot create project',

    isRejected(function() {

      myTaskNewProjectPayload_(
        sample,
        staff
      );

    }, 'ACCESS_DENIED')

  );


  assertTest(

    'Empty project name rejected',

    isRejected(function() {

      myTaskNewProjectPayload_(

        {

          ...sample,

          projectName: ''

        },

        admin

      );

    }, 'INVALID_PROJECT_NAME')

  );


  assertTest(

    'Invalid priority rejected',

    isRejected(function() {

      myTaskNewProjectPayload_(

        {

          ...sample,

          priorityId: 'P99'

        },

        admin

      );

    }, 'INVALID_PRIORITY')

  );


  assertTest(

    'Invalid date range rejected',

    isRejected(function() {

      myTaskNewProjectPayload_(

        {

          ...sample,

          startDate: '2026-12-20',

          dueDate: '2026-12-10'

        },

        admin

      );

    }, 'INVALID_DATE_RANGE')

  );


  const payload = myTaskNewProjectPayload_(

    sample,

    admin

  );

  assertTest(

    'Project default values correct',

    payload.priorityId === 'P02' &&

    payload.classId === 'PC01' &&

    payload.assigneeStaffId === admin.staffId

  );


  // REAL MASTER DATA

  const master = getMyTaskProjectMasterData();

  assertTest(

    'Project master data loaded',

    master.success === true &&

    master.projectTypes.length > 0 &&

    master.projectClasses.length > 0

  );

  Logger.log(

    'PROJECT TYPES: ' +

    master.projectTypes.length

  );

  Logger.log(

    'PROJECT CLASSES: ' +

    master.projectClasses.length

  );


  // REAL USER PERMISSION

  const user = requireMyTaskUser_();

  Logger.log(

    'CURRENT ROLE: ' + user.role

  );

  if (user.role === 'Staff') {

    assertTest(

      'Real Staff account cannot create project',

      isRejected(function() {

        createMyTaskProject(sample);

      }, 'ACCESS_DENIED')

    );

  } else {

    assertTest(

      'Admin or Owner has project permission',

      myTaskCanManageProject_(user)

    );

  }


  // TEST SUMMARY

  Logger.log('================================');
  Logger.log('CREATE PROJECT TEST COMPLETED');
  Logger.log('PASSED: ' + passed);
  Logger.log('FAILED: ' + failed);

  Logger.log(

    'EXECUTION TIME: ' +

    ((Date.now() - started) / 1000)
      .toFixed(2) +

    ' seconds'

  );

  if (failed > 0) {

    throw new Error(
      'CREATE PROJECT TEST FAILED'
    );

  }

  Logger.log(
    'ALL PROJECT CREATE VALIDATION TESTS PASSED'
  );

  Logger.log('================================');

}