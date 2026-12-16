
/**
 * MyTask V2
 * Project Update Service
 * Version: 1.1.0
 * Database: Supabase
 *
 * Status Mapping V2:
 * S01 = NotStart
 * S02 = Ongoing
 * S05 = Waiting
 * S03 = Pending
 * S04 = Completed
 * S06 = Cancel
 */


// ==========================================
// 1. VALIDATE PROJECT UPDATE
// ==========================================

function myTaskProjectUpdatePatch_(input, user) {

  if (!myTaskCanManageProject_(user)) {

    throw new Error(
      'ACCESS_DENIED: PROJECT_UPDATE'
    );

  }

  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  ) {

    throw new Error('INVALID_PATCH');

  }

  const allowed = [

    'projectName',
    'details',
    'projectTypeId',
    'projectClassId',
    'priorityId',
    'statusId',
    'assigneeStaffId',
    'startDate',
    'dueDate'

  ];

  const allowedStatuses =
    Object.values(MYTASK_CONFIG.STATUS);

  const patch = {};

  Object.keys(input).forEach(function(key) {

    if (!allowed.includes(key)) {

      throw new Error(
        'PROTECTED_FIELD: ' + key
      );

    }

    const value = String(

      input[key] == null
        ? ''
        : input[key]

    ).trim();


    // PROJECT NAME

    if (

      key === 'projectName' &&

      (!value || value.length > 300)

    ) {

      throw new Error(
        'INVALID_PROJECT_NAME'
      );

    }


    // PROJECT DETAILS

    if (
      key === 'details' &&
      value.length > 10000
    ) {

      throw new Error(
        'INVALID_PROJECT_DETAILS'
      );

    }


    // CLASSIFICATION

    if (

      ['projectTypeId', 'projectClassId']
        .includes(key) &&

      !/^[A-Za-z0-9_-]{1,100}$/.test(value)

    ) {

      throw new Error(
        'INVALID_PROJECT_CLASSIFICATION'
      );

    }


    // PRIORITY

    if (

      key === 'priorityId' &&

      !['P01', 'P02', 'P03']
        .includes(value)

    ) {

      throw new Error('INVALID_PRIORITY');

    }


    // STATUS V2

    if (

      key === 'statusId' &&

      !allowedStatuses.includes(value)

    ) {

      throw new Error('INVALID_STATUS');

    }


    // ASSIGNEE

    if (

      key === 'assigneeStaffId' &&

      (!value || value.length > 200)

    ) {

      throw new Error('INVALID_ASSIGNEE');

    }


    // DATE

    if (
      ['startDate', 'dueDate'].includes(key)
    ) {

      patch[key] =
        myTaskProjectDate_(value);

    } else {

      patch[key] = value;

    }

  });


  // EMPTY PATCH

  if (!Object.keys(patch).length) {

    throw new Error('EMPTY_PATCH');

  }


  // DATE RANGE

  if (

    patch.startDate &&

    patch.dueDate &&

    patch.startDate > patch.dueDate

  ) {

    throw new Error(
      'INVALID_DATE_RANGE'
    );

  }

  return patch;

}


// ==========================================
// 2. EXECUTE PROJECT UPDATE
// ==========================================

function myTaskExecuteProjectUpdate_(
  projectId,
  input,
  user,
  dryRun
) {

  const patch = myTaskProjectUpdatePatch_(
    input,
    user
  );

  projectId = String(
    projectId || ''
  ).trim();

  if (

    !projectId ||

    projectId.length > 200

  ) {

    throw new Error(
      'INVALID_PROJECT_ID'
    );

  }

  const logId = Utilities.getUuid();

  const result = myTaskSupabaseRpc_(

    'mytask_update_project_v2',

    {

      p_project_id: projectId,

      p_patch: patch,

      p_actor: {

        staffId: user.staffId,

        email: user.email,

        role: user.role

      },

      p_log_id: logId,

      p_dry_run: dryRun === true

    }

  );


  // VALIDATE RPC RESPONSE

  if (

    !result ||

    result.success !== true ||

    result.projectId !== projectId ||

    result.dryRun !== (dryRun === true) ||

    typeof result.changed !== 'boolean' ||

    (
      result.changed === true &&
      result.logId !== logId
    )

  ) {

    throw new Error(
      'PROJECT_UPDATE_FAILED'
    );

  }


  // VALIDATE STATUS RESPONSE

  if (result.changed === true) {

    if (

      patch.statusId &&

      result.statusId !== patch.statusId

    ) {

      throw new Error(
        'PROJECT_STATUS_UPDATE_MISMATCH'
      );

    }

  }

  return result;

}


