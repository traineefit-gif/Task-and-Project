/**
 * MyTask V2
 * People Service · who works on each kanban card
 * Version: 1.0.0
 * Database: Supabase · MD_Staff ("Photo", "JobTitle") + TD_Task
 *          Photos are the AppSheet image files (MD_Staff_Images/…) in Google Drive.
 *
 * Photo, name and position of every person, and for the people this user
 * may see: how many tasks they still have open and what they are doing now.
 *   Owner / Admin : numbers and tasks in progress for everyone
 *   Staff         : only their own (other people: photo, name, position)
 */


// Open = not started, in progress, waiting ("On hold", S03, is not used any more)
var MYTASK_PEOPLE_OPEN_ = ['S01', 'S02', 'S05'];

// At most this many "in progress" task names per person in the answer
var MYTASK_PEOPLE_DOING_ = 5;


// ==========================================
// 1. PHOTO LINK
// ==========================================

// For a full https link (MD_Staff.Photo may also hold one).
// A Google Drive file link becomes its image link.
// Anything else (javascript:, data:, http:, spaces, quotes) is dropped.
function myTaskPhotoUrl_(value) {

  const url = String(value || '').trim();

  if (!url || url.length > 1000 || !/^https:\/\/[^\s"'<>\\]+$/i.test(url)) {
    return '';
  }

  const drive = url.match(
    /^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{10,})/i
  );

  if (drive) {
    return 'https://drive.google.com/thumbnail?id=' + drive[1] + '&sz=w200';
  }

  return url;

}


// ==========================================
// 2. PEOPLE API
// ==========================================

