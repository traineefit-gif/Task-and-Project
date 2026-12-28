
/**
 * MyTask V2
 * Project Read Service
 * Version: 1.1.0
 * Database: Supabase
 * Mode: READ ONLY
 * Support: New Status Mapping
 */


// ==========================================
// 1. VALIDATE PROJECT OPTIONS
// ==========================================

function myTaskProjectOptions_(input, user) {

  input = input || {};

  const scope = String(
    input.scope || 'accessible'
  );

  if (
    !['my', 'related', 'accessible', 'all']
      .includes(scope)
  ) {
    throw new Error('INVALID_PROJECT_SCOPE');
  }

  if (
    scope === 'all' &&
    !myTaskCanAccessAll_(user)
  ) {
    throw new Error(
      'ACCESS_DENIED: ALL_PROJECTS'
    );
  }

  const status = String(
    input.status || ''
  ).trim();

  const priority = String(
    input.priority || ''
  ).trim();

  const type = String(
    input.type || ''
  ).trim();

  const allowedStatuses = Object.values(
    MYTASK_CONFIG.STATUS
  );

  if (
    status &&
    !allowedStatuses.includes(status)
  ) {
    throw new Error('INVALID_STATUS');
  }

  if (
    priority &&
    !['P01', 'P02', 'P03'].includes(priority)
  ) {
    throw new Error('INVALID_PRIORITY');
  }

  if (
    type &&
    !/^[A-Za-z0-9_-]{1,100}$/.test(type)
  ) {
    throw new Error('INVALID_PROJECT_TYPE');
  }

  const page = Math.max(
    1,
    Math.floor(Number(input.page) || 1)
  );

  const pageSize = Math.max(
    1,
    Math.min(
      MYTASK_CONFIG.MAX_PAGE_SIZE,
      Math.floor(
        Number(input.pageSize) ||
        MYTASK_CONFIG.DEFAULT_PAGE_SIZE
      )
    )
  );

  if (!Number.isSafeInteger(page)) {
    throw new Error('INVALID_PAGE');
  }

  return {
    scope: scope,
    status: status,
    priority: priority,
    type: type,
    page: page,
    pageSize: pageSize,
    search: String(input.search || '')
      .trim()
      .toLowerCase()
      .slice(0, 200)
  };

}


// ==========================================
// 2. PROJECT SEARCH
// ==========================================

function myTaskProjectMatchesSearch_(
  project,
  search
) {

  return [

    project.ID_Project,
    project.Project_Name,
    project.Project_Name_TrTH,
    project.Project_Name_TrEN,
    project.Project_Name_TrJP

  ].some(function(value) {

    return String(value || '')
      .toLowerCase()
      .includes(search);

  });

}


// ==========================================
// 3. PROJECT PERMISSION FILTER
// ==========================================

function myTaskProjectVisible_(
  user,
  project,
  config
) {

  if (
    !myTaskCanViewProject_(
      user,
      project
    )
  ) {
    return false;
  }

  if (
    config.scope === 'my' &&
    !myTaskMatchesPerson_(
      project.Person_In_Charge,
      user
    )
  ) {
    return false;
  }

  if (
    config.scope === 'related' &&
    !myTaskMatchesPerson_(
      project.Related_Person_In_Charge,
      user
    )
  ) {
    return false;
  }

  if (
    config.search &&
    !myTaskProjectMatchesSearch_(
      project,
      config.search
    )
  ) {
    return false;
  }

  return true;

}


// ==========================================
// 4. PAGED DATABASE READER
// ==========================================

// Rows per request. Supabase returns at most 1,000 rows per request by default,
// so a page with fewer than 500 rows is always the last one.
var MYTASK_PAGE_ROWS_ = 500;

// The query of page 1, for reading it in parallel with other requests
function myTaskProjectFirstPage_(query) {
  return Object.assign({}, query, { limit: MYTASK_PAGE_ROWS_, offset: 0 });
}

