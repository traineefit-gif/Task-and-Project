/**
 * MyTask V2
 * Admin Service (the "Administration" page, Admin only)
 * Database: Supabase · sql/010_admin_page.sql (TD_AdminLog, MD_AppSetting, mytask_admin_* RPC)
 *
 * getMyTaskAdminData()              staff, project types, task categories, companies, settings
 * saveMyTaskStaff(staff)            add / edit one person of MD_Staff
 * saveMyTaskMasterItem(kind, item)  add / rename a project type or a task category
 * saveMyTaskSetting(key, value)     projectCreators (all | leaders), defaultLanguage (TH | EN | JP)
 * getMyTaskAdminLog({ date })       what happened on one day (tasks, projects, admin changes)
 *
 * MD_Staff.Password is never read. Photos are only passed on (as on the people list).
 */


// ==========================================
// 1. ACCESS AND SETTINGS
// ==========================================

function myTaskRequireAdmin_() {
  const user = requireMyTaskUser_();
  if (user.role !== 'Admin') throw new Error('ACCESS_DENIED: ADMIN_ONLY');
  return user;
}

function myTaskAdminActor_(user) {
  return { staffId: user.staffId, email: user.email, role: user.role };
}

var MYTASK_SETTING_DEFAULTS_ = { projectCreators: 'all', defaultLanguage: 'TH' };

// All settings, kept 60 seconds. Before SQL 010 the defaults are used
// (and the missing table is remembered for 10 minutes).
function myTaskAppSettings_() {

  const cached = myTaskCacheGet_('APP_SETTINGS');
  if (cached && typeof cached === 'object') return cached;

  const settings = Object.assign({ ready: false }, MYTASK_SETTING_DEFAULTS_);

  if (myTaskCacheGet_('APP_SETTINGS_MISSING')) return settings;

  try {
    myTaskSupabaseGet_('MD_AppSetting', { select: 'Setting_Key,Setting_Value', limit: 100 }, true)
      .forEach(function(row) {
        const key = String(row.Setting_Key || '');
        if (Object.prototype.hasOwnProperty.call(MYTASK_SETTING_DEFAULTS_, key) && row.Setting_Value) {
          settings[key] = String(row.Setting_Value);
        }
      });
    settings.ready = true;
    myTaskCachePut_('APP_SETTINGS', settings, 60);
  } catch (error) {
    // 404: no such table (SQL 010 not run yet)
    if (/Supabase HTTP 40[04] \|/.test(String(error && error.message))) {
      myTaskCachePut_('APP_SETTINGS_MISSING', true, 600);
    } else {
      console.warn('Settings not read: ' + error.message);
    }
  }

  return settings;
}

function myTaskAppSetting_(key) {
  return myTaskAppSettings_()[key];
}

// May this person create projects? (setting "projectCreators")
function myTaskCanCreateProject_(user) {
  return myTaskCanAccessAll_(user) || myTaskAppSetting_('projectCreators') !== 'leaders';
}

// "Owner" | "Admin" | "Staff" | '' (unknown value)
function myTaskAdminRole_(authority) {
  return ({ owner: 'Owner', admin: 'Admin', non: 'Staff', staff: 'Staff' })[
    String(authority || '').trim().toLowerCase()] || '';
}

function myTaskAdminLanguage_(value) {
  const text = String(value || '').trim().toLowerCase();
  if (!text) return '';
  if (['ja', 'jp', 'japanese', '日本語'].includes(text)) return 'JP';
  if (['en', 'english'].includes(text)) return 'EN';
  return 'TH';
}

function myTaskAllowedDomains_() {
  const value = PropertiesService.getScriptProperties().getProperty('ALLOWED_EMAIL_DOMAIN') || 'fitthai.net';
  return String(value).split(',').map(function(item) { return item.trim().toLowerCase(); }).filter(Boolean);
}

// A role or language change shows at once, not after the 5-minute sign-in cache
function myTaskAdminForgetSignIn_(emails) {
  (emails || []).forEach(function(email) {
    if (email) myTaskCacheRemove_(myTaskAuthCacheKey_(email));
  });
}


// ==========================================
// 2. READ
// ==========================================

