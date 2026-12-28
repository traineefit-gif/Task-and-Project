/**
 * MyTask V2
 * Comment Write Service
 * Version: 1.0.0
 * Database: Supabase
 */


// ==========================================
// 1. VALIDATE COMMENT REQUEST
// ==========================================

function myTaskCommentRequest_(
  type,
  id,
  comment,
  user,
  dryRun
) {

  type = String(type || '')
    .trim()
    .toLowerCase();

  id = String(id || '').trim();


  // VALIDATE ENTITY TYPE

  if (!['task', 'project'].includes(type)) {

    throw new Error(
      'INVALID_ENTITY_TYPE'
    );

  }


  // VALIDATE ENTITY ID

  if (!id || id.length > 200) {

    throw new Error(
      'INVALID_ENTITY_ID'
    );

  }


  // VALIDATE COMMENT

  if (typeof comment !== 'string') {

    throw new Error('INVALID_COMMENT');

  }

  const message = comment.trim();

  if (!message) {

    throw new Error('EMPTY_COMMENT');

  }

  if (message.length > 5000) {

    throw new Error(
      'COMMENT_TOO_LONG'
    );

  }


  // BUILD REQUEST

  return {

    p_entity_type: type,

    p_entity_id: id,

    p_comment: message,

    p_comment_id: Utilities.getUuid(),

    p_log_id: Utilities.getUuid(),

    p_actor: {

      staffId: user.staffId,

      email: user.email,

      role: user.role

    },

    p_dry_run: dryRun === true

  };

}


// ==========================================
// 2. EXECUTE COMMENT CREATE
// ==========================================

function myTaskExecuteCommentCreate_(
  request
) {

  const result = myTaskSupabaseRpc_(

    'mytask_create_comment_v2',

    request

  );

  if (

    !result ||

    result.success !== true ||

    result.commentId !==
      request.p_comment_id ||

    result.logId !==
      request.p_log_id ||

    result.entityType !==
      request.p_entity_type ||

    result.entityId !==
      request.p_entity_id ||

    result.comment !==
      request.p_comment ||

    result.authorEmail !==
      request.p_actor.email.toLowerCase() ||

    result.dryRun !==
      request.p_dry_run

  ) {

    throw new Error(
      'COMMENT_CREATE_FAILED'
    );

  }

  return result;

}


// ==========================================
// 3. CREATE COMMENT API
// ==========================================

function createMyTaskComment(
  entityType,
  entityId,
  commentText
) {

  const user = requireMyTaskUser_();

  const request = myTaskCommentRequest_(

    entityType,

    entityId,

    commentText,

    user,

    false

  );

  // Everyone may comment on every project (SQL 031). Without it: the older function,
  // which lets only the project's people, Admin and Owner write.
  if (request.p_entity_type === 'project') {

    const added = myTaskCommentRpc_('mytask_add_project_comment_v1', {
      p_change: {
        id: request.p_comment_id,
        logId: request.p_log_id,
        projectId: request.p_entity_id,
        text: request.p_comment
      },
      p_actor: request.p_actor,
      p_dry_run: false
    });

    if (!added || added.error !== 'COMMENTS_NOT_INSTALLED') return added;

  }

  return myTaskExecuteCommentCreate_(request);

}


// ==========================================
// 4. TEST COMMENT WRITE SERVICE
// ==========================================