// firstRows (optional): page 1, already read together with other requests
// (myTaskProjectFirstPage_ gives the matching query).
function myTaskProjectPaged_(
  table,
  query,
  keep,
  firstRows
) {

  let offset = 0;

  const result = [];

  for (let i = 0; i < 200; i++) {

    const rows = i === 0 && Array.isArray(firstRows)
      ? firstRows
      : myTaskSupabaseGet_(

      table,

      {
        ...query,
        limit: MYTASK_PAGE_ROWS_,
        offset: offset
      },

      true

    );

    if (!rows.length) {
      return result;
    }

    result.push(
      ...rows.filter(keep)
    );

    offset += rows.length;

    // Speed: a short page is the last page, so no extra empty request
    if (rows.length < MYTASK_PAGE_ROWS_) {
      return result;
    }

  }

  throw new Error(
    'PROJECT_SCAN_LIMIT_EXCEEDED'
  );

}


// ==========================================
// 4b. PROJECTS TO CHOOSE FROM (create-task popup)
// ==========================================

// Projects the user can read that are still open (not completed, not cancelled),
// first the ones this user puts tasks in most often (main tasks the user made in the
// last 30 days), then the busiest: most open tasks (not done / not cancelled), then most tasks,
// then the newest ID. Only what the "Project" box needs.
function getMyTaskProjectOptions() {

  const user = requireMyTaskUser_();

  const closed = [
    MYTASK_CONFIG.STATUS.COMPLETED,
    MYTASK_CONFIG.STATUS.CANCEL
  ];

  const projectQuery = {
    select: [
      'ID_Project',
      'Project_Name',
      'Project_Name_TrTH',
      'Project_Name_TrEN',
      'Project_Name_TrJP',
      'Person_In_Charge',
      'Related_Person_In_Charge',
      'ID_Status',
      'ID_ProjectType'
    ].join(','),
    order: 'ID_Project.desc'
  };

  // Only small columns of the tasks that belong to a project (for the counts)
  const taskQuery = {
    select: 'ID_Task,ID_Project,ID_Status,Parent_Task_ID,Created_By,Created_Date',
    ID_Project: 'not.is.null',
    order: 'ID_Task.asc'
  };

  // Projects in the trash are not offered (SQL 013)
  const trash = myTaskProjectTrashSet_();

  // Speed: the first page of projects and of tasks are read at the same time
  const reads = myTaskSupabaseParallel_([
    { table: 'TD_Project', query: myTaskProjectFirstPage_(projectQuery) },
    { table: 'TD_Task', query: myTaskProjectFirstPage_(taskQuery) }
  ]);

  const projects = myTaskProjectPaged_(
    'TD_Project',
    projectQuery,
    function(project) {
      return !closed.includes(project.ID_Status) &&
        !trash[String(project.ID_Project || '').trim()] &&
        myTaskCanViewProject_(user, project);
    },
    myTaskParallelValue_(reads[0])
  );

  // Task counts per project. Without them the list still works (newest first).
  const mineFrom = myTaskOverviewAddDays_(myTaskDashboardToday_(), -29);

  const counts = {};

  try {

    myTaskProjectPaged_(
      'TD_Task',
      taskQuery,
      function(task) {
        const id = String(task.ID_Project || '').trim();
        if (!id) return false;
        const count = counts[id] || (counts[id] = { mine: 0, open: 0, total: 0 });
        count.total++;
        if (!closed.includes(task.ID_Status)) count.open++;

        if (
          !String(task.Parent_Task_ID || '').trim() &&
          myTaskMatchesPerson_(task.Created_By, user) &&
          (myTaskDashboardDate_(String(task.Created_Date || '').trim().split(/[ T]/)[0]) || '') >= mineFrom
        ) count.mine++;
        return false; // only counted, not kept
      },
      reads[1].ok ? reads[1].value : undefined
    );

  } catch (error) {

    console.warn('Project task counts not read: ' + error.message);

  }

  const countOf = function(project) {
    return counts[String(project.ID_Project || '').trim()] || { mine: 0, open: 0, total: 0 };
  };

  // Used most by this user, then busiest; the original order (newest ID first) breaks ties
  projects.forEach(function(project, index) { project.__order = index; });

  projects.sort(function(a, b) {
    const ca = countOf(a);
    const cb = countOf(b);
    return (cb.mine - ca.mine) || (cb.open - ca.open) || (cb.total - ca.total) || (a.__order - b.__order);
  });

  // Project types, to narrow the list by type. Without them the list still works.
  let types = [];

  try {

    types = myTaskSupabaseGet_(
      'CD_ProjectType',
      {
        select: 'ID_ProjectType,Type_Name,Sort_Order',
        order: 'Sort_Order.asc'
      },
      true
    ).map(function(type) {
      return {
        ID_ProjectType: type.ID_ProjectType,
        Type_Name: type.Type_Name
      };
    });

  } catch (error) {

    console.warn('Project types not read: ' + error.message);

  }

  return {
    success: true,
    types: types,
    projects: projects.map(function(project) {
      return {
        ID_Project: project.ID_Project,
        ID_ProjectType: project.ID_ProjectType,
        openTasks: countOf(project).open,
        Project_Name: project.Project_Name,
        Project_Name_TrTH: project.Project_Name_TrTH,
        Project_Name_TrEN: project.Project_Name_TrEN,
        Project_Name_TrJP: project.Project_Name_TrJP
      };
    })
  };

}


