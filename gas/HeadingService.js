/**
 * ==========================================
 * HEADINGS INSIDE A PROJECT (SQL 026, 027)
 * ==========================================
 *
 * myTaskHeadingTemplateReads_() / Views_(reads)      for listMyTaskTemplates:
 *                                                    [{ id, name, names, headings: [{ TH, EN, JP }] }]
 * getMyTaskProjectHeadings(projectId)                { headings: [{ id, name, names }], tasks: { taskId: headingId }, canEdit }
 * myTaskCreateProjectWithHeadings_(input, user)      for createMyTaskProject: headings with their tasks (SQL 027)
 * saveMyTaskProjectHeading(change)                   { projectId, name } · { id, name } · { id, remove: true }
 * setMyTaskTaskHeading(taskId, headingId)            '' = no heading
 * myTaskApplyHeading_(result, headingId, user)       for createMyTask: never fails the create
 *
 * Before SQL 026 a project simply has no headings.
 */

function myTaskHeadingTemplateReads_() {
  return [
    { table: 'MD_ProjectTemplate', query: { select: 'ID_ProjectTemplate,Template_Name,Template_Name_TrTH,Template_Name_TrEN,Template_Name_TrJP,Headings', Active: 'eq.true', Headings: 'not.is.null', order: 'Template_Name.asc', limit: 200 } }
  ];
}

function myTaskHeadingTemplateViews_(reads) {
  if (!reads[0] || !reads[0].ok) return [];
  return reads[0].value.filter(function(row) { return Array.isArray(row.Headings) && row.Headings.length; }).map(function(row) {
    return {
      id: row.ID_ProjectTemplate,
      name: row.Template_Name,
      names: { TH: row.Template_Name_TrTH || '', EN: row.Template_Name_TrEN || '', JP: row.Template_Name_TrJP || '' },
      headings: row.Headings
    };
  });
}

function myTaskHeadingId_(value, error, allowEmpty) {
  const id = String(value || '').trim();
  if ((!id && !allowEmpty) || id.length > 200) throw new Error(error);
  return id;
}

// Everyone may put a task into any project (SQL 019), so everyone may read its headings
function getMyTaskProjectHeadings(projectId) {

  const user = requireMyTaskUser_();
  const id = myTaskHeadingId_(projectId, 'INVALID_PROJECT_ID');
  const none = { success: true, projectId: id, headings: [], tasks: {}, canEdit: false };

  let rows;
  try {
    rows = myTaskSupabaseGet_('TD_ProjectHeading', {
      select: 'ID_Heading,Heading_Name,Heading_Name_TrTH,Heading_Name_TrEN,Heading_Name_TrJP',
      ID_Project: 'eq.' + id, order: 'Sort_Order.asc,Created_Date.asc', limit: 100
    }, true);
  } catch (error) {
    console.warn('Project headings not read: ' + error.message);
    return none;
  }
  if (!rows.length) return none;

  const project = myTaskSupabaseGet_('TD_Project', {
    select: 'ID_Project,Person_In_Charge,Related_Person_In_Charge,ID_Status', ID_Project: 'eq.' + id, limit: 2
  }, true)[0];
  const tasks = {};
  for (let offset = 0; ; offset += 1000) {
    const page = myTaskSupabaseGet_('TD_TaskHeading', {
      select: 'ID_Task,ID_Heading',
      ID_Heading: 'in.(' + rows.map(function(row) { return row.ID_Heading; }).join(',') + ')',
      order: 'ID_Task.asc', limit: 1000, offset: offset
    }, true);
    page.forEach(function(row) { tasks[row.ID_Task] = row.ID_Heading; });
    if (page.length < 1000) break;
  }

  return {
    success: true,
    projectId: id,
    headings: rows.map(function(row) {
      return { id: row.ID_Heading, name: row.Heading_Name, names: { TH: row.Heading_Name_TrTH || '', EN: row.Heading_Name_TrEN || '', JP: row.Heading_Name_TrJP || '' } };
    }),
    tasks: tasks,
    canEdit: Boolean(project) && project.ID_Status !== MYTASK_CONFIG.STATUS.CANCEL && (myTaskCanAccessAll_(user) ||
      myTaskMatchesPerson_(project.Person_In_Charge, user) || myTaskMatchesPerson_(project.Related_Person_In_Charge, user))
  };

}