function testMyTaskCommentWriteService() {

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
  Logger.log('MYTASK V2 COMMENT WRITE TEST');
  Logger.log('MODE: DRY RUN / ROLLBACK');
  Logger.log('================================');


  const user = requireMyTaskUser_();

  Logger.log(
    'CURRENT ROLE: ' + user.role
  );


  // ======================================
  // VALIDATION TEST
  // ======================================

  assertTest(

    'Invalid entity type rejected',

    isRejected(function() {

      myTaskCommentRequest_(

        'unknown',
        'TEST-ID',
        'Test',

        user,
        true

      );

    }, 'INVALID_ENTITY_TYPE')

  );


  assertTest(

    'Empty entity ID rejected',

    isRejected(function() {

      myTaskCommentRequest_(

        'task',
        '',
        'Test',

        user,
        true

      );

    }, 'INVALID_ENTITY_ID')

  );


  assertTest(

    'Empty comment rejected',

    isRejected(function() {

      myTaskCommentRequest_(

        'task',
        'TEST-ID',
        '   ',

        user,
        true

      );

    }, 'EMPTY_COMMENT')

  );


  assertTest(

    'Comment length protection',

    isRejected(function() {

      myTaskCommentRequest_(

        'task',
        'TEST-ID',

        'X'.repeat(5001),

        user,
        true

      );

    }, 'COMMENT_TOO_LONG')

  );


  const testMessage =

    '[DRY RUN] ทดสอบ Comment 日本語 English';


  const sample = myTaskCommentRequest_(

    'task',

    'TEST-ID',

    testMessage,

    user,

    true

  );

  assertTest(

    'Multilingual comment preserved',

    sample.p_comment === testMessage

  );


  // ======================================
  // FIND ACCESSIBLE TASK
  // ======================================

  const taskList = getMyTaskList({

    scope: 'accessible',

    page: 1,

    pageSize: 1

  });

  if (!taskList.tasks.length) {

    throw new Error(
      'NO_ACCESSIBLE_TASK_FOR_TEST'
    );

  }


  // ======================================
  // FIND ACCESSIBLE PROJECT
  // ======================================

  const projectList = getMyTaskProjectList({

    scope: 'accessible',

    page: 1,

    pageSize: 1

  });

  if (!projectList.projects.length) {

    throw new Error(
      'NO_ACCESSIBLE_PROJECT_FOR_TEST'
    );

  }


  // ======================================
  // TEST BOTH ENTITY TYPES
  // ======================================

  const entities = [

    {

      type: 'task',

      id: taskList.tasks[0].ID_Task,

      logTable: 'TD_TaskLog'

    },

    {

      type: 'project',

      id: projectList.projects[0].ID_Project,

      logTable: 'TD_ProjectLog'

    }

  ];


  entities.forEach(function(entity) {

    Logger.log(

      '--- CREATE ' +

      entity.type.toUpperCase() +

      ' COMMENT ---'

    );


    // BUILD TEST REQUEST

    const request = myTaskCommentRequest_(

      entity.type,

      entity.id,

      testMessage,

      user,

      true

    );


    // EXECUTE DATABASE TRANSACTION

    const result = myTaskExecuteCommentCreate_(

      request

    );


    const relationshipCorrect =

      entity.type === 'task'

        ? (

            result.taskId === entity.id &&

            result.projectId === null

          )

        : (

            result.projectId === entity.id &&

            result.taskId === null

          );


    assertTest(

      entity.type + ' comment transaction success',

      result.success === true &&

      result.dryRun === true &&

      result.comment === testMessage &&

      relationshipCorrect

    );


    // VERIFY COMMENT ROLLBACK

    const comments = myTaskSupabaseGet_(

      'TD_Comment',

      {

        select: 'ID_Comment',

        ID_Comment:

          'eq.' + result.commentId

      },

      true

    );


    assertTest(

      entity.type + ' comment rolled back',

      comments.length === 0

    );


    // VERIFY ACTIVITY ROLLBACK

    const logs = myTaskSupabaseGet_(

      entity.logTable,

      {

        select: 'ID_Log',

        ID_Log:

          'eq.' + result.logId

      },

      true

    );


    assertTest(

      entity.type + ' activity log rolled back',

      logs.length === 0

    );

  });


  // ======================================
  // TEST SUMMARY
  // ======================================

  Logger.log('================================');
  Logger.log('COMMENT WRITE TEST COMPLETED');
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
      'COMMENT WRITE TEST FAILED'
    );

  }

  Logger.log(
    'ALL COMMENT WRITE TESTS PASSED'
  );

  Logger.log('================================');

}

/**
 * MyTask V2
 * Comment Status Protection Test
 * Version: 1.1.0
 * Mode: DRY RUN / ROLLBACK
 */

