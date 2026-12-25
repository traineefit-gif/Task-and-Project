/**
 * MyTask V2
 * Task Template Service
 * Version: 1.4.0
 * Database: Supabase · MD_TaskTemplate + MD_TaskTemplateItem
 *           (sql/001_design_c_std_time_templates.sql, design doc 3-2)
 * Rule: everyone makes templates and creates tasks from them;
 *       a template is changed or hidden by its maker or by Owner / Admin
 *       an old company template (copied from AppSheet, no maker) is changed by
 *       everyone, but hidden only by Owner / Admin
 *       (sql/017_old_templates_everyone.sql checks the same in the database)
 */


// ==========================================
// 1. PERMISSION + VALIDATION
// ==========================================

function myTaskCanManageTemplates_(user) {
  return myTaskCanAccessAll_(user);
}


// Hide: the maker (MD_TaskTemplate.Created_By: staff id, or email) or Owner / Admin
function myTaskTemplateDeletable_(user, createdBy) {
  return myTaskCanManageTemplates_(user) || myTaskMatchesPerson_(createdBy, user);
}


// Change: the same people, and everyone for an old company template
function myTaskTemplateEditable_(user, createdBy) {
  return myTaskTemplateDeletable_(user, createdBy) ||
    /^import:/.test(String(createdBy || '').trim());
}


// Before changing (hide = false) or hiding (hide = true) a template:
// it exists, and this user may do that
function myTaskRequireTemplateEditor_(user, templateId, hide) {

  if (myTaskCanManageTemplates_(user)) {
    return;
  }

  const rows = myTaskSupabaseGet_(
    'MD_TaskTemplate',
    { select: 'ID_Template,Created_By', ID_Template: 'eq.' + templateId, Active: 'eq.true', limit: 1 },
    true
  );

  if (!rows.length) {
    throw new Error('TEMPLATE_NOT_FOUND');
  }

  const allowed = hide
    ? myTaskTemplateDeletable_(user, rows[0].Created_By)
    : myTaskTemplateEditable_(user, rows[0].Created_By);

  if (!allowed) {
    throw new Error('TEMPLATE_PERMISSION_DENIED');
  }

}


function myTaskTemplateCode_(value, allowed) {
  const code = String(value || '').trim();
  return allowed.includes(code) ? code : null;
}


// One task inside a template (main task or subtask).
// Input uses the same names as createMyTask.
function myTaskTemplateItem_(input, itemId, parentItemId, sortOrder) {

  input = input || {};

  const itemName = String(input.taskName || '').trim();
  const itemDetail = String(input.taskDetail || '').trim();

  if (!itemName || itemName.length > 300) {
    throw new Error('INVALID_TASK_NAME');
  }

  if (itemDetail.length > 10000) {
    throw new Error('INVALID_TASK_DETAIL');
  }

  if (input.priorityId && !myTaskTemplateCode_(input.priorityId, ['P01', 'P02', 'P03'])) {
    throw new Error('INVALID_PRIORITY');
  }

  if (input.categoryId && !myTaskTemplateCode_(input.categoryId, ['C01', 'C02', 'C03', 'C04', 'C05'])) {
    throw new Error('INVALID_CATEGORY');
  }

  let dueOffsetDays = null;

  if (
    input.dueInDays !== null &&
    input.dueInDays !== undefined &&
    input.dueInDays !== ''
  ) {
    dueOffsetDays = Number(input.dueInDays);
    if (
      !Number.isInteger(dueOffsetDays) ||
      dueOffsetDays < 0 ||
      dueOffsetDays > 365
    ) {
      throw new Error('INVALID_DUE_IN_DAYS');
    }
  }

  const role = String(input.role || '').trim();

  if (role.length > 100) {
    throw new Error('INVALID_ROLE');
  }

  return {
    itemId: itemId,
    parentItemId: parentItemId,
    itemName: itemName,
    role: role || null,
    itemDetail: itemDetail,
    categoryId: myTaskTemplateCode_(input.categoryId, ['C01', 'C02', 'C03', 'C04', 'C05']),
    priorityId: myTaskTemplateCode_(input.priorityId, ['P01', 'P02', 'P03']),
    sortOrder: sortOrder,
    stdMinutes: myTaskStandardMinutes_(input.standardMinutes),
    dueOffsetDays: dueOffsetDays
  };

}


