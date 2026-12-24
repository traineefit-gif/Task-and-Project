/**
 * ==========================================
 * PROJECT TEMPLATES AND CHECKLISTS (SQL 021, 022)
 * ==========================================
 *
 * myTaskProjectTemplateViews_(templates)        for listMyTaskTemplates: takes the parts
 *                                               out of the ordinary list, returns
 *                                               [{ id, name, names, fields, parts: [template] }]
 * getMyTaskProjectChecklists(projectId)         the checklists of a project (SQL 022)
 * addMyTaskProjectChecklist(projectId, templateId, parts, { info, tester, dueDate })
 * setMyTaskProjectCheck(itemId, result, note)
 * deleteMyTaskProjectChecklist(checklistId)
 * setMyTaskCheck(taskId, result, note)          result: PASS, FAIL, NA, '' (none), null (note only)
 * myTaskCheckViews_(rows, subtasks)             { subtaskId: { result, note } } for the detail
 *
 * Before SQL 021 / 022 nothing of this is shown.
 */

// Reads that belong to listMyTaskTemplates (sent together with its own)
function myTaskProjectTemplateReads_() {
  return [
    { table: 'MD_ProjectTemplate', query: { select: 'ID_ProjectTemplate,Template_Name,Template_Name_TrTH,Template_Name_TrEN,Template_Name_TrJP,Fields', Active: 'eq.true', order: 'Template_Name.asc', limit: 200 } },
    { table: 'MD_ProjectTemplatePart', query: { select: 'ID_Template,ID_ProjectTemplate,Sort_Order', order: 'Sort_Order.asc,ID_Template.asc', limit: 1000 } }
  ];
}

function myTaskProjectTemplateViews_(reads, templates) {
  if (!reads[0].ok || !reads[1].ok) return { templates: templates, projectTemplates: [] };
  const byId = {};
  templates.forEach(function(template) { byId[template.templateId] = template; });
  const isPart = {};
  reads[1].value.forEach(function(row) { isPart[row.ID_Template] = true; });
  return {
    templates: templates.filter(function(template) { return !isPart[template.templateId]; }),
    projectTemplates: reads[0].value.map(function(row) {
      return {
        id: row.ID_ProjectTemplate,
        name: row.Template_Name,
        names: { TH: row.Template_Name_TrTH || '', EN: row.Template_Name_TrEN || '', JP: row.Template_Name_TrJP || '' },
        fields: Array.isArray(row.Fields) ? row.Fields : [],
        parts: reads[1].value
          .filter(function(part) { return part.ID_ProjectTemplate === row.ID_ProjectTemplate && byId[part.ID_Template]; })
          .map(function(part) { return byId[part.ID_Template]; })
      };
    }).filter(function(view) { return view.parts.length; })
  };
}

// ---------- a checklist inside a project (SQL 022) ----------

function myTaskChecklistRpc_(name, payload) {
  try {
    return myTaskSupabaseRpc_(name, payload);
  } catch (error) {
    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) {
      return { success: false, error: 'CHECKLISTS_NOT_INSTALLED' };
    }
    throw error;
  }
}

function myTaskChecklistActor_(user) {
  return { staffId: user.staffId, email: user.email, role: user.role };
}

// The project, if this user may see it
function myTaskChecklistProject_(user, projectId) {
  const id = String(projectId || '').trim();
  if (!id || id.length > 200) throw new Error('INVALID_PROJECT_ID');
  const rows = myTaskSupabaseGet_('TD_Project', {
    select: 'ID_Project,Person_In_Charge,Related_Person_In_Charge,ID_Status', ID_Project: 'eq.' + id, limit: 2
  }, true);
  if (rows.length !== 1 || !myTaskCanViewProject_(user, rows[0])) throw new Error('ACCESS_DENIED_OR_PROJECT_NOT_FOUND');
  return rows[0];
}

function getMyTaskProjectChecklists(projectId) {

  const user = requireMyTaskUser_();
  const project = myTaskChecklistProject_(user, projectId);

  let lists;
  let items = [];
  try {
    lists = myTaskSupabaseGet_('TD_ProjectChecklist', {
      select: 'ID_Checklist,Title,Title_TrTH,Title_TrEN,Title_TrJP,Info,Tester,Due_Date,Created_By,Created_Date',
      ID_Project: 'eq.' + project.ID_Project, Deleted: 'eq.false', order: 'Created_Date.desc', limit: 20
    }, true);
    for (let offset = 0; lists.length; offset += 1000) {
      const page = myTaskSupabaseGet_('TD_ProjectCheckItem', {
        select: 'ID_Item,ID_Checklist,Section_No,Section_Name,Section_Name_TrTH,Section_Name_TrEN,Section_Name_TrJP,Item_Name,Item_Name_TrTH,Item_Name_TrEN,Item_Name_TrJP,Result,Note',
        ID_Checklist: 'in.(' + lists.map(function(list) { return list.ID_Checklist; }).join(',') + ')',
        order: 'ID_Checklist.asc,Section_No.asc,Item_No.asc', limit: 1000, offset: offset
      }, true);
      items = items.concat(page);
      if (page.length < 1000) break;
    }
  } catch (error) {
    console.warn('Project checklists not read: ' + error.message);
    return { success: false, error: 'CHECKLISTS_NOT_INSTALLED' };
  }

  const names = function(row, key) {
    return { TH: row[key + '_TrTH'] || '', EN: row[key + '_TrEN'] || '', JP: row[key + '_TrJP'] || '' };
  };

  return {
    success: true,
    projectId: project.ID_Project,
    checklists: lists.map(function(list) {
      const manage = myTaskCanAccessAll_(user) || myTaskMatchesPerson_(list.Created_By, user) ||
        myTaskMatchesPerson_(project.Person_In_Charge, user);
      const sections = [];
      items.forEach(function(item) {
        if (item.ID_Checklist !== list.ID_Checklist) return;
        let section = sections[sections.length - 1];
        if (!section || section.no !== item.Section_No) {
          section = { no: item.Section_No, name: item.Section_Name, names: names(item, 'Section_Name'), items: [] };
          sections.push(section);
        }
        section.items.push({
          id: item.ID_Item, name: item.Item_Name, names: names(item, 'Item_Name'), result: item.Result || '', note: item.Note || ''
        });
      });
      return {
        id: list.ID_Checklist, name: list.Title, names: names(list, 'Title'), info: list.Info, tester: list.Tester,
        dueDate: list.Due_Date || '', createdBy: list.Created_By, createdDate: list.Created_Date,
        canAnswer: manage || myTaskMatchesPerson_(list.Tester, user), canDelete: manage, sections: sections
      };
    })
  };

}