function testMyTaskCommentStatusProtection() {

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


  function readEntity(entity) {

    const query = {

      select: entity.columns,

      limit: 2

    };

    query[entity.idField] =
      'eq.' + entity.id;

    const rows = myTaskSupabaseGet_(

      entity.table,

      query,

      true

    );

    if (

      rows.length !== 1 ||

      rows[0][entity.idField] !== entity.id

    ) {

      throw new Error(
        'TEST_ENTITY_NOT_FOUND'
      );

    }

    return rows[0];

  }


  Logger.log('================================');
  Logger.log('MYTASK V2 COMMENT PROTECTION TEST');
  Logger.log('VERSION: 1.1.0');
  Logger.log('MODE: DRY RUN / ROLLBACK');
  Logger.log('================================');


  const user = requireMyTaskUser_();

  Logger.log('CURRENT ROLE: ' + user.role);


  // ======================================
  // 1. FIND ACCESSIBLE ENTITIES
  // ======================================

  const taskList = getMyTaskList({

    scope: 'accessible',

    page: 1,

    pageSize: 100

  });

  const projectList = getMyTaskProjectList({

    scope: 'accessible',

    page: 1,

    pageSize: 100

  });


  if (!taskList.tasks.length) {

    throw new Error(
      'NO_ACCESSIBLE_TASK_FOR_TEST'
    );

  }

  if (!projectList.projects.length) {

    throw new Error(
      'NO_ACCESSIBLE_PROJECT_FOR_TEST'
    );

  }


  // Prefer Waiting, then Completed.

  const task =

    taskList.tasks.find(function(row) {

      return row.ID_Status ===
        MYTASK_CONFIG.STATUS.WAITING;

    }) ||

    taskList.tasks.find(function(row) {

      return row.ID_Status ===
        MYTASK_CONFIG.STATUS.COMPLETED;

    }) ||

    taskList.tasks[0];


  const project =

    projectList.projects.find(function(row) {

      return row.ID_Status ===
        MYTASK_CONFIG.STATUS.COMPLETED;

    }) ||

    projectList.projects[0];


  const entities = [

    {

      type: 'task',

      id: task.ID_Task,

      table: 'TD_Task',

      idField: 'ID_Task',

      logTable: 'TD_TaskLog',

      columns: [

        'ID_Task',

        'ID_Status',

        'Waiting_Reason',

        'Completed_Date',

        'Update_Date',

        'Update_Person'

      ].join(',')

    },

    {

      type: 'project',

      id: project.ID_Project,

      table: 'TD_Project',

      idField: 'ID_Project',

      logTable: 'TD_ProjectLog',

      columns: [

        'ID_Project',

        'ID_Status',

        'Completed_Date'

      ].join(',')

    }

  ];


  // ======================================
  // 2. TEST COMMENT STATUS PROTECTION
  // ======================================

  const testMessage =

    '[DRY RUN] Status Protection ทดสอบ 日本語';


  entities.forEach(function(entity) {

    Logger.log(

      '--- ' +

      entity.type.toUpperCase() +

      ' COMMENT PROTECTION ---'

    );


    const before = readEntity(entity);


    Logger.log(

      'ORIGINAL STATUS: ' +

      before.ID_Status

    );


    const request = myTaskCommentRequest_(

      entity.type,

      entity.id,

      testMessage,

      user,

      true

    );


    const result = myTaskExecuteCommentCreate_(

      request

    );


    assertTest(

      entity.type + ' dry run success',

      result.success === true &&

      result.dryRun === true

    );


    assertTest(

      entity.type + ' comment text preserved',

      result.comment === testMessage

    );


    const after = readEntity(entity);


    assertTest(

      entity.type + ' status unchanged',

      after.ID_Status === before.ID_Status

    );


    assertTest(

      entity.type + ' completed date unchanged',

      after.Completed_Date ===

        before.Completed_Date

    );


    if (entity.type === 'task') {

      assertTest(

        'task waiting reason unchanged',

        after.Waiting_Reason ===

          before.Waiting_Reason

      );

      assertTest(

        'task update date unchanged',

        after.Update_Date ===

          before.Update_Date

      );

      assertTest(

        'task update person unchanged',

        after.Update_Person ===

          before.Update_Person

      );

    }


    // ====================================
    // 3. VERIFY COMMENT ROLLBACK
    // ====================================

    const comments = myTaskSupabaseGet_(

      'TD_Comment',

      {

        select: 'ID_Comment',

        ID_Comment:

          'eq.' + request.p_comment_id

      },

      true

    );


    assertTest(

      entity.type + ' comment rolled back',

      comments.length === 0

    );


    // ====================================
    // 4. VERIFY ACTIVITY LOG ROLLBACK
    // ====================================

    const logs = myTaskSupabaseGet_(

      entity.logTable,

      {

        select: 'ID_Log',

        ID_Log:

          'eq.' + request.p_log_id

      },

      true

    );


    assertTest(

      entity.type + ' activity log rolled back',

      logs.length === 0

    );

  });


  // ======================================
  // 5. TEST SUMMARY
  // ======================================

  Logger.log('================================');
  Logger.log('COMMENT PROTECTION TEST COMPLETED');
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
      'COMMENT PROTECTION TEST FAILED'
    );

  }


  Logger.log(
    'ALL COMMENT PROTECTION TESTS PASSED'
  );

  Logger.log('================================');

}