// input = { templateId?, templateName?, taskName, taskDetail, categoryId,
//           priorityId, standardMinutes, dueInDays, subtasks?: [same fields] }
function myTaskTemplatePayload_(input, user) {

  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  ) {
    throw new Error('INVALID_TEMPLATE');
  }

  const templateId = String(input.templateId || '').trim();

  if (templateId.length > 200) {
    throw new Error('INVALID_TEMPLATE_ID');
  }

  const subtasks = Array.isArray(input.subtasks) ? input.subtasks : [];

  if (subtasks.length > 30) {
    throw new Error('TOO_MANY_TEMPLATE_SUBTASKS');
  }

  const rootId = Utilities.getUuid();

  const items = [myTaskTemplateItem_(input, rootId, null, 0)].concat(
    subtasks.map(function(subtask, index) {
      return myTaskTemplateItem_(subtask, Utilities.getUuid(), rootId, index + 1);
    })
  );

  const templateName = String(
    input.templateName || items[0].itemName
  ).trim().slice(0, 200);

  // Names in other languages (SCR-07); empty = not set
  const names = {};

  ['TH', 'EN', 'JP'].forEach(function(lang) {
    const value = String((input.names && input.names[lang]) || '').trim();
    if (value.length > 200) {
      throw new Error('INVALID_TEMPLATE_NAME');
    }
    names[lang] = value;
  });

  // Whose template it is: chosen by Owner / Admin only (sql/018_template_owner.sql)
  const owner = String(input.owner || '').trim();

  if (owner.length > 200) {
    throw new Error('INVALID_TEMPLATE_OWNER');
  }

  if (owner && !myTaskCanManageTemplates_(user)) {
    throw new Error('TEMPLATE_PERMISSION_DENIED');
  }

  return {
    owner: owner,
    templateId: templateId || Utilities.getUuid(),
    isNew: !templateId,
    templateName: templateName,
    names: names,
    active: input.active !== false,
    items: items
  };

}


function myTaskTemplateActor_(user) {
  return {
    staffId: user.staffId,
    email: user.email,
    role: user.role
  };
}


// ==========================================
// 2. READ HELPERS
// ==========================================

// Supabase returns at most 1,000 rows per request.
// firstPage (optional): page 1, already read together with other requests
function myTaskTemplateRows_(table, query, firstPage) {

  const rows = [];

  for (let offset = 0; offset < 20000; offset += 1000) {

    const page = offset === 0 && Array.isArray(firstPage)
      ? firstPage
      : myTaskSupabaseGet_(
        table,
        Object.assign({}, query, { limit: 1000, offset: offset }),
        true
      );

    rows.push.apply(rows, page);

    if (page.length < 1000) {
      return rows;
    }

  }

  throw new Error('TEMPLATE_SCAN_LIMIT_EXCEEDED');

}


function myTaskTemplateItemView_(row) {
  return {
    taskName: row.Item_Name,
    taskDetail: row.Item_Detail || '',
    categoryId: row.Type_Task_Category || null,
    priorityId: row.ID_Priority || null,
    standardMinutes: row.Std_Minutes == null ? null : Number(row.Std_Minutes),
    dueInDays: row.Due_Offset_Days == null ? null : Number(row.Due_Offset_Days),
    role: row.Default_Role || ''
  };
}


const MYTASK_TEMPLATE_ITEM_COLUMNS = [
  'ID_TemplateItem',
  'ID_Template',
  'Parent_Item_ID',
  'Item_Name',
  'Item_Detail',
  'Type_Task_Category',
  'ID_Priority',
  'Sort_Order',
  'Std_Minutes',
  'Due_Offset_Days',
  'Default_Role'
].join(',');


// ==========================================
// 3. LIST TEMPLATES API
// ==========================================