// ==========================================
// 5. PROJECT LIST API
// ==========================================

function getMyTaskProjectList(options) {

  const user = requireMyTaskUser_();

  const config = myTaskProjectOptions_(
    options,
    user
  );

  const query = {

    select: [

      'ID_Project',
      'Project_Name',
      'Project_Name_TrTH',
      'Project_Name_TrEN',
      'Project_Name_TrJP',
      'ID_ProjectType',
      'ID_ProjectClass',
      'Person_In_Charge',
      'Related_Person_In_Charge',
      'ID_Status',
      'ID_Priority',
      'Start_Date',
      'Due_Date',
      'Completed_Date'

    ].join(','),

    order: 'ID_Project.asc'

  };

  if (config.status) {

    query.ID_Status =
      'eq.' + config.status;

  }

  if (config.priority) {

    query.ID_Priority =
      'eq.' + config.priority;

  }

  if (config.type) {

    query.ID_ProjectType =
      'eq.' + config.type;

  }

  const trash = myTaskProjectTrashSet_();

  const projects = myTaskProjectPaged_(

    'TD_Project',

    query,

    function(project) {

      // Projects in the trash are not listed (SQL 013)
      if (trash[String(project.ID_Project || '').trim()]) return false;

      return myTaskProjectVisible_(
        user,
        project,
        config
      );

    }

  );

  // Links per project (SQL 028) and the order asked for; the paging comes after it
  const links = options && options.withLinks === true ? myTaskProjectLinkCounts_() : null;

  if (links) {
    projects.forEach(function(project) { project.linkCount = links[project.ID_Project] || 0; });
  }

  const mineFirst = Boolean(options && options.mineFirst === true);
  const linksFirst = Boolean(links && options.linksFirst === true);

  if (mineFirst || linksFirst) {
    const rank = function(project) {
      return (mineFirst && myTaskMatchesPerson_(project.Person_In_Charge, user) ? 2 : 0) +
        (linksFirst && project.linkCount ? 1 : 0);
    };
    projects.map(function(project, index) { return { project: project, rank: rank(project), index: index }; })
      .sort(function(a, b) { return (b.rank - a.rank) || (a.index - b.index); })
      .forEach(function(item, index) { projects[index] = item.project; });
  }

  const total = projects.length;

  const start =
    (config.page - 1) * config.pageSize;

  const pageProjects = projects.slice(
    start,
    start + config.pageSize
  );

  // Design C: % done of each project on this page (SQL 006), only when the
  // projects page asks for it (other callers do not need the extra read)
  const progress = options && options.withProgress === true
    ? myTaskProjectProgress_(pageProjects)
    : null;

  if (progress) {
    pageProjects.forEach(function(project) {
      project.progress = progress[project.ID_Project] || {
        total: 0, done: 0, doing: 0, waiting: 0, pending: 0, notStarted: 0, late: 0
      };
    });
  }

  return {

    success: true,

    projects: pageProjects,

    progressAvailable: Boolean(progress),

    // false: SQL 028 is not installed
    linksAvailable: Boolean(links),

    // Setting "Who can create projects" (Administration page)
    canCreateProject: myTaskCanCreateProject_(user),

    // Projects in the trash (IDs; tasks of these show a trash mark)
    projectTrash: Object.keys(trash),

    total: total,

    page: config.page,

    pageSize: config.pageSize,

    totalPages: Math.ceil(
      total / config.pageSize
    )

  };

}


