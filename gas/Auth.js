// Auth.gs — ตรวจสอบบัญชี Google กับทะเบียนพนักงานใน Supabase

function normalizeMyTaskEmail_(value) {
  return String(value || '').trim().toLowerCase();
}

// defaultLanguage (optional): for a person whose MD_Staff.Language is empty (setting, SQL 010)
function resolveMyTaskUser_(email, rows, defaultLanguage) {
  const loginEmail = normalizeMyTaskEmail_(email);

  if (!loginEmail) {
    return { authenticated: false, code: 'EMAIL_UNAVAILABLE' };
  }

  const matches = rows.filter(function(row) {
    return normalizeMyTaskEmail_(row.Email) === loginEmail;
  });

  if (matches.length === 0) {
    return { authenticated: false, code: 'USER_NOT_FOUND' };
  }

  if (matches.length > 1) {
    return { authenticated: false, code: 'DUPLICATE_EMAIL' };
  }

  const staff = matches[0];
  const status = String(staff.Status || '').trim().toLowerCase();

  if (status !== 'available') {
    return { authenticated: false, code: 'USER_INACTIVE' };
  }

  const roles = new Map([
    ['owner', 'Owner'],
    ['admin', 'Admin'],
    ['non', 'Staff'],
    ['staff', 'Staff']
  ]);

  const authority = String(staff.Authority || '').trim().toLowerCase();
  const role = roles.get(authority);

  if (!role) {
    return { authenticated: false, code: 'INVALID_ROLE' };
  }

  const staffId = String(staff.ID_Staff || '').trim();

  if (!staffId) {
    return { authenticated: false, code: 'INVALID_STAFF_ID' };
  }

  const languageValue = String(staff.Language || '').trim().toLowerCase();
  let language = !languageValue && ['TH', 'EN', 'JP'].includes(defaultLanguage) ? defaultLanguage : 'TH';

  if (['ja', 'jp', 'japanese', '日本語'].includes(languageValue)) {
    language = 'JP';
  } else if (['en', 'english'].includes(languageValue)) {
    language = 'EN';
  }

  return {
    authenticated: true,
    code: 'AUTH_SUCCESS',
    user: {
      staffId: staffId,
      email: loginEmail,
      name: String(staff.NickName || '').trim() || loginEmail,
      role: role,
      language: language
    }
  };
}

// หน้าจอเรียกฟังก์ชันนี้ได้ โดยระบบอ่านอีเมลจาก Google เอง
function getMyTaskCurrentUser() {
  const email = normalizeMyTaskEmail_(Session.getActiveUser().getEmail());

  if (!email) {
    return { authenticated: false, code: 'EMAIL_UNAVAILABLE' };
  }

  // Speed: a successful check is remembered for AUTH_TTL seconds (Config.js).
  // The email always comes from Google's session, never from the cache.
  const ttl = Number(MYTASK_CONFIG.CACHE.AUTH_TTL) || 0;
  const cacheKey = myTaskAuthCacheKey_(email);

  if (ttl > 0) {
    const cached = myTaskCacheGet_(cacheKey);

    if (
      cached &&
      cached.authenticated === true &&
      cached.user &&
      cached.user.email === email
    ) {
      return cached;
    }
  }

  const rows = myTaskSupabaseGet_('MD_Staff', {
    select: 'ID_Staff,NickName,Email,Authority,Status,Language',
    Email: 'ilike.' + email
  }, true);

  const result = resolveMyTaskUser_(email, rows, myTaskAppSetting_('defaultLanguage'));

  // Only successful checks are remembered
  if (ttl > 0 && result.authenticated === true) {
    myTaskCachePut_(cacheKey, result, Math.min(ttl, 21600));
  }

  return result;
}

// Short, fixed-length cache key for one email
function myTaskAuthCacheKey_(email) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    normalizeMyTaskEmail_(email),
    Utilities.Charset.UTF_8
  );

  return 'AUTH:' + digest.map(function(byte) {
    return ('0' + (byte & 0xff).toString(16)).slice(-2);
  }).join('');
}