function getMyTaskPeople() {

  const user = requireMyTaskUser_();

  const manager = myTaskCanAccessAll_(user);

  const taskQuery = {
    select: [
      'ID_Task',
      'Parent_Task_ID',
      'Task_Name',
      'Task_Name_TrTH',
      'Task_Name_TrEN',
      'Task_Name_TrJP',
      'Person_In_Charge',
      'ID_Status'
    ].join(','),
    ID_Status: 'in.(' + MYTASK_PEOPLE_OPEN_.join(',') + ')',
    order: 'ID_Task.asc'
  };

  // Staff: only tasks that may be theirs (checked exactly below)
  const taskQueries = manager
    ? [taskQuery]
    : [
        Object.assign({}, taskQuery, { Person_In_Charge: 'ilike.*' + user.email + '*' }),
        Object.assign({}, taskQuery, { Person_In_Charge: 'ilike.*' + user.staffId + '*' })
      ];

  const staffColumns = 'ID_Staff,NickName,Email,Status,Photo,JobTitle';

  // Speed: staff list and first page of tasks are read at the same time
  const reads = myTaskSupabaseParallel_(
    [{ table: 'MD_Staff', query: { select: staffColumns, order: 'ID_Staff.asc' } }]
      .concat(taskQueries.map(function(query) {
        return { table: 'TD_Task', query: myTaskProjectFirstPage_(query) };
      }))
  );

  // If Photo / JobTitle cannot be read, people still show by name
  let staffRows;
  let photosReady = true;

  if (reads[0].ok) {
    staffRows = reads[0].value;
  } else {
    // A missing JobTitle must not suppress a valid Photo column.
    try {
      staffRows = myTaskSupabaseGet_('MD_Staff',
        { select: 'ID_Staff,NickName,Email,Status,Photo', order: 'ID_Staff.asc' }, true);
    } catch (error) {
      photosReady = false;
      try {
        staffRows = myTaskSupabaseGet_('MD_Staff',
          { select: 'ID_Staff,NickName,Email,Status,JobTitle', order: 'ID_Staff.asc' }, true);
      } catch (ignore) {
        staffRows = myTaskSupabaseGet_('MD_Staff',
          { select: 'ID_Staff,NickName,Email,Status', order: 'ID_Staff.asc' }, true);
      }
    }
  }

  // Open tasks (more pages only if needed), each task once
  const seen = {};
  const tasks = [];

  taskQueries.forEach(function(query, index) {

    myTaskProjectPaged_(
      'TD_Task',
      query,
      function(task) {
        return Boolean(String(task.ID_Task || '').trim()) &&
          MYTASK_PEOPLE_OPEN_.includes(task.ID_Status) &&
          // Main tasks only, as on the board (subtasks of a cancelled task stay open in the data)
          !String(task.Parent_Task_ID || '').trim() &&
          (manager || myTaskMatchesPerson_(task.Person_In_Charge, user));
      },
      myTaskParallelValue_(reads[index + 1])
    ).forEach(function(task) {
      if (!seen[task.ID_Task]) {
        seen[task.ID_Task] = true;
        tasks.push(task);
      }
    });

  });

  // People, found by email (any case) or staff id (exact), like the permissions
  const people = [];
  const byEmail = Object.create(null);
  const byStaffId = Object.create(null);

  staffRows.forEach(function(row) {

    const email = normalizeMyTaskEmail_(row.Email);
    const staffId = String(row.ID_Staff || '').trim();

    if (!email && !staffId) return;

    const photo = String(row.Photo || '').trim();

    const person = {
      staffId: staffId,
      email: email,
      name: String(row.NickName || '').trim(),
      nickname: String(row.NickName || '').trim(),
      position: String(row.JobTitle || '').trim().slice(0, 100),
      // A full https link is used as it is
      photoUrl: myTaskPhotoUrl_(photo),
      // An AppSheet file (MD_Staff_Images/…) is fetched later: getMyTaskStaffPhotos
      photoKey: staffId && myTaskAppSheetPhoto_(photo) ? myTaskPhotoKey_(staffId, photo) : '',
      available: String(row.Status || '').trim().toLowerCase() === 'available'
    };

    // Numbers only for people this user may see
    const self = (email && email === normalizeMyTaskEmail_(user.email)) ||
      (staffId && staffId === String(user.staffId).trim());

    if (manager || self) {
      person.stats = { openCount: 0, doingCount: 0, doing: [] };
    }

    people.push(person);

    if (email && !byEmail[email]) byEmail[email] = person;
    if (staffId && !byStaffId[staffId]) byStaffId[staffId] = person;

  });

  tasks.forEach(function(task) {

    const counted = [];

    String(task.Person_In_Charge || '').split(',').forEach(function(item) {

      const value = item.trim();

      if (!value) return;

      const person = byEmail[value.toLowerCase()] || byStaffId[value];

      // Each person once per task, and only people with numbers
      if (!person || !person.stats || counted.includes(person)) return;

      counted.push(person);

      person.stats.openCount++;

      if (task.ID_Status === 'S02') {

        person.stats.doingCount++;

        if (person.stats.doing.length < MYTASK_PEOPLE_DOING_) {
          person.stats.doing.push({
            ID_Task: task.ID_Task,
            Task_Name: task.Task_Name,
            Task_Name_TrTH: task.Task_Name_TrTH || null,
            Task_Name_TrEN: task.Task_Name_TrEN || null,
            Task_Name_TrJP: task.Task_Name_TrJP || null
          });
        }

      }

    });

  });

  return {
    success: true,
    role: user.role,
    photosReady: photosReady,
    people: people
  };

}


// ==========================================
// 3. PHOTOS FROM APPSHEET (Google Drive)
// ==========================================

// MD_Staff.Photo holds an AppSheet file path such as
//   MD_Staff_Images/miya@fitthai.net.Photo.082135.jpg
// The web app runs as the account that deployed it, so that account must be
// able to open the folder MD_Staff_Images in Google Drive.

var MYTASK_PHOTO_TTL_ = 21600;      // a found photo is kept 6 hours
var MYTASK_PHOTO_MISS_TTL_ = 1800;  // "not found" is kept 30 minutes
var MYTASK_PHOTO_BUDGET_MS_ = 20000;