function listMyTaskTemplates() {

  const user = requireMyTaskUser_();

  let templates;
  let items;
  let projectReads;
  let groupReads;
  let headingReads;

  try {

    const templateQuery = {
      select: 'ID_Template,Template_Name,Template_Name_TrTH,Template_Name_TrEN,Template_Name_TrJP,Created_By',
      Active: 'eq.true',
      order: 'Template_Name.asc'
    };

    const itemQuery = {
      select: MYTASK_TEMPLATE_ITEM_COLUMNS,
      order: 'ID_Template.asc,Sort_Order.asc'
    };

    // Speed: both tables are read at the same time
    const reads = myTaskSupabaseParallel_([
      { table: 'MD_TaskTemplate', query: Object.assign({}, templateQuery, { limit: 1000, offset: 0 }) },
      { table: 'MD_TaskTemplateItem', query: Object.assign({}, itemQuery, { limit: 1000, offset: 0 }) }
    ].concat(myTaskProjectTemplateReads_(), myTaskTemplateGroupReads_(user), myTaskHeadingTemplateReads_()));

    projectReads = reads.slice(2, 4);
    groupReads = reads.slice(4, 7);
    headingReads = reads.slice(7);

    templates = myTaskTemplateRows_('MD_TaskTemplate', templateQuery, myTaskParallelValue_(reads[0]));

    items = myTaskTemplateRows_('MD_TaskTemplateItem', itemQuery, myTaskParallelValue_(reads[1]));

  } catch (error) {

    console.warn('MD_TaskTemplate unavailable: ' + error.message);

    throw new Error('TEMPLATES_NOT_READY');

  }

  const byTemplate = {};

  items.forEach(function(item) {
    (byTemplate[item.ID_Template] = byTemplate[item.ID_Template] || []).push(item);
  });

  const result = [];

  templates.forEach(function(template) {

    const own = byTemplate[template.ID_Template] || [];

    const root = own.filter(function(item) {
      return !item.Parent_Item_ID;
    })[0];

    if (!root) {
      return;
    }

    result.push(Object.assign(
      {
        templateId: template.ID_Template,
        templateName: template.Template_Name,
        // Who made it (shown on the card) and whether this user may change it
        createdBy: String(template.Created_By || '').trim(),
        canEdit: myTaskTemplateEditable_(user, template.Created_By),
        canDelete: myTaskTemplateDeletable_(user, template.Created_By),
        names: {
          TH: template.Template_Name_TrTH || '',
          EN: template.Template_Name_TrEN || '',
          JP: template.Template_Name_TrJP || ''
        },
        subItems: own
          .filter(function(item) {
            return item.Parent_Item_ID === root.ID_TemplateItem;
          })
          .map(myTaskTemplateItemView_)
      },
      myTaskTemplateItemView_(root)
    ));

  });

  // SQL 021: the parts of a project template are not ordinary templates
  const views = myTaskProjectTemplateViews_(projectReads, result);
  // SQL 026: project templates with headings
  views.headingTemplates = myTaskHeadingTemplateViews_(headingReads);

  return {
    success: true,
    templates: views.templates,
    projectTemplates: views.projectTemplates,
    headingTemplates: views.headingTemplates,
    // SQL 024: the categories; null = not installed
    groups: myTaskTemplateGroupViews_(groupReads, views),
    canManage: myTaskCanManageTemplates_(user)
  };

}


// ==========================================
// 4. SAVE TEMPLATE APIs (anyone; changing one: its maker or Owner / Admin)
// ==========================================

function myTaskExecuteTemplateSave_(template, user, dryRun) {

  const result = myTaskSupabaseRpc_(
    'mytask_save_template_v2',
    {
      p_template: template,
      p_actor: myTaskTemplateActor_(user),
      p_dry_run: dryRun === true
    }
  );

  if (
    !result ||
    result.success !== true ||
    result.templateId !== template.templateId ||
    result.dryRun !== (dryRun === true)
  ) {
    throw new Error('TEMPLATE_SAVE_FAILED');
  }

  // SQL 018 not run yet: the template is saved, but the owner is not set
  if (template.owner) {
    result.ownerSaved = Boolean(result.owner);
  }

  return result;

}


// From the create popup: one task, optional subtasks.
function saveMyTaskTemplate(input) {

  const user = requireMyTaskUser_();

  const template = myTaskTemplatePayload_(input, user);

  if (!template.isNew) {
    myTaskRequireTemplateEditor_(user, template.templateId, !template.active);
  }

  const result = myTaskExecuteTemplateSave_(
    template,
    user,
    false
  );

  // SQL 024: its category
  const groupId = String(input.groupId || '').trim();

  if (groupId && template.active) {
    const filed = myTaskTemplateExtra_('mytask_set_template_group_v1', { p_template_id: template.templateId, p_group: groupId }, user);
    result.groupSaved = filed.success === true;
  }

  if (template.isNew) myTaskStarNewTemplate_(template.templateId, user);

  return result;

}