// ==========================================
// 3. UPDATE PROJECT API
// ==========================================

function updateMyTaskProject(
  projectId,
  input
) {

  const user = requireMyTaskUser_();

  return myTaskExecuteProjectUpdate_(

    projectId,

    input,

    user,

    false

  );

}


// ==========================================
// 4. UPDATE PROJECT STATUS API
// ==========================================

function updateMyTaskProjectStatus(
  projectId,
  statusId
) {

  return updateMyTaskProject(

    projectId,

    {

      statusId: statusId

    }

  );

}


// ==========================================
// 5. TEST PROJECT UPDATE SERVICE
// ==========================================

function testMyTaskProjectUpdateService() {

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
  Logger.log('MYTASK V2 PROJECT UPDATE TEST');
  Logger.log('VERSION: 1.1.0');
  Logger.log('MODE: VALIDATION / PERMISSION');
  Logger.log('================================');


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

  const owner = {

    staffId: 'TEST03',

    email: 'owner@example.com',

    role: 'Owner'

  };


  // ========================================
  // A. PERMISSION TESTS
  // ========================================

  assertTest(

    'Staff cannot update project',

    isRejected(function() {

      myTaskProjectUpdatePatch_(
        { statusId: 'S02' },
        staff
      );

    }, 'ACCESS_DENIED')

  );


  assertTest(

    'Admin can validate project update',

    myTaskProjectUpdatePatch_(
      { statusId: 'S02' },
      admin
    ).statusId === 'S02'

  );


  assertTest(

    'Owner can validate project update',

    myTaskProjectUpdatePatch_(
      { statusId: 'S02' },
      owner
    ).statusId === 'S02'

  );


  // ========================================
  // B. STATUS V2 TESTS
  // ========================================

  const expectedStatuses = [

    { id: 'S01', name: 'NotStart' },

    { id: 'S02', name: 'Ongoing' },

    { id: 'S05', name: 'Waiting' },

    { id: 'S03', name: 'Pending' },

    { id: 'S04', name: 'Completed' },

    { id: 'S06', name: 'Cancel' }

  ];

  expectedStatuses.forEach(function(status) {

    let accepted = false;

    try {

      const patch =
        myTaskProjectUpdatePatch_(

          { statusId: status.id },

          admin

        );

      accepted =
        patch.statusId === status.id;

    } catch (error) {

      Logger.log(error.message);

    }

    assertTest(

      'Status accepted: ' +
      status.id + ' ' + status.name,

      accepted

    );

  });


  assertTest(

    'Invalid status rejected',

    isRejected(function() {

      myTaskProjectUpdatePatch_(
        { statusId: 'S99' },
        admin
      );

    }, 'INVALID_STATUS')

  );


  assertTest(

    'Empty status rejected',

    isRejected(function() {

      myTaskProjectUpdatePatch_(
        { statusId: '' },
        admin
      );

    }, 'INVALID_STATUS')

  );


  // ========================================
  // C. INPUT VALIDATION
  // ========================================

  assertTest(

    'Protected fields blocked',

    isRejected(function() {

      myTaskProjectUpdatePatch_(
        { ID_Project: 'CHANGED-ID' },
        admin
      );

    }, 'PROTECTED_FIELD')

  );


  assertTest(

    'Empty patch rejected',

    isRejected(function() {

      myTaskProjectUpdatePatch_(
        {},
        admin
      );

    }, 'EMPTY_PATCH')

  );


  assertTest(

    'Invalid patch rejected',

    isRejected(function() {

      myTaskProjectUpdatePatch_(
        [],
        admin
      );

    }, 'INVALID_PATCH')

  );


  assertTest(

    'Empty project name rejected',

    isRejected(function() {

      myTaskProjectUpdatePatch_(
        { projectName: '' },
        admin
      );

    }, 'INVALID_PROJECT_NAME')

  );


  assertTest(

    'Invalid project classification rejected',

    isRejected(function() {

      myTaskProjectUpdatePatch_(
        { projectTypeId: 'INVALID TYPE!' },
        admin
      );

    }, 'INVALID_PROJECT_CLASSIFICATION')

  );


  assertTest(

    'Invalid priority rejected',

    isRejected(function() {

      myTaskProjectUpdatePatch_(
        { priorityId: 'P99' },
        admin
      );

    }, 'INVALID_PRIORITY')

  );


  assertTest(

    'Empty assignee rejected',

    isRejected(function() {

      myTaskProjectUpdatePatch_(
        { assigneeStaffId: '' },
        admin
      );

    }, 'INVALID_ASSIGNEE')

  );


  // ========================================
  // D. DATE VALIDATION
  // ========================================

  assertTest(

    'Invalid date rejected',

    isRejected(function() {

      myTaskProjectUpdatePatch_(
        { startDate: '2026-02-30' },
        admin
      );

    }, 'INVALID_DATE')

  );


  assertTest(

    'Invalid date range rejected',

    isRejected(function() {

      myTaskProjectUpdatePatch_(

        {

          startDate: '2026-12-20',

          dueDate: '2026-12-10'

        },

        admin

      );

    }, 'INVALID_DATE_RANGE')

  );


  const datePatch =
    myTaskProjectUpdatePatch_(

      {

        startDate: '2026-12-10',

        dueDate: '2026-12-20'

      },

      admin

    );

  assertTest(

    'Valid date range accepted',

    datePatch.startDate === '2026-12-10' &&

    datePatch.dueDate === '2026-12-20'

  );


  const clearDatePatch =
    myTaskProjectUpdatePatch_(

      { dueDate: '' },

      admin

    );

  assertTest(

    'Clear date accepted',

    clearDatePatch.dueDate === null

  );


  // ========================================
  // E. VALID PATCH
  // ========================================

  const patch = myTaskProjectUpdatePatch_(

    {

      projectName: 'MyTask V2',

      statusId: MYTASK_CONFIG.STATUS.CANCEL,

      priorityId: 'P01'

    },

    admin

  );

  assertTest(

    'Valid project update accepted',

    patch.projectName === 'MyTask V2' &&

    patch.statusId === 'S06' &&

    patch.priorityId === 'P01'

  );


  // ========================================
  // F. INVALID PROJECT ID
  // ========================================

  assertTest(

    'Invalid project ID rejected',

    isRejected(function() {

      myTaskExecuteProjectUpdate_(

        '',

        { statusId: 'S02' },

        admin,

        true

      );

    }, 'INVALID_PROJECT_ID')

  );


  // ========================================
  // G. REAL USER PERMISSION
  // ========================================

  const user = requireMyTaskUser_();

  Logger.log(

    'CURRENT ROLE: ' + user.role

  );

  if (user.role === 'Staff') {

    assertTest(

      'Real Staff account cannot update project',

      isRejected(function() {

        updateMyTaskProject(

          'TEST-PROJECT',

          { statusId: 'S02' }

        );

      }, 'ACCESS_DENIED')

    );

  } else {

    assertTest(

      'Admin or Owner has update permission',

      myTaskCanManageProject_(user)

    );

  }


  // ========================================
  // H. SUMMARY
  // ========================================

  Logger.log('================================');
  Logger.log('PROJECT UPDATE TEST COMPLETED');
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
      'PROJECT UPDATE TEST FAILED'
    );

  }

  Logger.log(

    'ALL PROJECT UPDATE VALIDATION TESTS PASSED'

  );

  Logger.log('================================');

}
