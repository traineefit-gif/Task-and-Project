// ==========================================
// MYTASK V2 · ASSIGNEE AND WATCHERS OF A TASK
// Needs SQL 005 (mytask_set_task_people_v1).
//
//   updateMyTaskPeople(taskId, {
//     assignee: 'somchai@fitthai.net',            // one person
//     watchers: ['nok@fitthai.net', 'ST003']       // the whole list
//   })
//
// Allowed: Owner / Admin, or the task's assignee (same as editing).
// Staff who give their task to someone else stay on it as a watcher.
// The database checks the people (MD_Staff, Available) and writes the log.
// ==========================================


// ==========================================
// 1. CHECK THE INPUT
// ==========================================

function myTaskPeoplePatch_(input) {

  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  ) {
    throw new Error('INVALID_PATCH');
  }

  const keys = Object.keys(input);

  if (
    !keys.length ||
    keys.some(function(key) {
      return key !== 'assignee' && key !== 'watchers';
    })
  ) {
    throw new Error('INVALID_PATCH');
  }

  const patch = {};

  if (keys.includes('assignee')) {

    const assignee = String(input.assignee == null ? '' : input.assignee).trim();

    if (
      typeof input.assignee !== 'string' ||
      !assignee ||
      assignee.length > 200
    ) {
      throw new Error('INVALID_ASSIGNEE');
    }

    patch.assignee = assignee;

  }

  if (keys.includes('watchers')) {

    if (
      !Array.isArray(input.watchers) ||
      input.watchers.length > 20 ||
      input.watchers.some(function(item) {
        return typeof item !== 'string' || !item.trim() || item.length > 200;
      })
    ) {
      throw new Error('INVALID_WATCHERS');
    }

    patch.watchers = input.watchers.map(function(item) {
      return item.trim();
    });

  }

  return patch;

}


// ==========================================
// 2. SAVE
// ==========================================

function myTaskExecutePeople_(
  taskId,
  patch,
  user,
  dryRun
) {

  taskId = String(taskId || '').trim();

  if (!taskId || taskId.length > 200) {
    throw new Error('INVALID_TASK_ID');
  }

  const logId = Utilities.getUuid();

  const result = myTaskSupabaseRpc_(
    'mytask_set_task_people_v1',
    {
      p_task_id: taskId,
      p_patch: myTaskPeoplePatch_(patch),
      p_actor: {
        staffId: user.staffId,
        email: user.email,
        role: user.role
      },
      p_log_id: logId,
      p_dry_run: dryRun === true
    }
  );

  if (
    !result ||
    result.success !== true ||
    result.taskId !== taskId ||
    result.dryRun !== (dryRun === true)
  ) {
    throw new Error('TASK_PEOPLE_UPDATE_FAILED');
  }

  if (
    result.changed === true &&
    result.logId !== logId
  ) {
    throw new Error('TASK_LOG_ID_MISMATCH');
  }

  return result;

}


// ==========================================
// 3. API (called by the page)
// ==========================================

function updateMyTaskPeople(taskId, input) {

  const user = requireMyTaskUser_();

  const patch = myTaskPeoplePatch_(input);

  // The RPC checks permission again inside the transaction.
  const task = myTaskFindRecord_(
    String(taskId || '').trim(),
    'ID_Task,Person_In_Charge,Related_Person_In_Charge'
  );

  if (!task || !myTaskCanReadTask_(user, task)) {
    throw new Error('ACCESS_DENIED_OR_TASK_NOT_FOUND');
  }

  if (!myTaskDetailCanEdit_(user, task)) {
    throw new Error('ACCESS_DENIED');
  }

  // Staff: the people of a Done task stay as they are
  const locked = myTaskDoneLockCheck_(task.ID_Task, user, { people: true }, null);
  if (locked) return locked;

  return myTaskExecutePeople_(
    task.ID_Task,
    patch,
    user,
    false
  );

}


// ==========================================
// 4. TEST (no data is changed: dry run)
// ==========================================

function testMyTaskPeopleUpdate() {

  const results = [];

  function assertTest(label, condition) {
    results.push((condition ? 'PASS ' : 'FAIL ') + label);
  }

  function rejected(callback, code) {
    try {
      callback();
      return false;
    } catch (error) {
      return !code || String(error.message).indexOf(code) === 0;
    }
  }

  assertTest('assignee only', JSON.stringify(myTaskPeoplePatch_({ assignee: ' a@b.c ' })) === '{"assignee":"a@b.c"}');
  assertTest('watchers only', JSON.stringify(myTaskPeoplePatch_({ watchers: [' x@y.z ', 'ST001'] })) === '{"watchers":["x@y.z","ST001"]}');
  assertTest('empty watchers allowed', JSON.stringify(myTaskPeoplePatch_({ watchers: [] })) === '{"watchers":[]}');
  assertTest('other key refused', rejected(function() { myTaskPeoplePatch_({ statusId: 'S03' }); }, 'INVALID_PATCH'));
  assertTest('empty patch refused', rejected(function() { myTaskPeoplePatch_({}); }, 'INVALID_PATCH'));
  assertTest('blank assignee refused', rejected(function() { myTaskPeoplePatch_({ assignee: ' ' }); }, 'INVALID_ASSIGNEE'));
  assertTest('assignee must be text', rejected(function() { myTaskPeoplePatch_({ assignee: 5 }); }, 'INVALID_ASSIGNEE'));
  assertTest('watchers must be a list', rejected(function() { myTaskPeoplePatch_({ watchers: 'a@b.c' }); }, 'INVALID_WATCHERS'));
  assertTest('at most 20 watchers', rejected(function() {
    myTaskPeoplePatch_({ watchers: new Array(21).fill('a@b.c') });
  }, 'INVALID_WATCHERS'));

  // Database check with a dry run on one of my tasks (nothing is saved)
  const user = requireMyTaskUser_();
  const mine = myTaskSupabaseGet_('TD_Task', {
    select: 'ID_Task,Person_In_Charge',
    Person_In_Charge: 'ilike.*' + user.email + '*',
    limit: 1
  }, true);

  if (mine && mine.length) {
    const dry = myTaskExecutePeople_(mine[0].ID_Task, { assignee: user.email }, user, true);
    assertTest('database answers (dry run, SQL 005 is installed)', dry.success === true && dry.dryRun === true);
    assertTest('same assignee = no change', dry.changed === false);
  } else {
    results.push('SKIP database check: no task of yours found');
  }

  const failed = results.filter(function(line) { return line.indexOf('FAIL') === 0; }).length;
  console.log(results.join('\n'));
  console.log(failed ? failed + ' FAILED' : 'ALL ' + results.length + ' PASSED');
  return { failed: failed, results: results };

}