function myTaskAppSheetPhoto_(value) {
  const path = String(value || '').trim();
  if (!path || path.length > 500 || /^[a-z][a-z0-9+.-]*:/i.test(path)) return null;
  const name = path.split('/').pop();
  if (!name || /["'\\]/.test(path)) return null;
  return { path: path, folder: path.indexOf('/') > 0 ? path.slice(0, path.lastIndexOf('/')) : '', name: name };
}

function myTaskShortHash_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8)
    .slice(0, 6)
    .map(function(byte) { return ('0' + (byte & 0xff).toString(16)).slice(-2); })
    .join('');
}

// staff id + a short fingerprint of the path: a new photo gets a new key
function myTaskPhotoKey_(staffId, path) {
  return staffId + ':' + myTaskShortHash_(path);
}

// Small pictures for the given keys (from getMyTaskPeople).
// Only files named in MD_Staff.Photo are ever read; the page cannot ask for others.
// Answer: { photos: { key: "data:image/…" | null }, remaining: [keys not done yet] }
function getMyTaskStaffPhotos(photoKeys) {

  requireMyTaskUser_();

  if (!Array.isArray(photoKeys) || photoKeys.length > 30) {
    throw new Error('INVALID_PHOTO_KEYS');
  }

  const wanted = {};

  photoKeys.forEach(function(key) {
    const match = String(key || '').match(/^([A-Za-z0-9._-]{1,50}):([0-9a-f]{12})$/);
    if (match) wanted[key] = match[1];
  });

  const keys = Object.keys(wanted);

  if (!keys.length) {
    return { success: true, photos: {}, remaining: [] };
  }

  const staffIds = keys.map(function(key) { return wanted[key]; })
    .filter(function(id, index, all) { return all.indexOf(id) === index; });

  const rows = myTaskSupabaseGet_('MD_Staff', {
    select: 'ID_Staff,Photo',
    ID_Staff: 'in.(' + staffIds.join(',') + ')'
  }, true);

  const pathOf = {};
  rows.forEach(function(row) { pathOf[String(row.ID_Staff || '').trim()] = String(row.Photo || '').trim(); });

  const cache = CacheService.getScriptCache();
  const photos = {};
  const pending = [];

  keys.forEach(function(key) {

    const path = pathOf[wanted[key]];
    const file = myTaskAppSheetPhoto_(path);

    // The photo changed or was removed since the page got the key
    if (!file || myTaskPhotoKey_(wanted[key], path) !== key) {
      photos[key] = null;
      return;
    }

    const cacheKey = 'MYTASK_V2:V3:PHOTO:' + key;
    const cached = cache.get(cacheKey);

    if (cached !== null) {
      photos[key] = cached === '-' ? null : cached;
    } else {
      pending.push({ key: key, file: file, cacheKey: cacheKey });
    }

  });

  const started = Date.now();
  const remaining = [];

  // Supabase Storage first (works on Next.js / Vercel and in Apps Script).
  // What is not in the bucket goes on to the ways below.
  const notInStorage = myTaskStoragePhotos_(pending, photos);
  pending.length = 0;
  Array.prototype.push.apply(pending, notInStorage);

  // Next.js: DriveApp is unavailable; use the server's restricted Drive integration.
  // Each photo path has already been checked against the current MD_Staff record.
  if (typeof MyTaskDrivePhotos !== 'undefined') {
    const group = pending.slice(0, 5);
    const paths = group.map(function(item) { return item.file.path; });
    pending.slice(5).forEach(function(item) { remaining.push(item.key); });
    if (!group.length) return { success: true, photos: photos, remaining: remaining, photoStatus: 'OK' };
    const result = MyTaskDrivePhotos.get(paths);
    group.forEach(function(item) {
      const dataUrl = result.photos[item.file.path] || null;
      photos[item.key] = dataUrl;
      if (dataUrl && dataUrl.length <= 95000) {
        try { cache.put(item.cacheKey, dataUrl, MYTASK_PHOTO_TTL_); } catch (ignore) {}
      }
    });
    return { success: true, photos: photos, remaining: remaining, photoStatus: result.status || 'OK' };
  }

  // Find the files by name, 10 names per Drive search
  for (let i = 0; i < pending.length; i += 10) {

    const group = pending.slice(i, i + 10);

    if (Date.now() - started > MYTASK_PHOTO_BUDGET_MS_) {
      group.forEach(function(item) { remaining.push(item.key); });
      continue;
    }

    const found = {};

    try {

      const query = '(' + group.map(function(item) {
        return "title = '" + item.file.name.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
      }).join(' or ') + ') and trashed = false';

      const files = DriveApp.searchFiles(query);

      while (files.hasNext()) {

        const driveFile = files.next();
        const name = driveFile.getName();

        group.forEach(function(item) {
          if (item.file.name !== name || found[item.key]) return;
          if (!item.file.folder || myTaskInFolder_(driveFile, item.file.folder.split('/').pop())) {
            found[item.key] = driveFile;
          }
        });

      }

    } catch (error) {
      // No Drive access (the deploying account cannot open the folder): letters stay
      console.warn('Staff photos not readable: ' + error.message);
    }

    group.forEach(function(item) {

      if (Date.now() - started > MYTASK_PHOTO_BUDGET_MS_) {
        remaining.push(item.key);
        return;
      }

      const dataUrl = found[item.key] ? myTaskPhotoData_(found[item.key]) : null;

      photos[item.key] = dataUrl;

      try {
        if (dataUrl && dataUrl.length <= 95000) {
          cache.put(item.cacheKey, dataUrl, MYTASK_PHOTO_TTL_);
        } else if (!dataUrl) {
          cache.put(item.cacheKey, '-', MYTASK_PHOTO_MISS_TTL_);
        }
      } catch (error) {
        console.warn('Photo not cached: ' + error.message);
      }

    });

  }

  return { success: true, photos: photos, remaining: remaining };

}