function getMyTaskAdminData() {

  myTaskRequireAdmin_();

  const reads = myTaskSupabaseParallel_([
    { table: 'MD_Staff', query: { select: 'ID_Staff,NickName,Email,Authority,Status,Language,JobTitle,Photo', order: 'ID_Staff.asc', limit: 5000 } },
    { table: 'CD_ProjectType', query: { select: 'ID_ProjectType,Type_Name,Sort_Order', order: 'Sort_Order.asc', limit: 500 } },
    { table: 'CD_TaskCategory', query: { select: 'ID_Category,Category_Name,Sort_Order', order: 'Sort_Order.asc', limit: 500 } },
    { table: 'MD_Company', query: { select: 'ID_Company', limit: 20000 } },
    { table: 'MD_AppSetting', query: { select: 'Setting_Key,Setting_Value,Update_Date,Update_By', limit: 100 } }
  ]);

  // Photo / JobTitle may be missing in an older table: read again without them
  const staffRows = reads[0].ok
    ? reads[0].value
    : myTaskSupabaseGet_('MD_Staff', { select: 'ID_Staff,NickName,Email,Authority,Status,Language', order: 'ID_Staff.asc', limit: 5000 }, true);

  const staff = staffRows.map(function(row) {
    const staffId = String(row.ID_Staff || '').trim();
    const photo = String(row.Photo || '').trim();
    return {
      staffId: staffId,
      name: String(row.NickName || '').trim(),
      email: normalizeMyTaskEmail_(row.Email),
      position: String(row.JobTitle || '').trim(),
      authority: String(row.Authority || '').trim(),
      role: myTaskAdminRole_(row.Authority),
      status: String(row.Status || '').trim(),
      active: String(row.Status || '').trim().toLowerCase() === 'available',
      language: myTaskAdminLanguage_(row.Language),
      photoUrl: myTaskPhotoUrl_(photo),
      photoKey: staffId && myTaskAppSheetPhoto_(photo) ? myTaskPhotoKey_(staffId, photo) : ''
    };
  }).filter(function(person) { return person.staffId; });

  const settings = Object.assign({}, MYTASK_SETTING_DEFAULTS_);
  if (reads[4].ok) {
    reads[4].value.forEach(function(row) {
      if (Object.prototype.hasOwnProperty.call(settings, row.Setting_Key) && row.Setting_Value) {
        settings[row.Setting_Key] = String(row.Setting_Value);
      }
    });
  }

  return {
    success: true,
    // false = SQL 010 not run yet: the page can show, nothing can be saved
    ready: reads[4].ok,
    staff: staff,
    projectTypes: reads[1].ok ? reads[1].value.map(function(row) {
      return { id: String(row.ID_ProjectType || '').trim(), name: String(row.Type_Name || '').trim() };
    }).filter(function(row) { return row.id; }) : null,
    taskCategories: reads[2].ok ? reads[2].value.map(function(row) {
      return { id: String(row.ID_Category || '').trim(), name: String(row.Category_Name || '').trim() };
    }).filter(function(row) { return row.id; }) : null,
    companyCount: reads[3].ok ? reads[3].value.length : null,
    settings: settings,
    allowedDomains: myTaskAllowedDomains_()
  };

}


// ==========================================
// 3. SAVE
// ==========================================

// Errors the page explains; SQL 010 missing comes back as ADMIN_NOT_INSTALLED
function myTaskAdminRpc_(name, payload) {
  try {
    return myTaskSupabaseRpc_(name, payload);
  } catch (error) {
    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) {
      return { success: false, error: 'ADMIN_NOT_INSTALLED' };
    }
    throw error;
  }
}

function saveMyTaskStaff(staff) {

  const user = myTaskRequireAdmin_();

  if (!staff || typeof staff !== 'object') return { success: false, error: 'INVALID_STAFF' };

  const input = {
    staffId: String(staff.staffId || '').trim().slice(0, 50),
    name: String(staff.name || '').trim().slice(0, 100),
    email: normalizeMyTaskEmail_(staff.email).slice(0, 200),
    position: String(staff.position || '').trim().slice(0, 100),
    role: ['Staff', 'Admin', 'Owner'].includes(staff.role) ? staff.role : '',
    language: ['TH', 'EN', 'JP'].includes(staff.language) ? staff.language : '',
    active: staff.active !== false
  };

  const result = myTaskAdminRpc_('mytask_admin_save_staff_v1', {
    p_staff: input,
    p_actor: myTaskAdminActor_(user),
    p_log_id: Utilities.getUuid(),
    p_dry_run: false
  });

  if (result && result.success) {
    myTaskAdminForgetSignIn_([input.email, result.oldEmail]);
  }

  return result;

}

// ==========================================
// 3b. STAFF PHOTO (SQL 011)
//
// input: { dataUrl: "data:image/jpeg;base64,…" } (made 400×400 by the page)
//        or { remove: true }
// The picture goes to the Storage bucket of the staff photos
// (staff-photos / MD_Staff_Images / <email>.Photo.<time>.jpg, the same
// pattern as the AppSheet files); MD_Staff.Photo then points to it.
// Old picture files are kept.
// ==========================================

const MYTASK_PHOTO_UPLOAD_MAX_ = 700 * 1024;