function myTaskTextDate_(value) {
  const match = String(value || '').trim().match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if (!match) return null;
  return match[1] + '-' + ('0' + match[2]).slice(-2) + '-' + ('0' + match[3]).slice(-2);
}


function myTaskOffsetDays_(from, to) {
  if (!from || !to) return null;
  const days = Math.round(
    (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000
  );
  return days >= 0 && days <= 365 ? days : null;
}


// From the card details: the task and its subtasks become one template.
function saveMyTaskTemplateFromTask(taskId) {

  const user = requireMyTaskUser_();

  const columns = [
    'ID_Task',
    'Parent_Task_ID',
    'Task_Name',
    'Task_Detail',
    'Type_Task_Category',
    'ID_Priority',
    'Start_Date',
    'Due_Date',
    'Std_Minutes',
    'Person_In_Charge',
    'Related_Person_In_Charge'
  ].join(',');

  const task = myTaskFindRecord_(String(taskId || '').trim(), columns);

  if (!task || !myTaskCanReadTask_(user, task)) {
    throw new Error('ACCESS_DENIED_OR_TASK_NOT_FOUND');
  }

  const start = myTaskTextDate_(task.Start_Date);

  const children = myTaskSupabaseGet_(
    'TD_Task',
    {
      select: columns,
      Parent_Task_ID: 'eq.' + task.ID_Task,
      order: 'ID_Task.asc',
      limit: 31
    },
    true
  ).filter(function(child) {
    return child.ID_Task !== task.ID_Task;
  });

  function itemInput(row, base) {
    const ownStart = myTaskTextDate_(row.Start_Date);
    return {
      taskName: String(row.Task_Name || '').trim().slice(0, 300),
      taskDetail: String(row.Task_Detail || '').slice(0, 10000),
      categoryId: myTaskTemplateCode_(row.Type_Task_Category, ['C01', 'C02', 'C03', 'C04', 'C05']),
      priorityId: myTaskTemplateCode_(row.ID_Priority, ['P01', 'P02', 'P03']),
      standardMinutes: row.Std_Minutes == null ? null : Number(row.Std_Minutes),
      dueInDays: myTaskOffsetDays_(ownStart || base, myTaskTextDate_(row.Due_Date))
    };
  }

  const input = itemInput(task, start);

  input.subtasks = children.slice(0, 30).map(function(child) {
    return itemInput(child, start);
  });

  const result = myTaskExecuteTemplateSave_(
    myTaskTemplatePayload_(input, user),
    user,
    false
  );

  result.subtasksSkipped = Math.max(0, children.length - 30);

  myTaskStarNewTemplate_(result.templateId, user);

  return result;

}


// ==========================================
// 5. HIDE TEMPLATE API (its maker or Owner / Admin)
// ==========================================

function deleteMyTaskTemplate(templateId) {

  const user = requireMyTaskUser_();

  templateId = String(templateId || '').trim();

  if (!templateId || templateId.length > 200) {
    throw new Error('INVALID_TEMPLATE_ID');
  }

  myTaskRequireTemplateEditor_(user, templateId, true);

  const result = myTaskSupabaseRpc_(
    'mytask_delete_template_v2',
    {
      p_template_id: templateId,
      p_actor: myTaskTemplateActor_(user),
      p_dry_run: false
    }
  );

  if (
    !result ||
    result.success !== true ||
    result.templateId !== templateId
  ) {
    throw new Error('TEMPLATE_DELETE_FAILED');
  }

  return result;

}


// ==========================================
// 5b. CATEGORIES AND STARS (SQL 024)
// ==========================================

// Reads that belong to listMyTaskTemplates (sent together with its own)
function myTaskTemplateGroupReads_(user) {
  return [
    { table: 'MD_TemplateGroup', query: { select: 'ID_Group,Name_TH,Name_EN,Name_JP,Color', order: 'Sort_Order.asc,ID_Group.asc', limit: 100 } },
    { table: 'MD_TemplateGroupLink', query: { select: 'Template_Key,ID_Group', limit: 5000 } },
    { table: 'TD_TemplateStar', query: { select: 'Template_Key', ID_Staff: 'eq.' + String(user.staffId || '').trim(), limit: 1000 } }
  ];
}


// Puts groupId and starred on every template; returns the categories
function myTaskTemplateGroupViews_(reads, views) {

  if (!reads || !reads.every(function(read) { return read.ok; })) return null;

  const known = {};
  const groupOf = {};
  const stars = {};
  reads[0].value.forEach(function(row) { known[row.ID_Group] = true; });
  reads[1].value.forEach(function(row) { groupOf[row.Template_Key] = row.ID_Group; });
  reads[2].value.forEach(function(row) { stars[row.Template_Key] = true; });

  const mark = function(item, key) {
    item.groupId = known[groupOf[key]] ? groupOf[key] : 'GENERAL';
    item.starred = stars[key] === true;
  };
  views.templates.forEach(function(item) { mark(item, 'T:' + item.templateId); });
  views.projectTemplates.concat(views.headingTemplates || []).forEach(function(item) { mark(item, 'P:' + item.id); });

  return reads[0].value.map(function(row) {
    return { id: row.ID_Group, names: { TH: row.Name_TH, EN: row.Name_EN, JP: row.Name_JP }, color: row.Color };
  });

}


// The template itself is saved already: a problem here is reported, not thrown
function myTaskTemplateExtra_(name, payload, user) {
  try {
    return myTaskSupabaseRpc_(name, Object.assign({ p_actor: myTaskTemplateActor_(user) }, payload)) || {};
  } catch (error) {
    console.warn(name + ': ' + error.message);
    return { success: false };
  }
}


function myTaskStarNewTemplate_(templateId, user) {
  myTaskTemplateExtra_('mytask_star_new_template_v1', { p_template_id: templateId }, user);
}


// key: 'T:' + template id, or 'P:' + project checklist template id
function setMyTaskTemplateStar(key, on) {

  const user = requireMyTaskUser_();

  key = String(key || '').trim();

  if (!/^[TP]:.{1,200}$/.test(key)) {
    throw new Error('INVALID_TEMPLATE_ID');
  }

  return myTaskSupabaseRpc_('mytask_set_template_star_v1', {
    p_key: key, p_on: on === true, p_actor: myTaskTemplateActor_(user)
  });

}


// Owner / Admin: { name } adds, { id, name, lang } renames, { id, remove: true } deletes
function saveMyTaskTemplateGroup(change) {

  const user = requireMyTaskUser_();

  if (!myTaskCanManageTemplates_(user)) {
    return { success: false, error: 'TEMPLATE_PERMISSION_DENIED' };
  }

  const input = change || {};

  // A name already used, and so on, come back as { success: false, error }
  return myTaskSupabaseRpc_('mytask_save_template_groups_v1', {
    p_change: {
      id: String(input.id || '').trim(),
      name: String(input.name || '').trim(),
      lang: String(input.lang || ''),
      remove: input.remove === true
    },
    p_actor: myTaskTemplateActor_(user)
  });

}


// ==========================================
// 6. CREATE SUBTASKS FROM A TEMPLATE (WF-06)
// ==========================================

// Called by createMyTask after the main task is saved. Each subtask gets
// due date = start date (or today) + Due_Offset_Days of its item.
// Failures are counted, not thrown: the main task already exists.
function myTaskCreateTemplateSubtasks_(result, templateId, input, user) {

  templateId = String(templateId || '').trim();

  if (!templateId) {
    return result;
  }

  const summary = { created: 0, failed: 0, taskIds: [] };

  result.templateSubtasks = summary;

  let items;

  try {

    const template = myTaskSupabaseGet_(
      'MD_TaskTemplate',
      { select: 'ID_Template', ID_Template: 'eq.' + templateId, Active: 'eq.true', limit: 1 },
      true
    );

    items = template.length
      ? myTaskSupabaseGet_(
          'MD_TaskTemplateItem',
          {
            select: MYTASK_TEMPLATE_ITEM_COLUMNS,
            ID_Template: 'eq.' + templateId,
            order: 'Sort_Order.asc',
            limit: 100
          },
          true
        )
      : [];

  } catch (error) {

    console.warn('Template items unavailable: ' + error.message);

    summary.failed = -1;

    return result;

  }

  const root = items.filter(function(item) {
    return !item.Parent_Item_ID;
  })[0];

  if (!root) {
    return result;
  }

  const start = String(input.startDate || '').trim();

  const base = start || Utilities.formatDate(
    new Date(),
    MYTASK_CONFIG.TIMEZONE,
    'yyyy-MM-dd'
  );

  items
    .filter(function(item) {
      return item.Parent_Item_ID === root.ID_TemplateItem;
    })
    .slice(0, 30)
    .forEach(function(item) {

      try {

        let due = '';

        if (item.Due_Offset_Days != null) {
          const date = new Date(base + 'T00:00:00Z');
          date.setUTCDate(date.getUTCDate() + Number(item.Due_Offset_Days));
          due = date.toISOString().slice(0, 10);
        }

        const request = myTaskSubtaskRequest_(
          result.taskId,
          {
            taskName: item.Item_Name,
            taskDetail: item.Item_Detail || '',
            priorityId: item.ID_Priority || 'P02',
            categoryId: item.Type_Task_Category || input.categoryId || 'C03',
            startDate: start,
            dueDate: due
          },
          user,
          false
        );

        const created = myTaskApplyStandardTime_(
          myTaskExecuteSubtaskCreate_(request),
          item.Std_Minutes == null ? null : Number(item.Std_Minutes),
          user
        );

        summary.created++;

        summary.taskIds.push(created.taskId);

        if (created.standardTimeSaved === false) {
          summary.failed++;
        }

      } catch (error) {

        console.warn('Template subtask not created: ' + error.message);

        summary.failed++;

      }

    });

  return result;

}


// ==========================================
// 7. TEST TEMPLATE SERVICE
// ==========================================

function testMyTaskTemplateService() {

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
      return String(error.message).includes(message);
    }
  }

  Logger.log('================================');
  Logger.log('MYTASK V2 TEMPLATE TEST');
  Logger.log('MODE: DRY RUN / ROLLBACK');
  Logger.log('================================');

  const user = requireMyTaskUser_();

  Logger.log('CURRENT ROLE: ' + user.role);

  const list = listMyTaskTemplates();

  assertTest('Templates readable (migration 001 run)', list.success === true);

  Logger.log('TEMPLATES VISIBLE: ' + list.templates.length);

  if (!myTaskCanManageTemplates_(user)) {

    assertTest('Staff cannot save templates', isRejected(function() {
      myTaskTemplatePayload_({ taskName: 'x' }, user);
    }, 'TEMPLATE_PERMISSION_DENIED'));

  } else {

    assertTest('Empty task name rejected', isRejected(function() {
      myTaskTemplatePayload_({ taskName: '' }, user);
    }, 'INVALID_TASK_NAME'));

    assertTest('Invalid priority rejected', isRejected(function() {
      myTaskTemplatePayload_({ taskName: 'x', priorityId: 'P9' }, user);
    }, 'INVALID_PRIORITY'));

    assertTest('Due in 400 days rejected', isRejected(function() {
      myTaskTemplatePayload_({ taskName: 'x', dueInDays: 400 }, user);
    }, 'INVALID_DUE_IN_DAYS'));

    const template = myTaskTemplatePayload_({
      taskName: '[DRY RUN] MyTask V2 template',
      standardMinutes: 30,
      dueInDays: 2,
      subtasks: [{ taskName: '[DRY RUN] subtask', standardMinutes: 15 }]
    }, user);

    assertTest('Name defaults to task name', template.templateName === template.items[0].itemName);

    const result = myTaskExecuteTemplateSave_(template, user, true);

    assertTest('Dry run accepted (2 items)', result.success === true && result.dryRun === true && result.items === 2);

    assertTest(
      'Dry run rolled back',
      !listMyTaskTemplates().templates.some(function(item) {
        return item.templateId === template.templateId;
      })
    );

  }

  Logger.log('================================');
  Logger.log('PASSED: ' + passed);
  Logger.log('FAILED: ' + failed);

  if (failed > 0) {
    throw new Error('TEMPLATE TEST FAILED');
  }

  Logger.log('ALL TEMPLATE TESTS PASSED');
  Logger.log('================================');

}
