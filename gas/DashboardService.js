
/**
 * MyTask V2
 * Dashboard Service
 * Version: 2.0.0
 * Database: Supabase
 * Backend: Optimized Snapshot RPC
 * Mode: READ ONLY
 */


// ==========================================
// 01. NORMALIZE DATE
// ==========================================

function myTaskDashboardDate_(value) {

  const text = String(value || '').trim();

  if (!text) {
    return null;
  }

  let year;
  let month;
  let day;

  let match = text.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/
  );

  if (match) {

    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);

  } else {

    match = text.match(
      /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/
    );

    if (!match) {
      return null;
    }

    day = Number(match[1]);
    month = Number(match[2]);
    year = Number(match[3]);

    // SUPPORT MM/DD/YYYY WHEN UNAMBIGUOUS

    if (month > 12 && day <= 12) {

      const temp = day;
      day = month;
      month = temp;

    }

  }


  // BUDDHIST YEAR

  if (year >= 2400 && year <= 2699) {

    year -= 543;

  }


  // VALIDATE DATE

  if (
    year < 1900 ||
    year > 2399 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {

    return null;

  }

  const date = new Date(
    Date.UTC(year, month - 1, day)
  );

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {

    return null;

  }

  return date.toISOString().slice(0, 10);

}


// ==========================================
// 02. GET TODAY IN THAILAND
// ==========================================

function myTaskDashboardToday_() {

  return Utilities.formatDate(
    new Date(),
    MYTASK_CONFIG.TIMEZONE,
    'yyyy-MM-dd'
  );

}


// ==========================================
// 03. OPEN STATUS HELPER
// ==========================================

function myTaskDashboardIsOpen_(statusId) {

  const status = String(
    statusId || ''
  ).trim();

  const S = MYTASK_CONFIG.STATUS;

  return [

    S.NOT_START,
    S.ONGOING,
    S.WAITING,
    S.PENDING

  ].includes(status);

}


// ==========================================
// 04. TASK / PROJECT SUMMARY
// ==========================================

function myTaskDashboardSummary_(rows, today) {

  const S = MYTASK_CONFIG.STATUS;

  const summary = {

    total: rows.length,

    notStart: 0,
    ongoing: 0,
    waiting: 0,
    pending: 0,
    completed: 0,
    cancelled: 0,
    unknownStatus: 0,

    open: 0,
    overdue: 0,
    dueToday: 0,
    upcoming: 0,
    noDueDate: 0,
    invalidDueDate: 0,

    completionRate: 0

  };


  const statusMap = {

    [S.NOT_START]: 'notStart',
    [S.ONGOING]: 'ongoing',
    [S.WAITING]: 'waiting',
    [S.PENDING]: 'pending',
    [S.COMPLETED]: 'completed',
    [S.CANCEL]: 'cancelled'

  };


  rows.forEach(function(row) {

    const status = String(
      row.ID_Status || ''
    ).trim();

    const key =
      Object.prototype.hasOwnProperty.call(
        statusMap,
        status
      )
        ? statusMap[status]
        : 'unknownStatus';

    summary[key]++;


    // OPEN ITEMS ONLY

    if (!myTaskDashboardIsOpen_(status)) {
      return;
    }

    summary.open++;


    // NO DUE DATE

    if (!String(row.Due_Date || '').trim()) {

      summary.noDueDate++;
      return;

    }


    // INVALID DUE DATE

    const due = myTaskDashboardDate_(
      row.Due_Date
    );

    if (!due) {

      summary.invalidDueDate++;
      return;

    }


    // CLASSIFY DUE DATE

    if (due < today) {

      summary.overdue++;

    } else if (due === today) {

      summary.dueToday++;

    } else {

      summary.upcoming++;

    }

  });


  // COMPLETION RATE

  summary.completionRate = summary.total

    ? Math.round(
        summary.completed * 100 /
        summary.total
      )

    : 0;


  return summary;

}


// ==========================================
// 05. BUILD DUE TASK LISTS
// ==========================================

