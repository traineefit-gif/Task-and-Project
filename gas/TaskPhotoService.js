/**
 * ==========================================
 * PICTURES ON A TASK (SQL 020)
 * ==========================================
 *
 * getMyTaskPhotos(taskId)            the pictures of one task (who can see the task)
 * addMyTaskPhoto(taskId, input)      input: { image, thumb } = "data:image/jpeg;base64,…",
 *                                    already made small by the page; at most 5 per task
 * deleteMyTaskPhoto(photoId)         the person who added it, Admin, Owner
 * myTaskPhotosOf_(taskIds)           for other services: { taskId: [picture] };
 *                                    the caller has already checked who may see the tasks
 *
 * The files are in the private Storage bucket "task-photos":
 *   <task id>/<photo id>.jpg  and a small one  <photo id>.s.jpg
 * The page gets links that work for one hour.
 * Before SQL 020: { success:false, error:'PHOTOS_NOT_INSTALLED' }.
 */

var MYTASK_TASK_PHOTO_BUCKET_ = 'task-photos';
var MYTASK_TASK_PHOTO_MAX_ = 5;
var MYTASK_TASK_PHOTO_BYTES_ = 1000 * 1024;
var MYTASK_TASK_THUMB_BYTES_ = 80 * 1024;
var MYTASK_TASK_PHOTO_LINK_SECONDS_ = 3600;

function myTaskStorageHeaders_() {
  const key = myTaskSupabaseConfig_().SUPABASE_SERVER_KEY;
  const headers = { apikey: key };
  // An older (JWT) service key must also be sent as the bearer token
  if (/^eyJ/.test(key)) headers.Authorization = 'Bearer ' + key;
  return headers;
}

function myTaskStorageUrl_(tail) {
  return myTaskSupabaseConfig_().SUPABASE_URL + '/storage/v1' + tail;
}

function myTaskSmallPath_(path) {
  return String(path).replace(/\.jpg$/, '.s.jpg');
}

// { path: link } for files of the bucket; a file that is not there gets no link
function myTaskPhotoLinks_(paths) {
  const links = {};
  if (!paths.length) return links;
  const response = UrlFetchApp.fetch(myTaskStorageUrl_('/object/sign/' + MYTASK_TASK_PHOTO_BUCKET_), {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ expiresIn: MYTASK_TASK_PHOTO_LINK_SECONDS_, paths: paths }),
    headers: myTaskStorageHeaders_(),
    muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) {
    throw new Error('Task photo links: ' + response.getResponseCode() + ' ' + String(response.getContentText()).slice(0, 200));
  }
  JSON.parse(response.getContentText()).forEach(function(row) {
    const signed = row && (row.signedURL || row.signedUrl);
    if (row && row.path && signed && !row.error) links[row.path] = myTaskStorageUrl_(signed);
  });
  return links;
}

// Rows of TD_TaskPhoto → { taskId: [{ id, url, thumb, by, date }] }
function myTaskPhotoViews_(rows) {
  const paths = [];
  rows.forEach(function(row) { paths.push(row.File_Path, myTaskSmallPath_(row.File_Path)); });
  const links = myTaskPhotoLinks_(paths);
  const views = {};
  rows.forEach(function(row) {
    const url = links[row.File_Path];
    if (!url) return;
    (views[row.ID_Task] = views[row.ID_Task] || []).push({
      id: row.ID_Photo,
      url: url,
      thumb: links[myTaskSmallPath_(row.File_Path)] || url,
      by: row.Created_By,
      date: row.Created_Date
    });
  });
  return views;
}

function myTaskPhotosOf_(taskIds) {
  const ids = taskIds.filter(function(id, index, all) { return id && all.indexOf(id) === index; });
  if (!ids.length) return {};
  try {
    let rows = [];
    for (let i = 0; i < ids.length; i += 100) {
      rows = rows.concat(myTaskSupabaseGet_('TD_TaskPhoto', {
        select: 'ID_Photo,ID_Task,File_Path,Created_By,Created_Date',
        ID_Task: 'in.(' + ids.slice(i, i + 100).map(function(id) { return '"' + String(id).replace(/["\\]/g, '\\$&') + '"'; }).join(',') + ')',
        order: 'Created_Date.asc',
        limit: 1000
      }, true));
    }
    return rows.length ? myTaskPhotoViews_(rows) : {};
  } catch (error) {
    // Before SQL 020, or Storage does not answer: the page works without pictures
    console.warn('Task photos not read: ' + error.message);
    return {};
  }
}

// The task, if this user may see it (a subtask also through its main task)
function myTaskPhotoTask_(user, taskId) {
  const id = String(taskId || '').trim();
  if (!id || id.length > 200) throw new Error('INVALID_TASK_ID');
  const columns = 'ID_Task,Parent_Task_ID,Person_In_Charge,Related_Person_In_Charge,Created_By';
  const task = myTaskFindRecord_(id, columns);
  if (!task) throw new Error('ACCESS_DENIED_OR_TASK_NOT_FOUND');
  if (myTaskCanReadTask_(user, task)) return task;
  const main = task.Parent_Task_ID ? myTaskFindRecord_(task.Parent_Task_ID, columns) : null;
  if (!main || !myTaskCanReadTask_(user, main)) throw new Error('ACCESS_DENIED_OR_TASK_NOT_FOUND');
  return task;
}

// Same rule as mytask_add_task_photo_v1 (the database decides; this only shows the button)
function myTaskPhotoCanAdd_(user, task) {
  if (myTaskCanAccessAll_(user) || myTaskMatchesPerson_(task.Person_In_Charge, user) || myTaskMatchesPerson_(task.Created_By, user)) return true;
  const main = task.Parent_Task_ID ? myTaskFindRecord_(task.Parent_Task_ID, 'ID_Task,Person_In_Charge') : null;
  return Boolean(main) && myTaskMatchesPerson_(main.Person_In_Charge, user);
}

function myTaskPhotoRpc_(name, payload) {
  try {
    return myTaskSupabaseRpc_(name, payload);
  } catch (error) {
    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) {
      return { success: false, error: 'PHOTOS_NOT_INSTALLED' };
    }
    throw error;
  }
}

function getMyTaskPhotos(taskId) {
  const user = requireMyTaskUser_();
  const task = myTaskPhotoTask_(user, taskId);
  let rows;
  try {
    rows = myTaskSupabaseGet_('TD_TaskPhoto', {
      select: 'ID_Photo,ID_Task,File_Path,Created_By,Created_Date',
      ID_Task: 'eq.' + task.ID_Task,
      order: 'Created_Date.asc',
      limit: 50
    }, true);
  } catch (error) {
    console.warn('Task photos not read: ' + error.message);
    return { success: false, error: 'PHOTOS_NOT_INSTALLED' };
  }
  const all = myTaskCanAccessAll_(user);
  const photos = (rows.length ? myTaskPhotoViews_(rows)[task.ID_Task] : null) || [];
  photos.forEach(function(photo) { photo.canDelete = all || String(photo.by) === String(user.staffId); });
  return {
    success: true,
    taskId: task.ID_Task,
    max: MYTASK_TASK_PHOTO_MAX_,
    canAdd: myTaskPhotoCanAdd_(user, task),
    photos: photos
  };
}

// "data:image/jpeg;base64,…" → bytes, or null (not a JPEG, or too big)
function myTaskPhotoBytes_(dataUrl, max) {
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+\/]+={0,2})$/.exec(String(dataUrl || ''));
  if (!match || match[1].length > max * 4 / 3 + 4) return null;
  const bytes = Utilities.base64Decode(match[1]);
  return bytes.length <= max && myTaskPhotoBytesType_(bytes) === 'jpg' ? bytes : null;
}

