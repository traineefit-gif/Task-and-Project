/**
 * MyTask V2
 * Permission Service
 * Version: 1.0.0
 * Database: Supabase
 */


// ==========================================
// 1. VALIDATE USER ROLE
// ==========================================

function myTaskHasRole_(user) {

  return Boolean(
    user &&
    String(user.staffId || '').trim() &&
    String(user.email || '').trim() &&
    ['Owner', 'Admin', 'Staff'].includes(user.role)
  );

}


// ==========================================
// 2. ALL DATA PERMISSION
// ==========================================

function myTaskCanAccessAll_(user) {

  return myTaskHasRole_(user) &&
    ['Owner', 'Admin'].includes(user.role);

}


// ==========================================
// 3. CHECK STAFF MEMBERSHIP
// ==========================================

function myTaskMatchesPerson_(value, user) {

  if (!myTaskHasRole_(user)) {
    return false;
  }

  const email = String(user.email)
    .trim()
    .toLowerCase();

  const staffId = String(user.staffId).trim();

  return String(value || '')
    .split(',')
    .some(function(item) {

      const person = item.trim();

      return person !== '' &&
        (
          person.toLowerCase() === email ||
          person === staffId
        );

    });

}


// ==========================================
// 4. RECORD ACCESS PERMISSION
// ==========================================

function myTaskCanReadRecord_(user, record, idField) {

  if (
    !myTaskHasRole_(user) ||
    !record ||
    !String(record[idField] || '').trim()
  ) {
    return false;
  }

  return myTaskCanAccessAll_(user) ||

    myTaskMatchesPerson_(
      record.Person_In_Charge,
      user
    ) ||

    myTaskMatchesPerson_(
      record.Related_Person_In_Charge,
      user
    );

}


// ==========================================
// 5. TASK READ PERMISSION
// ==========================================

function myTaskCanReadTask_(user, task) {

  return myTaskCanReadRecord_(
    user,
    task,
    'ID_Task'
  );

}


// ==========================================
// 6. PROJECT READ PERMISSION
// ==========================================

function myTaskCanReadProject_(user, project) {

  return myTaskCanReadRecord_(
    user,
    project,
    'ID_Project'
  );

}


// Every signed-in account sees every project and may choose it for a task.
// Changing a project stays with myTaskCanManageProject_.
function myTaskCanViewProject_(user, project) {

  return Boolean(
    myTaskHasRole_(user) &&
    project &&
    String(project.ID_Project || '').trim()
  );

}


// ==========================================
// 7. PROJECT MANAGEMENT PERMISSION
// ==========================================

function myTaskCanManageProject_(user) {

  return myTaskCanAccessAll_(user);

}


// ==========================================
// 8. TEST PERMISSION SERVICE
// ==========================================

function testMyTaskPermission() {

  requireMyTaskUser_();

  const staff = {
    staffId: 'TEST01',
    email: 'staff@example.com',
    role: 'Staff'
  };

  const admin = {
    ...staff,
    role: 'Admin'
  };

  const owner = {
    ...staff,
    role: 'Owner'
  };

  const invalid = {
    ...staff,
    role: 'Unknown'
  };

  const task = {
    ID_Task: 'T01',
    Person_In_Charge: 'other@example.com',
    Related_Person_In_Charge: ''
  };

  const project = {
    ID_Project: 'P01',
    Person_In_Charge: 'other@example.com',
    Related_Person_In_Charge: ''
  };

  Logger.log('================================');
  Logger.log('MYTASK V2 PERMISSION TEST');
  Logger.log('MODE: READ ONLY');
  Logger.log('================================');

  const tests = [

    [
      'Staff อ่านงานของตนเอง',
      myTaskCanReadTask_(staff, {
        ...task,
        Person_In_Charge: staff.email
      })
    ],

    [
      'Staff อ่านงานที่มีผู้รับผิดชอบหลายคน',
      myTaskCanReadTask_(staff, {
        ...task,
        Person_In_Charge:
          'other@example.com, STAFF@EXAMPLE.COM'
      })
    ],

    [
      'Staff อ่านงานที่เกี่ยวข้อง',
      myTaskCanReadTask_(staff, {
        ...task,
        Related_Person_In_Charge: staff.email
      })
    ],

    [
      'รองรับรหัสพนักงาน',
      myTaskCanReadTask_(staff, {
        ...task,
        Person_In_Charge: staff.staffId
      })
    ],

    [
      'ปฏิเสธงานคนอื่น',
      !myTaskCanReadTask_(staff, task)
    ],

    [
      'ปฏิเสธอีเมลที่คล้ายกัน',
      !myTaskCanReadTask_(staff, {
        ...task,
        Person_In_Charge: 'xstaff@example.com'
      })
    ],

    [
      'Admin อ่านงานทั้งหมด',
      myTaskCanReadTask_(admin, task)
    ],

    [
      'Owner อ่านงานทั้งหมด',
      myTaskCanReadTask_(owner, task)
    ],

    [
      'ไม่อ่านแถว ID ว่าง',
      !myTaskCanReadTask_(admin, {
        ...task,
        ID_Task: ''
      })
    ],

    [
      'ปฏิเสธสิทธิ์ไม่รู้จัก',
      !myTaskCanReadTask_(invalid, {
        ...task,
        Person_In_Charge: staff.email
      })
    ],

    [
      'Staff อ่านโปรเจกต์ที่เกี่ยวข้อง',
      myTaskCanReadProject_(staff, {
        ...project,
        Related_Person_In_Charge: staff.email
      })
    ],

    [
      'Staff ไม่อ่านโปรเจกต์คนอื่น',
      !myTaskCanReadProject_(staff, project)
    ],

    [
      'Staff จัดการโปรเจกต์ไม่ได้',
      !myTaskCanManageProject_(staff)
    ],

    [
      'Admin จัดการโปรเจกต์ได้',
      myTaskCanManageProject_(admin)
    ],

    [
      'Owner จัดการโปรเจกต์ได้',
      myTaskCanManageProject_(owner)
    ]

  ];

  let passed = 0;

  tests.forEach(function(test) {

    if (test[1]) {
      passed++;
    }

    Logger.log(
      (test[1] ? 'PASS' : 'FAIL') +
      ' | ' + test[0]
    );

  });

  Logger.log('================================');
  Logger.log('PERMISSION TEST COMPLETED');
  Logger.log('PASSED: ' + passed);
  Logger.log('FAILED: ' + (tests.length - passed));

  if (passed !== tests.length) {
    throw new Error('PERMISSION TEST FAILED');
  }

  Logger.log('ALL PERMISSION TESTS PASSED');
  Logger.log('================================');

}