function myTaskDashboardDueLists_(tasks, today) {

  const active = tasks.filter(function(task) {

    return myTaskDashboardIsOpen_(
      task.ID_Status
    );

  });


  const dated = active.map(function(task) {

    return {

      ...task,

      normalizedDueDate:
        myTaskDashboardDate_(
          task.Due_Date
        )

    };

  }).filter(function(task) {

    return Boolean(task.normalizedDueDate);

  });


  // SORT BY DUE DATE AND TASK ID

  dated.sort(function(a, b) {

    return a.normalizedDueDate.localeCompare(
      b.normalizedDueDate
    ) ||

    String(a.ID_Task).localeCompare(
      String(b.ID_Task)
    );

  });


  // MAXIMUM 10 ITEMS PER GROUP

  return {

    overdueTasks: dated.filter(function(task) {

      return task.normalizedDueDate < today;

    }).slice(0, 10),


    dueTodayTasks: dated.filter(function(task) {

      return task.normalizedDueDate === today;

    }).slice(0, 10),


    upcomingTasks: dated.filter(function(task) {

      return task.normalizedDueDate > today;

    }).slice(0, 10)

  };

}


// ==========================================
// 06. LEGACY DASHBOARD API
// KEEP FOR COMPARISON AND ROLLBACK
// ==========================================

function myTaskGetLegacyDashboard_() {

  const user = requireMyTaskUser_();

  const today = myTaskDashboardToday_();


  const tasks = myTaskFetchTaskRows_(
    user,
    {
      scope: 'accessible',
      status: '',
      priority: ''
    }
  );


  const myTasks = tasks.filter(function(task) {

    return myTaskMatchesPerson_(
      task.Person_In_Charge,
      user
    );

  });


  const relatedTasks = tasks.filter(function(task) {

    return myTaskMatchesPerson_(
      task.Related_Person_In_Charge,
      user
    );

  });


  const trash = myTaskProjectTrashSet_();

  const projects = myTaskProjectPaged_(
    'TD_Project',
    {
      select: [
        'ID_Project',
        'Person_In_Charge',
        'Related_Person_In_Charge',
        'ID_Status',
        'Due_Date'
      ].join(','),

      order: 'ID_Project.asc'
    },

    function(project) {

      // Projects in the trash are not counted (SQL 013)
      return !trash[String(project.ID_Project || '').trim()] &&
        myTaskCanReadProject_(
          user,
          project
        );

    }

  );


  const lists = myTaskDashboardDueLists_(
    myTasks,
    today
  );


  return {

    success: true,

    today: today,

    generatedAt: new Date().toISOString(),

    role: user.role,

    myTasks: myTaskDashboardSummary_(
      myTasks,
      today
    ),

    relatedTasks: myTaskDashboardSummary_(
      relatedTasks,
      today
    ),

    accessibleTasks: myTaskDashboardSummary_(
      tasks,
      today
    ),

    projects: myTaskDashboardSummary_(
      projects,
      today
    ),

    overdueTasks: lists.overdueTasks,

    dueTodayTasks: lists.dueTodayTasks,

    upcomingTasks: lists.upcomingTasks

  };

}


// ==========================================
// 07. OPTIMIZED DASHBOARD SNAPSHOT RPC
// ==========================================

function myTaskDashboardSnapshot_(user) {

  const result = myTaskSupabaseRpc_(
    'mytask_get_dashboard_snapshot_v2',
    {
      p_actor: {

        staffId: user.staffId,

        email: user.email,

        role: user.role

      }
    }
  );


  // VALIDATE RPC RESPONSE

  if (
    !result ||
    result.success !== true ||
    result.role !== user.role ||
    !Array.isArray(result.tasks) ||
    !Array.isArray(result.projects) ||
    result.taskCount !== result.tasks.length ||
    result.projectCount !== result.projects.length
  ) {

    throw new Error(
      'INVALID_DASHBOARD_SNAPSHOT_RESPONSE'
    );

  }


  // VALIDATE TASK PERMISSIONS

  if (!result.tasks.every(function(task) {

    return myTaskCanReadTask_(user, task);

  })) {

    throw new Error(
      'DASHBOARD_TASK_PERMISSION_MISMATCH'
    );

  }


  // VALIDATE PROJECT PERMISSIONS

  if (!result.projects.every(function(project) {

    return myTaskCanReadProject_(user, project);

  })) {

    throw new Error(
      'DASHBOARD_PROJECT_PERMISSION_MISMATCH'
    );

  }


  return result;

}