// The page sends the signed-in user with the HTML (Index.html),
// so the browser does not have to ask for it in a second call.
// Safe inside <script>: "<" and line separators are escaped.
function myTaskBootUserJson_() {
  try {
    return JSON.stringify(getMyTaskCurrentUser())
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  } catch (error) {
    console.warn('Sign-in not sent with the page: ' + error.message);
    return 'null';
  }
}

// ฟังก์ชันฝั่งเซิร์ฟเวอร์ใช้ตรวจสิทธิ์ก่อนอ่านหรือบันทึกงาน
// ผลลัพธ์ถูกเก็บไว้ตลอดการทำงาน 1 ครั้ง (execution)
// เพราะบัญชีผู้ใช้เปลี่ยนระหว่างการทำงานไม่ได้
// เรียกซ้ำได้โดยไม่ยิง Supabase เพิ่ม

var MYTASK_AUTH_CACHE_ = null;

function requireMyTaskUser_() {

  if (MYTASK_AUTH_CACHE_) {
    return MYTASK_AUTH_CACHE_;
  }

  const result = getMyTaskCurrentUser();

  if (!result.authenticated) {
    throw new Error('ACCESS_DENIED: ' + result.code);
  }

  MYTASK_AUTH_CACHE_ = result.user;

  return MYTASK_AUTH_CACHE_;
}

// ล้างแคชสิทธิ์ ใช้ใน benchmark ที่ต้องวัดเวลาตรวจสิทธิ์จริง

function myTaskResetAuthCache_() {
  MYTASK_AUTH_CACHE_ = null;

  // Also forget the remembered check, so the benchmark measures Supabase
  try {
    const email = normalizeMyTaskEmail_(Session.getActiveUser().getEmail());
    if (email) myTaskCacheRemove_(myTaskAuthCacheKey_(email));
  } catch (error) {
    console.warn('Auth cache not cleared: ' + error.message);
  }
}

function testMyTaskAuthentication() {

  requireMyTaskUser_();

  const staff = {
    ID_Staff: 'TEST001',
    Email: 'staff@example.com',
    NickName: 'Test',
    Authority: 'Non',
    Status: 'Available',
    Language: 'Thai'
  };

  const email = staff.Email;

  function check(label, actual, expected) {
    if (actual !== expected) {
      throw new Error('FAIL | ' + label + ' | ได้ค่า ' + actual);
    }
    Logger.log('PASS | ' + label);
  }

  Logger.log('--- ทดสอบกฎด้วยข้อมูลตัวอย่าง ---');

  ['Non', 'Admin', 'Owner'].forEach(function(authority) {
    const row = { ...staff, Authority: authority };
    const result = resolveMyTaskUser_(email, [row]);
    const expectedRole = authority === 'Non' ? 'Staff' : authority;

    check(authority + ' → ' + expectedRole,
      result.user && result.user.role, expectedRole);
  });

  check('เทียบอีเมลตัวพิมพ์ใหญ่และเล็ก',
    resolveMyTaskUser_(email.toUpperCase(), [staff]).code, 'AUTH_SUCCESS');
  check('อีเมลว่าง',
    resolveMyTaskUser_('', [staff]).code, 'EMAIL_UNAVAILABLE');
  check('ไม่มีอีเมลในทะเบียนพนักงาน',
    resolveMyTaskUser_(email, []).code, 'USER_NOT_FOUND');
  check('อีเมลซ้ำ',
    resolveMyTaskUser_(email, [staff, staff]).code, 'DUPLICATE_EMAIL');
  check('พนักงานลาออก',
    resolveMyTaskUser_(email, [{ ...staff, Status: 'Resigned' }]).code,
    'USER_INACTIVE');
  check('สิทธิ์ไม่รู้จัก',
    resolveMyTaskUser_(email, [{ ...staff, Authority: 'Unknown' }]).code,
    'INVALID_ROLE');

  Logger.log('--- ทดสอบบัญชี Google ที่กด Run กับ Supabase จริง ---');

  const result = getMyTaskCurrentUser();
  Logger.log('AUTH CODE: ' + result.code);
  check('บัญชี Google ปัจจุบันเข้าใช้งานได้', result.authenticated, true);

  Logger.log('ROLE: ' + result.user.role);
  Logger.log('LANGUAGE: ' + result.user.language);
  Logger.log('ALL AUTHENTICATION TESTS PASSED');
}