// Staff photos in Supabase Storage: bucket "staff-photos", each file at the same path
// as its MD_Staff.Photo value (e.g. MD_Staff_Images/L000039.Photo.123.jpg).
// Supabase makes them small (96 px) on the way out, so a phone photo of a few MB
// comes back as a few KB. All the photos are asked for at the same time.
var MYTASK_PHOTO_BUCKET_ = 'staff-photos';
var MYTASK_PHOTO_PX_ = 96;

// Sets photos[key] (and the cache) for the files found there.
// Returns the items that are not in the bucket, or all of them if it could not be asked.
function myTaskStoragePhotos_(items, photos) {

  if (!items.length) return items;

  const config = myTaskSupabaseConfig_();
  const serverKey = config.SUPABASE_SERVER_KEY;
  if (!config.SUPABASE_URL || !serverKey) return items;

  const headers = { apikey: serverKey };
  // An older (JWT) service key must also be sent as the bearer token
  if (/^eyJ/.test(serverKey)) headers.Authorization = 'Bearer ' + serverKey;

  const requests = items.map(function(item) {
    const path = item.file.path.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
    return {
      url: config.SUPABASE_URL + '/storage/v1/render/image/authenticated/' + MYTASK_PHOTO_BUCKET_ + '/' + path +
        '?width=' + MYTASK_PHOTO_PX_ + '&height=' + MYTASK_PHOTO_PX_ + '&resize=cover&quality=80',
      method: 'get',
      headers: headers,
      muteHttpExceptions: true
    };
  });

  let responses;

  try {
    responses = UrlFetchApp.fetchAll(requests);
  } catch (error) {
    console.warn('Staff photos not read from Storage: ' + error.message);
    return items;
  }

  const cache = CacheService.getScriptCache();
  const left = [];

  items.forEach(function(item, index) {

    const response = responses[index];
    const responseHeaders = response.getHeaders() || {};
    const type = String(responseHeaders['Content-Type'] || responseHeaders['content-type'] || '')
      .split(';')[0].trim().toLowerCase();

    // 400 / 404: not in the bucket
    if (response.getResponseCode() !== 200 || !/^image\/(png|jpe?g|gif|webp)$/.test(type)) {
      left.push(item);
      return;
    }

    const dataUrl = 'data:' + type + ';base64,' + Utilities.base64Encode(response.getContent());

    photos[item.key] = dataUrl;

    try {
      if (dataUrl.length <= 95000) cache.put(item.cacheKey, dataUrl, MYTASK_PHOTO_TTL_);
    } catch (error) {
      console.warn('Photo not cached: ' + error.message);
    }

  });

  return left;

}