function addMyTaskPhoto(taskId, input) {

  const user = requireMyTaskUser_();
  const task = myTaskPhotoTask_(user, taskId);
  const image = myTaskPhotoBytes_(input && input.image, MYTASK_TASK_PHOTO_BYTES_);
  const thumb = myTaskPhotoBytes_(input && input.thumb, MYTASK_TASK_THUMB_BYTES_);
  if (!image || !thumb) return { success: false, error: 'INVALID_PHOTO' };

  const photoId = Utilities.getUuid();
  const path = String(task.ID_Task).replace(/[^A-Za-z0-9_-]/g, '_') + '/' + photoId + '.jpg';
  const payload = function(dryRun) {
    return {
      p_photo_id: photoId,
      p_task_id: task.ID_Task,
      p_path: path,
      p_bytes: image.length,
      p_actor: myTaskAdminActor_(user),
      p_dry_run: dryRun
    };
  };

  // Rights and the limit first, so no file is uploaded for nothing
  const check = myTaskPhotoRpc_('mytask_add_task_photo_v1', payload(true));
  if (!check || check.success !== true) return check;

  const responses = UrlFetchApp.fetchAll([[path, image], [myTaskSmallPath_(path), thumb]].map(function(file) {
    return {
      url: myTaskStorageUrl_('/object/' + MYTASK_TASK_PHOTO_BUCKET_ + '/' + file[0].split('/').map(encodeURIComponent).join('/')),
      method: 'post',
      contentType: 'image/jpeg',
      payload: file[1],
      headers: Object.assign({ 'cache-control': '3600' }, myTaskStorageHeaders_()),
      muteHttpExceptions: true
    };
  }));

  const failed = responses.filter(function(response) { return Math.floor(response.getResponseCode() / 100) !== 2; });
  if (failed.length) {
    console.warn('Task photo upload: ' + failed[0].getResponseCode() + ' ' + String(failed[0].getContentText()).slice(0, 200));
    myTaskRemovePhotoFiles_(path);
    return { success: false, error: 'PHOTO_UPLOAD_FAILED' };
  }

  let saved;
  try {
    saved = myTaskPhotoRpc_('mytask_add_task_photo_v1', payload(false));
  } catch (error) {
    myTaskRemovePhotoFiles_(path);
    throw error;
  }
  if (!saved || saved.success !== true) {
    myTaskRemovePhotoFiles_(path);
    return saved;
  }

  return getMyTaskPhotos(task.ID_Task);

}

// Best effort: a file left behind is private and used by nothing
function myTaskRemovePhotoFiles_(path) {
  try {
    const response = UrlFetchApp.fetch(myTaskStorageUrl_('/object/' + MYTASK_TASK_PHOTO_BUCKET_), {
      method: 'delete',
      contentType: 'application/json',
      payload: JSON.stringify({ prefixes: [path, myTaskSmallPath_(path)] }),
      headers: myTaskStorageHeaders_(),
      muteHttpExceptions: true
    });
    if (response.getResponseCode() !== 200) console.warn('Task photo files not removed: ' + response.getResponseCode());
  } catch (error) {
    console.warn('Task photo files not removed: ' + error.message);
  }
}

function deleteMyTaskPhoto(photoId) {

  const user = requireMyTaskUser_();
  const id = String(photoId || '').trim();
  if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) return { success: false, error: 'PHOTO_NOT_FOUND' };

  const result = myTaskPhotoRpc_('mytask_delete_task_photo_v1', { p_photo_id: id, p_actor: myTaskAdminActor_(user) });
  if (!result || result.success !== true) return result;

  myTaskRemovePhotoFiles_(result.path);
  return { success: true, photoId: id, taskId: result.taskId };

}