// input: { info, tester, dueDate }
function addMyTaskProjectChecklist(projectId, templateId, parts, input) {

  const user = requireMyTaskUser_();
  const project = myTaskChecklistProject_(user, projectId);
  const id = String(templateId || '').trim();
  const chosen = (Array.isArray(parts) ? parts : [])
    .map(function(part) { return String(part || '').trim(); })
    .filter(function(part, index, all) { return part && all.indexOf(part) === index; });
  const info = String((input && input.info) || '').trim();

  if (!id || id.length > 200 || !chosen.length || chosen.length > 30) throw new Error('INVALID_TEMPLATE');
  if (info.length > 2000) throw new Error('INVALID_INFO');
  if (myTaskProjectTrashSet_()[project.ID_Project]) return { success: false, error: 'PROJECT_NOT_FOUND' };

  return myTaskChecklistRpc_('mytask_add_project_checklist_v1', {
    p_project_id: project.ID_Project,
    p_template_id: id,
    p_parts: chosen,
    p_info: info,
    p_tester: String((input && input.tester) || '').trim() || user.email,
    p_due: myTaskProjectDate_(input && input.dueDate),
    p_actor: myTaskChecklistActor_(user)
  });

}

function setMyTaskProjectCheck(itemId, result, note) {

  const user = requireMyTaskUser_();
  const input = myTaskCheckInput_(itemId, result, note);
  return myTaskChecklistRpc_('mytask_set_project_check_v1', {
    p_item_id: input.id, p_result: input.answer, p_note: input.text, p_actor: myTaskChecklistActor_(user)
  });

}

function deleteMyTaskProjectChecklist(checklistId) {

  const user = requireMyTaskUser_();
  const id = String(checklistId || '').trim();
  if (!id || id.length > 200) throw new Error('INVALID_CHECKLIST_ID');
  return myTaskChecklistRpc_('mytask_delete_project_checklist_v1', { p_checklist_id: id, p_actor: myTaskChecklistActor_(user) });

}

// ---------- checklist lines that are subtasks (projects made with v13.20) ----------

function myTaskCheckInput_(id, result, note) {
  id = String(id || '').trim();
  const answer = result === null || result === undefined ? null : String(result);
  const text = note === null || note === undefined ? null : String(note).trim();
  if (!id || id.length > 200) throw new Error('INVALID_TASK_ID');
  if (answer !== null && ['PASS', 'FAIL', 'NA', ''].indexOf(answer) < 0) throw new Error('INVALID_RESULT');
  if (text !== null && text.length > 1000) throw new Error('INVALID_NOTE');
  return { id: id, answer: answer, text: text };
}

function setMyTaskCheck(taskId, result, note) {

  const user = requireMyTaskUser_();
  const input = myTaskCheckInput_(taskId, result, note);

  const saved = myTaskSupabaseRpc_('mytask_set_check_v1', {
    p_task_id: input.id,
    p_result: input.answer,
    p_note: input.text,
    p_actor: myTaskChecklistActor_(user)
  });

  if (!saved || saved.success !== true || input.answer === null) return saved;

  // An Admin opened a line of a Done main task again: the main task follows
  return myTaskAttachParentStatus_(saved, function() {
    return myTaskSyncParentStatus_(input.id, saved.parentId, user, saved.statusId);
  });

}

// The status of the line decides (it can also be ticked on a card);
// the saved answer only tells N/A from pass, and fail from no answer.
function myTaskCheckViews_(rows, subtasks) {
  const saved = {};
  rows.forEach(function(row) { saved[row.ID_Task] = row; });
  const views = {};
  subtasks.forEach(function(sub) {
    const row = saved[sub.ID_Task];
    if (!row) return;
    const done = sub.ID_Status === MYTASK_CONFIG.STATUS.COMPLETED;
    views[sub.ID_Task] = {
      result: done ? (row.Result === 'NA' ? 'NA' : 'PASS') : (row.Result === 'FAIL' ? 'FAIL' : ''),
      note: row.Note || ''
    };
  });
  return views;
}