function myTaskPhotoBytesType_(bytes) {
  const b = function(index) { return bytes[index] & 0xff; };
  if (bytes.length > 3 && b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'jpg';
  if (bytes.length > 8 && b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'png';
  if (bytes.length > 12 && b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 &&
      b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return 'webp';
  return '';
}

function saveMyTaskStaffPhoto(staffId, input) {

  const user = myTaskRequireAdmin_();

  staffId = String(staffId || '').trim();
  if (!staffId || staffId.length > 50) return { success: false, error: 'NOT_FOUND' };
  if (!input || typeof input !== 'object') return { success: false, error: 'INVALID_PHOTO' };

  const rows = myTaskSupabaseGet_('MD_Staff',
    { select: 'ID_Staff,Email', ID_Staff: 'eq.' + staffId, limit: 2 }, true);
  if (rows.length !== 1) return { success: false, error: 'NOT_FOUND' };

  let path = '';

  if (input.remove !== true) {

    const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+\/=]+)$/.exec(String(input.dataUrl || ''));
    if (!match || match[2].length > MYTASK_PHOTO_UPLOAD_MAX_ * 4 / 3 + 4) return { success: false, error: 'INVALID_PHOTO' };

    const bytes = Utilities.base64Decode(match[2]);
    const type = myTaskPhotoBytesType_(bytes);
    if (!type || bytes.length > MYTASK_PHOTO_UPLOAD_MAX_) return { success: false, error: 'INVALID_PHOTO' };

    // <email>.Photo.<yyMMddHHmmss>.jpg (letters, digits and @ . _ + - only)
    const owner = (normalizeMyTaskEmail_(rows[0].Email) || staffId).replace(/[^A-Za-z0-9@._+-]/g, '_').slice(0, 200);
    path = 'MD_Staff_Images/' + owner + '.Photo.' +
      Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyMMddHHmmss') + '.' + type;

    // Check first (Admin, the person, SQL 011 installed), so no file is uploaded for nothing
    const check = myTaskAdminRpc_('mytask_admin_save_staff_photo_v1', {
      p_staff_id: staffId,
      p_photo: path,
      p_actor: myTaskAdminActor_(user),
      p_log_id: Utilities.getUuid(),
      p_dry_run: true
    });
    if (!check || check.success !== true) return check;

    const config = myTaskSupabaseConfig_();
    const serverKey = config.SUPABASE_SERVER_KEY;
    if (!config.SUPABASE_URL || !serverKey) return { success: false, error: 'PHOTO_UPLOAD_FAILED' };

    const headers = { apikey: serverKey, 'x-upsert': 'true', 'cache-control': '3600' };
    // An older (JWT) service key must also be sent as the bearer token
    if (/^eyJ/.test(serverKey)) headers.Authorization = 'Bearer ' + serverKey;

    const response = UrlFetchApp.fetch(
      config.SUPABASE_URL + '/storage/v1/object/' + MYTASK_PHOTO_BUCKET_ + '/' +
        path.split('/').map(encodeURIComponent).join('/'),
      {
        method: 'post',
        contentType: type === 'jpg' ? 'image/jpeg' : 'image/' + type,
        payload: bytes,
        headers: headers,
        muteHttpExceptions: true
      }
    );

    const code = response.getResponseCode();
    if (code < 200 || code >= 300) {
      console.warn('Staff photo upload: ' + code + ' ' + String(response.getContentText()).slice(0, 200));
      return { success: false, error: 'PHOTO_UPLOAD_FAILED' };
    }

  }

  const result = myTaskAdminRpc_('mytask_admin_save_staff_photo_v1', {
    p_staff_id: staffId,
    p_photo: path,
    p_actor: myTaskAdminActor_(user),
    p_log_id: Utilities.getUuid(),
    p_dry_run: false
  });

  // The page shows the new picture at once (without asking for it again)
  if (result && result.success === true) {
    result.photoKey = path ? myTaskPhotoKey_(staffId, path) : '';
  }

  return result;

}

function saveMyTaskMasterItem(kind, item) {

  const user = myTaskRequireAdmin_();

  if (!['projectType', 'taskCategory'].includes(kind)) return { success: false, error: 'INVALID_KIND' };

  const result = myTaskAdminRpc_('mytask_admin_save_master_v1', {
    p_kind: kind,
    p_item: {
      id: String((item && item.id) || '').trim().slice(0, 50),
      name: String((item && item.name) || '').trim().slice(0, 100)
    },
    p_actor: myTaskAdminActor_(user),
    p_log_id: Utilities.getUuid(),
    p_dry_run: false
  });

  // Task categories are kept by the server for a while (MasterData.js): read them again
  if (result && result.success && kind === 'taskCategory') myTaskCacheRemove_(MYTASK_CONFIG.CACHE.KEYS.CATEGORY);

  return result;

}

function saveMyTaskSetting(key, value) {

  const user = myTaskRequireAdmin_();

  const result = myTaskAdminRpc_('mytask_admin_save_setting_v1', {
    p_key: String(key || ''),
    p_value: String(value || ''),
    p_actor: myTaskAdminActor_(user),
    p_log_id: Utilities.getUuid(),
    p_dry_run: false
  });

  if (result && result.success) {
    myTaskCacheRemove_('APP_SETTINGS');
    myTaskCacheRemove_('APP_SETTINGS_MISSING');
    // People without their own language get the new one at their next page load
    if (key === 'defaultLanguage') {
      try {
        myTaskAdminForgetSignIn_(
          myTaskSupabaseGet_('MD_Staff', { select: 'Email,Language', limit: 5000 }, true)
            .filter(function(row) { return !String(row.Language || '').trim(); })
            .map(function(row) { return normalizeMyTaskEmail_(row.Email); })
        );
      } catch (error) {
        console.warn('Sign-in cache not cleared: ' + error.message);
      }
    }
  }

  return result;

}


// ==========================================
// 4. ACTIVITY LOG OF ONE DAY
// ==========================================

function getMyTaskAdminLog(options) {

  myTaskRequireAdmin_();

  const today = myTaskDashboardToday_();
  let date = String((options && options.date) || today).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) date = today;

  const next = myTaskOverviewAddDays_(date, 1);
  const from = date.replace(/-/g, '/');
  const to = next.replace(/-/g, '/');
  const range = function(columns) {
    return { select: columns, and: '(Created_Date.gte.' + from + ',Created_Date.lt.' + to + ')', order: 'Created_Date.desc', limit: 3000 };
  };

  const reads = myTaskSupabaseParallel_([
    { table: 'TD_TaskLog', query: range('ID_Log,ID_Task,ID_Staff,Action_Type,Old_Status,New_Status,Log_Text,Created_Date') },
    { table: 'TD_ProjectLog', query: range('ID_Log,ID_Project,ID_Staff,Action_Type,Old_Status,New_Status,Log_Text,Created_Date') },
    { table: 'TD_AdminLog', query: range('ID_Log,ID_Staff,Action_Type,Target,Log_Text,Created_Date') }
  ]);

  const rows = [];
  const taskIds = {};
  const projectIds = {};

  const add = function(source, row, target) {
    const stamp = myTaskOverviewStamp_(row.Created_Date);
    if (stamp.date !== date) return;
    rows.push({
      id: String(row.ID_Log || ''),
      source: source,
      time: stamp.time,
      sortKey: String(row.Created_Date || ''),
      staffId: String(row.ID_Staff || '').trim(),
      action: String(row.Action_Type || '').trim(),
      oldStatus: row.Old_Status || null,
      newStatus: row.New_Status || null,
      target: target,
      text: String(row.Log_Text || '').slice(0, 500)
    });
  };

  if (reads[0].ok) reads[0].value.forEach(function(row) {
    const id = String(row.ID_Task || '').trim();
    if (id) taskIds[id] = true;
    add('task', row, id);
  });
  if (reads[1].ok) reads[1].value.forEach(function(row) {
    const id = String(row.ID_Project || '').trim();
    if (id) projectIds[id] = true;
    add('project', row, id);
  });
  if (reads[2].ok) reads[2].value.forEach(function(row) {
    add('admin', row, String(row.Target || '').trim());
  });

  // Names of the tasks and projects in the log
  const names = { task: {}, project: {} };
  const readNames = function(table, idColumn, nameColumn, ids, into) {
    for (let i = 0; i < ids.length; i += 100) {
      const list = ids.slice(i, i + 100).map(function(id) {
        return '"' + id.replace(/["\\]/g, '\\$&') + '"';
      }).join(',');
      const query = { select: [idColumn, nameColumn, nameColumn + '_TrTH', nameColumn + '_TrEN', nameColumn + '_TrJP'].join(',') };
      query[idColumn] = 'in.(' + list + ')';
      try {
        myTaskSupabaseGet_(table, query, true).forEach(function(row) { into[row[idColumn]] = row; });
      } catch (error) {
        console.warn('Names not read: ' + error.message);
      }
    }
  };
  readNames('TD_Task', 'ID_Task', 'Task_Name', Object.keys(taskIds), names.task);
  readNames('TD_Project', 'ID_Project', 'Project_Name', Object.keys(projectIds), names.project);

  rows.sort(function(a, b) { return b.sortKey.localeCompare(a.sortKey); });

  return {
    success: true,
    date: date,
    today: today,
    adminLogReady: reads[2].ok,
    rows: rows.map(function(row) {
      const named = row.source === 'task' ? names.task[row.target] : row.source === 'project' ? names.project[row.target] : null;
      delete row.sortKey;
      row.targetRow = named || null;
      return row;
    })
  };

}