// { projectId: number of links }, or null when they cannot be read
function myTaskProjectLinkCounts_() {
  const counts = {};
  try {
    myTaskProjectPaged_('TD_ProjectLink', { select: 'ID_Link,ID_Project', order: 'ID_Link.asc' }, function(row) {
      const id = String(row.ID_Project || '').trim();
      if (id) counts[id] = (counts[id] || 0) + 1;
      return false; // only counted, not kept
    });
    return counts;
  } catch (error) {
    console.warn('Project links not counted: ' + error.message);
    return null;
  }
}


// ==========================================
// 5b. PROGRESS OF THE PROJECTS ON A PAGE (SQL 006)
// ==========================================

// { projectId: { total, done, doing, waiting, pending, notStarted, late } }
// Main tasks only, cancelled and old "On hold" ones left out (see sql/030_no_on_hold.sql).
// null when it cannot be read; SQL 006 not run yet is remembered 10 minutes.
function myTaskProjectProgress_(projects) {

  const ids = (projects || [])
    .map(function(project) { return String(project.ID_Project || '').trim(); })
    .filter(Boolean)
    .slice(0, 200);

  if (!ids.length) {
    return {};
  }

  if (myTaskCacheGet_('PROJECT_PROGRESS_MISSING')) {
    return null;
  }

  try {

    const rows = myTaskSupabaseRpc_(
      'mytask_get_project_progress_v1',
      { p_project_ids: ids }
    );

    const map = {};

    (Array.isArray(rows) ? rows : []).forEach(function(row) {
      if (!row || !row.projectId) return;
      map[row.projectId] = {
        total: Math.max(0, (Number(row.total) || 0) - (Number(row.pending) || 0)),
        done: Number(row.done) || 0,
        doing: Number(row.doing) || 0,
        waiting: Number(row.waiting) || 0,
        pending: Number(row.pending) || 0,
        notStarted: Number(row.notStarted) || 0,
        late: Number(row.late) || 0
      };
    });

    return map;

  } catch (error) {

    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) {
      myTaskCachePut_('PROJECT_PROGRESS_MISSING', true, 600);
    } else {
      console.warn('Project progress not read: ' + error.message);
    }

    return null;

  }

}


// ==========================================
// 6. PROJECT TASK SUMMARY
// ==========================================