function myTaskHeadingRpc_(name, payload, user) {
  payload.p_actor = { staffId: user.staffId, email: user.email, role: user.role };
  try {
    return myTaskSupabaseRpc_(name, payload);
  } catch (error) {
    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) return { success: false, error: 'HEADINGS_NOT_INSTALLED' };
    throw error;
  }
}

// For createMyTaskProject. input.headings: [{ TH, EN, JP }] (EN, JP may be missing: a typed name);
// input.tasks[].heading: which one the task is under (its place in the list)
function myTaskCreateProjectWithHeadings_(input, user) {

  const text = function(value) { return String(value == null ? '' : value).trim(); };
  const rows = Array.isArray(input.tasks) ? input.tasks : [];

  if (input.headings.length > 30) throw new Error('INVALID_HEADINGS');

  const headings = input.headings.map(function(names) {
    names = names || {};
    const heading = { TH: text(names.TH), EN: text(names.EN), JP: text(names.JP), taskIds: [] };
    if (!heading.TH || [heading.TH, heading.EN, heading.JP].some(function(name) { return name.length > 100; })) throw new Error('INVALID_HEADINGS');
    return heading;
  });

  const project = myTaskNewProjectPayloadV3_(input, user);

  // Tasks are listed by date, then ID: the IDs carry the order they were typed in
  const base = Utilities.getUuid();

  project.tasks.forEach(function(task, index) {
    task.taskId = base + '-' + String(index + 1).padStart(2, '0');
    const heading = headings[Number(rows[index] && rows[index].heading)];
    if (heading) heading.taskIds.push(task.taskId);
  });

  const result = myTaskHeadingRpc_('mytask_create_project_headings_v2', { p_project: project, p_headings: headings }, user);

  // Things the person can fix come back as a code (ID already used, …)
  if (result && result.success === false && /^[A-Z_]{3,40}$/.test(String(result.error || ''))) throw new Error(result.error);
  if (!result || result.success !== true || !result.projectId || result.logId !== project.logId ||
      Number(result.headingsCreated) !== headings.length) throw new Error('PROJECT_CREATE_FAILED');

  return {
    success: true,
    dryRun: false,
    projectId: result.projectId,
    projectCode: result.projectId,
    statusId: result.statusId,
    tasksCreated: project.tasks.length,
    headingsCreated: headings.length
  };

}

function saveMyTaskProjectHeading(change) {

  const user = requireMyTaskUser_();
  change = change || {};
  const id = myTaskHeadingId_(change.id, 'INVALID_HEADING', true);
  const projectId = myTaskHeadingId_(change.projectId, 'INVALID_PROJECT_ID', true);
  const name = String(change.name || '').trim();
  if (!id && !projectId) throw new Error('INVALID_HEADING');
  if (change.remove !== true && (!name || name.length > 100)) return { success: false, error: 'INVALID_HEADING_NAME' };

  return myTaskHeadingRpc_('mytask_save_project_heading_v1', {
    p_change: { id: id, projectId: projectId, name: name, remove: change.remove === true }
  }, user);

}

function setMyTaskTaskHeading(taskId, headingId) {

  const user = requireMyTaskUser_();
  return myTaskHeadingRpc_('mytask_set_task_heading_v1', {
    p_task_id: myTaskHeadingId_(taskId, 'INVALID_TASK_ID'),
    p_heading_id: myTaskHeadingId_(headingId, 'INVALID_HEADING', true) || null
  }, user);

}

// The task is saved already: a problem here is reported (headingSaved: false), not thrown
function myTaskApplyHeading_(result, headingId, user) {
  const id = String(headingId || '').trim();
  if (!id || !result.projectSaved) return result;
  result.headingSaved = false;
  try {
    const answer = myTaskHeadingRpc_('mytask_set_task_heading_v1', { p_task_id: result.taskId, p_heading_id: id.slice(0, 200) }, user);
    result.headingSaved = Boolean(answer && answer.success === true);
  } catch (error) {
    console.warn('Heading not saved: ' + error.message);
  }
  return result;
}