// ==========================================
// 08. BUILD OPTIMIZED DASHBOARD
// ==========================================

function myTaskBuildOptimizedDashboard_(user) {

  const today = myTaskDashboardToday_();

  const snapshot = myTaskDashboardSnapshot_(user);

  const tasks = snapshot.tasks;

  const projects = snapshot.projects;


  // MY TASKS

  const myTasks = tasks.filter(function(task) {

    return myTaskMatchesPerson_(
      task.Person_In_Charge,
      user
    );

  });


  // RELATED TASKS

  const relatedTasks = tasks.filter(function(task) {

    return myTaskMatchesPerson_(
      task.Related_Person_In_Charge,
      user
    );

  });


  // BUILD DUE LISTS

  const dueLists = myTaskDashboardDueLists_(
    myTasks,
    today
  );


  // RETURN EXISTING FRONTEND RESPONSE FORMAT

  return {

    success: true,

    today: today,

    generatedAt: new Date().toISOString(),

    role: user.role,

    myTasks: myTaskDashboardSummary_(
      myTasks,
      today
    ),

    relatedTasks: myTaskDashboardSummary_(
      relatedTasks,
      today
    ),

    accessibleTasks: myTaskDashboardSummary_(
      tasks,
      today
    ),

    projects: myTaskDashboardSummary_(
      projects,
      today
    ),

    overdueTasks: dueLists.overdueTasks,

    dueTodayTasks: dueLists.dueTodayTasks,

    upcomingTasks: dueLists.upcomingTasks

  };

}


// ==========================================
// 09. PRODUCTION DASHBOARD API
// VERSION 2.0.0
// ==========================================

function getMyTaskDashboard() {

  const user = requireMyTaskUser_();

  return myTaskBuildOptimizedDashboard_(user);

}


// ==========================================
// 10. SUMMARY VALIDATION HELPERS
// ==========================================

function myTaskDashboardStatusValid_(summary) {

  return summary.total === (

    summary.notStart +
    summary.ongoing +
    summary.waiting +
    summary.pending +
    summary.completed +
    summary.cancelled +
    summary.unknownStatus

  );

}


function myTaskDashboardDueValid_(summary) {

  const openStatusTotal =

    summary.notStart +
    summary.ongoing +
    summary.waiting +
    summary.pending;


  const dueDateTotal =

    summary.overdue +
    summary.dueToday +
    summary.upcoming +
    summary.noDueDate +
    summary.invalidDueDate;


  return (

    summary.open === openStatusTotal &&

    summary.open === dueDateTotal

  );

}


// ==========================================
// 11. DASHBOARD REGRESSION TEST
// 55 TESTS
// ==========================================