function myTaskProjectSummary_(tasks) {

  const STATUS = MYTASK_CONFIG.STATUS;

  tasks = Array.isArray(tasks)
    ? tasks
    : [];

  const summary = {

    total: tasks.length,

    notStart: 0,

    ongoing: 0,

    waiting: 0,

    pending: 0,

    completed: 0,

    cancelled: 0,

    unknown: 0,

    progress: 0

  };

  tasks.forEach(function(task) {

    const status = task
      ? task.ID_Status
      : null;

    switch (status) {

      case STATUS.NOT_START:
        summary.notStart++;
        break;

      case STATUS.ONGOING:
        summary.ongoing++;
        break;

      case STATUS.WAITING:
        summary.waiting++;
        break;

      case STATUS.PENDING:
        summary.pending++;
        break;

      case STATUS.COMPLETED:
        summary.completed++;
        break;

      case STATUS.CANCEL:
        summary.cancelled++;
        break;

      default:
        summary.unknown++;
        break;

    }

  });

  summary.progress = summary.total

    ? Math.round(
        summary.completed *
        100 /
        summary.total
      )

    : 0;

  return summary;

}


// ==========================================
// 7. PROJECT DETAIL API
// ==========================================

function getMyTaskProjectDetail(
  projectId,
  options
) {

  const user = requireMyTaskUser_();

  projectId = String(
    projectId || ''
  ).trim();

  if (
    !projectId ||
    projectId.length > 200
  ) {
    throw new Error('INVALID_PROJECT_ID');
  }


  // FIND PROJECT

  const projectQuery = {

      select: [

        'ID_Project',
        'Project_Name',
        'Project_details',
        'Project_Name_TrTH',
        'Project_Name_TrEN',
        'Project_Name_TrJP',
        'Note_TrTH',
        'Note_TrEN',
        'Note_TrJP',
        'ID_ProjectType',
        'ID_ProjectClass',
        'ID_Company',
        'Person_In_Charge',
        'Related_Person_In_Charge',
        'ID_Status',
        'ID_Priority',
        'Start_Date',
        'Due_Date',
        'Completed_Date'

      ].join(','),

      ID_Project: 'eq.' + projectId,

      limit: 2

  };

  const taskQuery = {

      select: [

        'ID_Task',
        'Parent_Task_ID',
        'ID_Project',
        'Task_Name',
        'Task_Name_TrTH',
        'Task_Name_TrEN',
        'Task_Name_TrJP',
        'Person_In_Charge',
        'Related_Person_In_Charge',
        'ID_Status',
        'ID_Priority',
        'Waiting_Reason',
        'Start_Date',
        'Due_Date',
        'Completed_Date',
        'Created_Date'

      ].join(','),

      ID_Project: 'eq.' + projectId,

      order: 'ID_Task.asc'
  };

  // Speed: the project and the first page of its tasks are read together;
  // the tasks are used only after the permission check below.
  const reads = myTaskSupabaseParallel_([
    { table: 'TD_Project', query: projectQuery },
    { table: 'TD_Task', query: myTaskProjectFirstPage_(taskQuery) }
  ]);

  const rows = myTaskParallelValue_(reads[0]);

  const project = rows.length === 1

    ? rows[0]

    : null;


  // CHECK PROJECT PERMISSION

  if (

    !project ||

    project.ID_Project !== projectId ||

    !myTaskCanViewProject_(
      user,
      project
    )

  ) {

    throw new Error(
      'ACCESS_DENIED_OR_PROJECT_NOT_FOUND'
    );

  }


  // FETCH TASKS IN PROJECT

  const tasks = myTaskProjectPaged_(

    'TD_Task',

    taskQuery,

    function(task) {

      if (task.ID_Project !== projectId) return false;

      // Listed for everyone (name, person, status); opened only by its own people
      if (!myTaskCanReadTask_(user, task)) task.locked = true;

      return true;

    },

    myTaskParallelValue_(reads[1])

  );


  // TASK PAGINATION

  options = options || {};

  const config = myTaskProjectOptions_(

    {

      page: options.page,

      pageSize:
        options.pageSize ||
        MYTASK_CONFIG.MAX_PAGE_SIZE

    },

    user

  );

  const start =
    (config.page - 1) * config.pageSize;


  // RETURN DETAILS

  return {

    success: true,

    project: project,

    tasks: tasks.slice(
      start,
      start + config.pageSize
    ),

    // % of the project: main tasks only (subtasks are a checklist inside them),
    // cancelled and old "On hold" ones not counted
    taskSummary:
      myTaskProjectSummary_(tasks.filter(function(task) {
        return !String(task.Parent_Task_ID || '').trim() &&
          ![MYTASK_CONFIG.STATUS.PENDING, MYTASK_CONFIG.STATUS.CANCEL].includes(task.ID_Status);
      })),

    page: config.page,

    pageSize: config.pageSize,

    totalPages: Math.ceil(
      tasks.length / config.pageSize
    ),

    permissions: {

      canEdit:
        myTaskCanManageProject_(user),

      // Everyone who can see the project may comment on it
      canComment:
        myTaskCanViewProject_(user, project)

    }

  };

}