function myTaskInFolder_(driveFile, folderName) {
  const parents = driveFile.getParents();
  while (parents.hasNext()) {
    if (parents.next().getName() === folderName) return true;
  }
  return false;
}

// Drive's small preview of the image (about 220 px), or the image itself if small
function myTaskPhotoData_(driveFile) {
  try {
    let blob = driveFile.getThumbnail();
    if (!blob && driveFile.getSize() <= 70000) blob = driveFile.getBlob();
    if (!blob) return null;
    const type = String(blob.getContentType() || 'image/png');
    if (!/^image\/(png|jpe?g|gif|webp)$/i.test(type)) return null;
    return 'data:' + type + ';base64,' + Utilities.base64Encode(blob.getBytes());
  } catch (error) {
    console.warn('Photo not read: ' + error.message);
    return null;
  }
}


// ==========================================
// 4. TEST
// ==========================================

function testMyTaskPeopleService() {

  const user = requireMyTaskUser_();

  let passed = 0;
  let failed = 0;

  function check(label, condition) {
    if (condition) {
      passed++;
      Logger.log('PASS | ' + label);
    } else {
      failed++;
      Logger.log('FAIL | ' + label);
    }
  }

  Logger.log('================================');
  Logger.log('MYTASK V2 PEOPLE TEST');
  Logger.log('MODE: READ ONLY');
  Logger.log('================================');

  check('Photo: https kept', myTaskPhotoUrl_('https://example.com/a.jpg') === 'https://example.com/a.jpg');
  check('Photo: Drive link → image link',
    myTaskPhotoUrl_('https://drive.google.com/file/d/1AbCdEfGhIjK_lmnop/view?usp=sharing') ===
    'https://drive.google.com/thumbnail?id=1AbCdEfGhIjK_lmnop&sz=w200');
  check('Photo: http dropped', myTaskPhotoUrl_('http://example.com/a.jpg') === '');
  check('Photo: javascript dropped', myTaskPhotoUrl_('javascript:alert(1)') === '');
  check('Photo: quote dropped', myTaskPhotoUrl_('https://x.com/a.jpg" onerror="x') === '');

  const result = getMyTaskPeople();

  check('API answers', result.success === true && Array.isArray(result.people));
  check('Photo / JobTitle columns readable', result.photosReady === true);

  const me = result.people.filter(function(person) {
    return person.email === normalizeMyTaskEmail_(user.email);
  })[0];

  check('Signed-in user is in the list', Boolean(me));
  check('Own numbers are there', Boolean(me && me.stats && me.stats.openCount >= 0));

  if (!myTaskCanAccessAll_(user)) {
    check(
      'Staff: no numbers for other people',
      result.people.every(function(person) { return person === me || !person.stats; })
    );
  }

  // Photos: can this account open the AppSheet images in Google Drive?
  const keys = result.people
    .map(function(person) { return person.photoKey; })
    .filter(Boolean)
    .slice(0, 5);

  if (keys.length) {

    const photos = getMyTaskStaffPhotos(keys).photos;
    const found = keys.filter(function(key) { return photos[key]; }).length;

    Logger.log('PHOTOS FOUND: ' + found + ' of ' + keys.length + ' tried');

    check(
      'Photos readable from Google Drive (else share the folder MD_Staff_Images with this account)',
      found > 0
    );

  } else {

    Logger.log('SKIP | nobody has an AppSheet photo in MD_Staff.Photo');

  }

  Logger.log('PEOPLE: ' + result.people.length + ' · MY OPEN TASKS: ' + (me && me.stats ? me.stats.openCount : '-'));
  Logger.log('================================');
  Logger.log('PASSED: ' + passed);
  Logger.log('FAILED: ' + failed);

  if (failed > 0) {
    throw new Error('PEOPLE TEST FAILED');
  }

  Logger.log('ALL PEOPLE TESTS PASSED');
  Logger.log('================================');

}