function testMyTaskDashboardService() {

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


  Logger.log('================================');
  Logger.log('MYTASK V2 DASHBOARD TEST');
  Logger.log('VERSION: 2.0.0');
  Logger.log('MODE: READ ONLY');

  const activeBackend =
    getMyTaskDashboard.toString().includes(
      'myTaskBuildOptimizedDashboard_'
    );

  Logger.log(
    'ACTIVE BACKEND: ' +
    (activeBackend ? 'OPTIMIZED RPC' : 'UNKNOWN')
  );

  if (!activeBackend) {

    throw new Error(
      'OPTIMIZED_DASHBOARD_BACKEND_NOT_ACTIVE'
    );

  }

  Logger.log('================================');


  const S = MYTASK_CONFIG.STATUS;

  const today = '2026-12-09';


  // ========================================
  // A. DATE NORMALIZATION TEST
  // ========================================

  assertTest(
    'ISO date normalization',
    myTaskDashboardDate_('2026-12-09')
      === '2026-12-09'
  );

  assertTest(
    'Google Sheets date normalization',
    myTaskDashboardDate_('2026/12/09')
      === '2026-12-09'
  );

  assertTest(
    'Buddhist year normalization',
    myTaskDashboardDate_('09/12/2569')
      === '2026-12-09'
  );

  assertTest(
    'Unambiguous US date normalization',
    myTaskDashboardDate_('12/25/2026')
      === '2026-12-25'
  );

  assertTest(
    'Empty date supported',
    myTaskDashboardDate_('') === null
  );

  assertTest(
    'Invalid date rejected',
    myTaskDashboardDate_('2026-02-30')
      === null
  );

  assertTest(
    'Invalid text date rejected',
    myTaskDashboardDate_('invalid')
      === null
  );


  // ========================================
  // B. OPEN STATUS VALIDATION
  // ========================================

  [

    S.NOT_START,
    S.ONGOING,
    S.WAITING,
    S.PENDING

  ].forEach(function(status) {

    assertTest(

      'Open status accepted: ' + status,

      myTaskDashboardIsOpen_(status)

    );

  });


  [

    S.COMPLETED,
    S.CANCEL,
    'S99',
    ''

  ].forEach(function(status) {

    assertTest(

      'Non-open status excluded: ' +
        (status || 'EMPTY'),

      !myTaskDashboardIsOpen_(status)

    );

  });


  // ========================================
  // C. MOCK TASK DATA
  // ========================================

  const mockTasks = [

    {
      ID_Task: 'T01',
      ID_Status: S.NOT_START,
      Due_Date: '2026-12-08'
    },

    {
      ID_Task: 'T02',
      ID_Status: S.ONGOING,
      Due_Date: '2026-12-09'
    },

    {
      ID_Task: 'T03',
      ID_Status: S.WAITING,
      Due_Date: '2026-12-07',
      Waiting_Reason: 'Waiting for approval'
    },

    {
      ID_Task: 'T04',
      ID_Status: S.PENDING,
      Due_Date: '2026-12-10'
    },

    {
      ID_Task: 'T05',
      ID_Status: S.COMPLETED,
      Due_Date: '2026-12-01'
    },

    {
      ID_Task: 'T06',
      ID_Status: S.CANCEL,
      Due_Date: '2026-12-01'
    },

    {
      ID_Task: 'T07',
      ID_Status: S.NOT_START,
      Due_Date: ''
    },

    {
      ID_Task: 'T08',
      ID_Status: S.PENDING,
      Due_Date: 'invalid'
    },

    {
      ID_Task: 'T09',
      ID_Status: '',
      Due_Date: '2026-12-01'
    },

    {
      ID_Task: 'T10',
      ID_Status: 'S99',
      Due_Date: '2026-12-01'
    }

  ];


  const mock = myTaskDashboardSummary_(
    mockTasks,
    today
  );


  assertTest(
    'Total tasks correct',
    mock.total === 10
  );

  assertTest(
    'NotStart count correct',
    mock.notStart === 2
  );

  assertTest(
    'Ongoing count correct',
    mock.ongoing === 1
  );

  assertTest(
    'Waiting count correct',
    mock.waiting === 1
  );

  assertTest(
    'Pending count correct',
    mock.pending === 2
  );

  assertTest(
    'Completed count correct',
    mock.completed === 1
  );

  assertTest(
    'Cancel count correct',
    mock.cancelled === 1
  );

  assertTest(
    'Unknown status count correct',
    mock.unknownStatus === 2
  );

  assertTest(
    'Open task count correct',
    mock.open === 6
  );

  assertTest(
    'Overdue includes Waiting',
    mock.overdue === 2
  );

  assertTest(
    'Due today count correct',
    mock.dueToday === 1
  );

  assertTest(
    'Upcoming count correct',
    mock.upcoming === 1
  );

  assertTest(
    'Missing due date count correct',
    mock.noDueDate === 1
  );

  assertTest(
    'Invalid due date count correct',
    mock.invalidDueDate === 1
  );

  assertTest(
    'Completion rate correct',
    mock.completionRate === 10
  );

  assertTest(
    'Status summary consistency',
    myTaskDashboardStatusValid_(mock)
  );

  assertTest(
    'Due date summary consistency',
    myTaskDashboardDueValid_(mock)
  );


  const closed = myTaskDashboardSummary_(

    mockTasks.filter(function(row) {

      return [

        S.COMPLETED,
        S.CANCEL

      ].includes(row.ID_Status);

    }),

    today

  );


  assertTest(

    'Completed and Cancel excluded from overdue',

    closed.open === 0 &&
    closed.overdue === 0

  );


  const empty = myTaskDashboardSummary_(
    [],
    today
  );


  assertTest(

    'Empty summary supported',

    empty.total === 0 &&
    empty.open === 0 &&
    empty.completionRate === 0 &&
    myTaskDashboardStatusValid_(empty) &&
    myTaskDashboardDueValid_(empty)

  );


  // ========================================
  // D. DUE TASK LIST TEST
  // ========================================

  const lists = myTaskDashboardDueLists_(
    mockTasks,
    today
  );


  assertTest(

    'Overdue list correct',

    lists.overdueTasks.length === 2

  );


  assertTest(

    'Waiting task included in overdue list',

    lists.overdueTasks.some(function(row) {

      return row.ID_Task === 'T03';

    })

  );


  assertTest(

    'Waiting reason preserved in due list',

    lists.overdueTasks.some(function(row) {

      return row.ID_Task === 'T03' &&

        row.Waiting_Reason ===
          'Waiting for approval';

    })

  );


  assertTest(

    'Overdue list sorted by due date',

    lists.overdueTasks[0].ID_Task === 'T03' &&

    lists.overdueTasks[1].ID_Task === 'T01'

  );


  assertTest(

    'Due today list correct',

    lists.dueTodayTasks.length === 1 &&

    lists.dueTodayTasks[0].ID_Task === 'T02'

  );


  assertTest(

    'Upcoming list correct',

    lists.upcomingTasks.length === 1 &&

    lists.upcomingTasks[0].ID_Task === 'T04'

  );


  const allDisplayed = [

    ...lists.overdueTasks,

    ...lists.dueTodayTasks,

    ...lists.upcomingTasks

  ];


  assertTest(

    'Closed and unknown statuses excluded',

    allDisplayed.every(function(row) {

      return myTaskDashboardIsOpen_(
        row.ID_Status
      );

    })

  );


  const manyTasks = Array.from(

    { length: 15 },

    function(_, index) {

      return {

        ID_Task: 'LIMIT-' +
          String(index).padStart(2, '0'),

        ID_Status: S.WAITING,

        Due_Date: '2026-12-01'

      };

    }

  );


  assertTest(

    'Due list maximum 10 records',

    myTaskDashboardDueLists_(
      manyTasks,
      today
    ).overdueTasks.length === 10

  );


  // ========================================
  // E. REAL DASHBOARD API TEST
  // ========================================

  const user = requireMyTaskUser_();

  Logger.log('CURRENT ROLE: ' + user.role);


  const apiStart = Date.now();

  const dashboard = getMyTaskDashboard();

  const apiTime = Date.now() - apiStart;


  assertTest(

    'Dashboard API success',

    dashboard.success === true

  );


  assertTest(

    'Dashboard role correct',

    dashboard.role === user.role

  );


  assertTest(

    'My tasks within accessible tasks',

    dashboard.myTasks.total <=
      dashboard.accessibleTasks.total

  );


  assertTest(

    'Related tasks within accessible tasks',

    dashboard.relatedTasks.total <=
      dashboard.accessibleTasks.total

  );


  const summaries = [

    dashboard.myTasks,

    dashboard.relatedTasks,

    dashboard.accessibleTasks,

    dashboard.projects

  ];


  assertTest(

    'All real status summaries consistent',

    summaries.every(function(summary) {

      return myTaskDashboardStatusValid_(
        summary
      );

    })

  );


  assertTest(

    'All real due date summaries consistent',

    summaries.every(function(summary) {

      return myTaskDashboardDueValid_(
        summary
      );

    })

  );


  assertTest(

    'All summaries include six statuses',

    summaries.every(function(summary) {

      return [

        'notStart',
        'ongoing',
        'waiting',
        'pending',
        'completed',
        'cancelled'

      ].every(function(key) {

        return Number.isInteger(summary[key]) &&

          summary[key] >= 0;

      });

    })

  );


  assertTest(

    'Completion rates within valid range',

    summaries.every(function(summary) {

      return summary.completionRate >= 0 &&

        summary.completionRate <= 100;

    })

  );


  const displayed = [

    ...dashboard.overdueTasks,

    ...dashboard.dueTodayTasks,

    ...dashboard.upcomingTasks

  ];


  assertTest(

    'Dashboard task lists respect permissions',

    displayed.every(function(task) {

      return myTaskCanReadTask_(user, task) &&

        myTaskMatchesPerson_(
          task.Person_In_Charge,
          user
        );

    })

  );


  assertTest(

    'Real due lists contain open tasks only',

    displayed.every(function(task) {

      return myTaskDashboardIsOpen_(
        task.ID_Status
      );

    })

  );


  assertTest(

    'Real overdue list consistent',

    dashboard.overdueTasks.length ===

      Math.min(10, dashboard.myTasks.overdue) &&

    dashboard.overdueTasks.every(function(task) {

      return task.normalizedDueDate <
        dashboard.today;

    })

  );


  assertTest(

    'Real due today list consistent',

    dashboard.dueTodayTasks.length ===

      Math.min(10, dashboard.myTasks.dueToday) &&

    dashboard.dueTodayTasks.every(function(task) {

      return task.normalizedDueDate ===
        dashboard.today;

    })

  );


  assertTest(

    'Real upcoming list consistent',

    dashboard.upcomingTasks.length ===

      Math.min(10, dashboard.myTasks.upcoming) &&

    dashboard.upcomingTasks.every(function(task) {

      return task.normalizedDueDate >
        dashboard.today;

    })

  );


  // ========================================
  // F. PRINT REAL SUMMARY
  // ========================================

  function printSummary(label, summary) {

    Logger.log('--- ' + label + ' ---');

    Object.keys(summary).forEach(function(key) {

      Logger.log(

        key.toUpperCase() + ': ' +
        summary[key]

      );

    });

  }


  printSummary(
    'MY TASKS',
    dashboard.myTasks
  );

  printSummary(
    'RELATED TASKS',
    dashboard.relatedTasks
  );

  printSummary(
    'ACCESSIBLE TASKS',
    dashboard.accessibleTasks
  );

  printSummary(
    'PROJECTS',
    dashboard.projects
  );


  // ========================================
  // G. FINAL TEST SUMMARY
  // ========================================

  Logger.log('================================');

  Logger.log(
    'DASHBOARD SERVICE TEST COMPLETED'
  );

  Logger.log('PASSED: ' + passed);

  Logger.log('FAILED: ' + failed);

  Logger.log(
    'API TIME: ' + apiTime + ' ms'
  );

  Logger.log(

    'EXECUTION TIME: ' +

    ((Date.now() - started) / 1000)
      .toFixed(2) +

    ' seconds'

  );

  Logger.log('================================');


  if (failed > 0) {

    throw new Error(
      'DASHBOARD SERVICE TEST FAILED'
    );

  }


  Logger.log(
    'ALL DASHBOARD SERVICE TESTS PASSED'
  );

  Logger.log('================================');

}