// ==========================================
// 8. TEST PROJECT READ SERVICE
// ==========================================

function testMyTaskProjectReadService() {

  const started = Date.now();

  let passed = 0;
  let failed = 0;
  let skipped = 0;

  const STATUS = MYTASK_CONFIG.STATUS;


  function assertTest(label, condition) {

    if (condition) {

      passed++;

      Logger.log('PASS | ' + label);

    } else {

      failed++;

      Logger.log('FAIL | ' + label);

    }

  }


  function skipTest(label) {

    skipped++;

    Logger.log('SKIP | ' + label);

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
  Logger.log('MYTASK V2 PROJECT READ TEST');
  Logger.log('VERSION: 1.1.0');
  Logger.log('MODE: READ ONLY');
  Logger.log('================================');


  // ======================================
  // A. MOCK PROJECT MEMBERSHIP
  // ======================================

  const mockUser = {

    staffId: 'TEST01',

    email: 'staff@example.com',

    role: 'Staff'

  };

  const mockProject = {

    ID_Project: 'P001',

    Project_Name: 'Test Project',

    Project_Name_TrTH: 'ทดสอบระบบ',

    Project_Name_TrJP: '開発',

    Person_In_Charge: 'other@example.com',

    Related_Person_In_Charge: ''

  };


  assertTest(

    'Primary assignee can read project',

    myTaskCanReadProject_(

      mockUser,

      {

        ...mockProject,

        Person_In_Charge: mockUser.email

      }

    )

  );


  assertTest(

    'Related person can read project',

    myTaskCanReadProject_(

      mockUser,

      {

        ...mockProject,

        Related_Person_In_Charge:
          mockUser.email

      }

    )

  );


  assertTest(

    'Unrelated staff rejected',

    !myTaskCanReadProject_(
      mockUser,
      mockProject
    )

  );


  assertTest(

    'Staff cannot access all projects',

    isRejected(function() {

      myTaskProjectOptions_(
        { scope: 'all' },
        mockUser
      );

    }, 'ACCESS_DENIED')

  );


  assertTest(

    'Multilingual search',

    myTaskProjectMatchesSearch_(
      mockProject,
      'ทดสอบ'
    ) &&

    myTaskProjectMatchesSearch_(
      mockProject,
      'test'
    ) &&

    myTaskProjectMatchesSearch_(
      mockProject,
      '開発'
    )

  );


  // ======================================
  // B. STATUS FILTER VALIDATION
  // ======================================

  assertTest(

    'All 6 statuses accepted',

    Object.values(STATUS).length === 6 &&

    Object.values(STATUS).every(
      function(status) {

        return myTaskProjectOptions_(

          { status: status },

          mockUser

        ).status === status;

      }
    )

  );


  assertTest(

    'Invalid status rejected',

    isRejected(function() {

      myTaskProjectOptions_(
        { status: 'S99' },
        mockUser
      );

    }, 'INVALID_STATUS')

  );


  assertTest(

    'Waiting filter is S05',

    myTaskProjectOptions_(
      { status: STATUS.WAITING },
      mockUser
    ).status === 'S05'

  );


  assertTest(

    'Cancel filter is S06',

    myTaskProjectOptions_(
      { status: STATUS.CANCEL },
      mockUser
    ).status === 'S06'

  );


  // ======================================
  // C. MOCK PROJECT SUMMARY
  // ======================================

  const mockTasks = [

    { ID_Status: 'S01' },

    { ID_Status: 'S02' },

    { ID_Status: 'S05' },

    { ID_Status: 'S03' },

    { ID_Status: 'S04' },

    { ID_Status: 'S04' },

    { ID_Status: 'S06' },

    { ID_Status: 'S99' }

  ];

  const mockSummary =
    myTaskProjectSummary_(mockTasks);


  assertTest(

    'NotStart counted correctly',

    mockSummary.notStart === 1

  );


  assertTest(

    'Ongoing counted correctly',

    mockSummary.ongoing === 1

  );


  assertTest(

    'Waiting counted correctly',

    mockSummary.waiting === 1

  );


  assertTest(

    'Pending counted correctly',

    mockSummary.pending === 1

  );


  assertTest(

    'Completed counted correctly',

    mockSummary.completed === 2

  );


  assertTest(

    'Cancel counted correctly',

    mockSummary.cancelled === 1

  );


  assertTest(

    'Unknown status handled safely',

    mockSummary.unknown === 1

  );


  assertTest(

    'Mock summary total consistent',

    mockSummary.total === 8 &&

    mockSummary.notStart +

    mockSummary.ongoing +

    mockSummary.waiting +

    mockSummary.pending +

    mockSummary.completed +

    mockSummary.cancelled +

    mockSummary.unknown === 8

  );


  assertTest(

    'Mock project progress correct',

    mockSummary.progress === 25

  );


  const emptySummary =
    myTaskProjectSummary_([]);


  assertTest(

    'Empty project summary handled',

    emptySummary.total === 0 &&

    emptySummary.progress === 0 &&

    emptySummary.notStart === 0 &&

    emptySummary.waiting === 0 &&

    emptySummary.cancelled === 0

  );


  // ======================================
  // D. REAL USER AND PROJECT LIST
  // ======================================

  const user = requireMyTaskUser_();

  Logger.log(
    'CURRENT ROLE: ' + user.role
  );


  const result = getMyTaskProjectList({

    scope: 'accessible',

    page: 1,

    pageSize: 25

  });


  assertTest(

    'Project list API success',

    result.success === true

  );


  assertTest(

    'Pagination consistency',

    result.projects.length <= 25 &&

    result.totalPages ===
      Math.ceil(result.total / 25)

  );


  assertTest(

    'All projects respect permissions',

    result.projects.every(function(project) {

      return myTaskCanReadProject_(
        user,
        project
      );

    })

  );


  // ======================================
  // E. REAL STATUS FILTERS
  // ======================================

  const waitingProjects =
    getMyTaskProjectList({

      scope: 'accessible',

      status: STATUS.WAITING,

      page: 1,

      pageSize: 100

    });


  assertTest(

    'Waiting project filter API success',

    waitingProjects.success === true &&

    waitingProjects.projects.every(
      function(project) {

        return project.ID_Status ===
          STATUS.WAITING &&

          myTaskCanReadProject_(
            user,
            project
          );

      }
    )

  );


  const cancelledProjects =
    getMyTaskProjectList({

      scope: 'accessible',

      status: STATUS.CANCEL,

      page: 1,

      pageSize: 100

    });


  assertTest(

    'Cancel project filter API success',

    cancelledProjects.success === true &&

    cancelledProjects.projects.every(
      function(project) {

        return project.ID_Status ===
          STATUS.CANCEL &&

          myTaskCanReadProject_(
            user,
            project
          );

      }
    )

  );


  // ======================================
  // F. UNKNOWN PROJECT PROTECTION
  // ======================================

  assertTest(

    'Unknown project rejected',

    isRejected(function() {

      getMyTaskProjectDetail(
        Utilities.getUuid()
      );

    }, 'ACCESS_DENIED_OR_PROJECT_NOT_FOUND')

  );


  // ======================================
  // G. PROJECT DETAIL TEST
  // ======================================

  if (result.projects.length > 0) {

    const selected = result.projects[0];

    const detail = getMyTaskProjectDetail(
      selected.ID_Project
    );


    assertTest(

      'Project detail API success',

      detail.success === true &&

      detail.project.ID_Project ===
        selected.ID_Project

    );


    assertTest(

      'Project task relationships and permissions',

      detail.tasks.every(function(task) {

        return (

          task.ID_Project ===
            selected.ID_Project &&

          myTaskCanReadTask_(
            user,
            task
          )

        );

      })

    );


    const summary = detail.taskSummary;


    assertTest(

      'Project task summary consistency',

      summary.total >= detail.tasks.length &&

      summary.completed <= summary.total &&

      summary.progress === (

        summary.total

          ? Math.round(

              summary.completed *
              100 /
              summary.total

            )

          : 0

      )

    );


    assertTest(

      'Project status totals consistent',

      summary.notStart +

      summary.ongoing +

      summary.waiting +

      summary.pending +

      summary.completed +

      summary.cancelled +

      summary.unknown === summary.total

    );


    assertTest(

      'Project edit permission consistent',

      detail.permissions.canEdit ===
        myTaskCanManageProject_(user)

    );


    if (detail.tasks.length > 0) {

      assertTest(

        'Task Waiting_Reason field returned',

        detail.tasks.every(function(task) {

          return Object.prototype
            .hasOwnProperty.call(

              task,

              'Waiting_Reason'

            );

        })

      );

    } else {

      skipTest(
        'No accessible project tasks for field test'
      );

    }


    Logger.log(
      'PROJECT TASKS: ' + summary.total
    );

    Logger.log(
      'NOT START: ' + summary.notStart
    );

    Logger.log(
      'ONGOING: ' + summary.ongoing
    );

    Logger.log(
      'WAITING: ' + summary.waiting
    );

    Logger.log(
      'PENDING: ' + summary.pending
    );

    Logger.log(
      'COMPLETED: ' + summary.completed
    );

    Logger.log(
      'CANCELLED: ' + summary.cancelled
    );

    Logger.log(
      'UNKNOWN: ' + summary.unknown
    );

    Logger.log(

      'PROJECT PROGRESS: ' +

      summary.progress + '%'

    );

  } else {

    skipped += 6;

    Logger.log(
      'SKIP | No accessible project for detail tests'
    );

  }


  // ======================================
  // H. TEST SUMMARY
  // ======================================

  Logger.log('--------------------------------');

  Logger.log(

    'ACCESSIBLE PROJECTS: ' +
    result.total

  );

  Logger.log(

    'PROJECTS RETURNED: ' +
    result.projects.length

  );

  Logger.log(

    'TOTAL PAGES: ' +
    result.totalPages

  );

  Logger.log(

    'WAITING PROJECTS: ' +
    waitingProjects.total

  );

  Logger.log(

    'CANCELLED PROJECTS: ' +
    cancelledProjects.total

  );

  Logger.log('================================');
  Logger.log('PROJECT READ TEST COMPLETED');

  Logger.log('PASSED: ' + passed);
  Logger.log('FAILED: ' + failed);
  Logger.log('SKIPPED: ' + skipped);

  Logger.log(

    'EXECUTION TIME: ' +

    ((Date.now() - started) / 1000)
      .toFixed(2) +

    ' seconds'

  );

  if (failed > 0) {

    throw new Error(
      'PROJECT READ TEST FAILED'
    );

  }

  Logger.log(
    'ALL EXECUTED PROJECT READ TESTS PASSED'
  );

  Logger.log('================================');

}
