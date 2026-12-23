/**
 * ==========================================
 * DAILY EMAIL ALERTS (SQL 015)
 * ==========================================
 *
 * Each working day at about 08:00 (Bangkok) the Apps Script project
 * "Task and Project - Email Alerts" asks the web app (/api/notify, protected
 * by NOTIFY_SECRET) for today's emails, sends them with MailApp, then tells
 * the web app which were sent. This file builds those emails.
 *
 * One email per person, for main tasks only (no subtasks), statuses
 * Not started / In progress / Waiting:
 *   over       past its due date
 *   today      due today
 *   waitOver   Waiting, and its waiting time (SQL 014) has passed
 *   lateStart  Not started, and its start date has passed
 *   orphan     every person in charge has left (not "available" in MD_Staff):
 *              sent to its related people instead, or to Admin / Owner when it
 *              has none, so a new person in charge is chosen
 *
 * Repeats (per task and person): sent the first day, then not for 2 days,
 * then every day from the 3rd day on. Starts again when the task leaves that
 * state, or its due date / start date / waiting time changes (the alert key).
 *
 * myTaskNotifyDigest_({ appUrl, force })
 *   -> { success, date, weekend, messages:[{ to, name, language, subject, html, text, ack:[...] }], counts }
 * myTaskNotifyMark_(date, ack)   after sending: records what was sent
 */

var MYTASK_NOTIFY_OPEN_ = ['S01', 'S02', 'S05'];
var MYTASK_NOTIFY_GAP_DAYS_ = 3;          // first day, then again from the 3rd day
var MYTASK_NOTIFY_APP_URL_ = 'https://task-and-project.vercel.app';

var MYTASK_NOTIFY_TEXT_ = {
  subject:      ['[Task & Project] งานที่ต้องดูวันนี้ {n} งาน · {d}', '[Task & Project] {n} task(s) to check today · {d}', '[Task & Project] 本日確認するタスク {n}件・{d}'],
  hello:        ['สวัสดีครับ คุณ {name}', 'Hello {name}', '{name}さん'],
  intro:        ['วันนี้มีงานของคุณที่ต้องดู <b>{n} งาน</b>', 'You have <b>{n} task(s)</b> to check today', '本日確認が必要なタスクが<b>{n}件</b>あります'],
  over:         ['เลยกำหนด', 'Overdue', '期限切れ'],
  today:        ['ครบกำหนดวันนี้', 'Due today', '本日期限'],
  waitOver:     ['รอเกินเวลาที่ตั้งไว้', 'Waiting longer than planned', '待ち期間超過'],
  lateStart:    ['เริ่มช้า', 'Not started yet', '開始遅れ'],
  orphan:       ['งานที่ต้องหาผู้รับผิดชอบใหม่', 'Tasks that need a new person in charge', '新しい担当者が必要なタスク'],
  orphanIntro:  ['งานเหล่านี้ผู้รับผิดชอบหลัก<b>ไม่ได้อยู่ในระบบแล้ว</b> (ออกจากบริษัท)', 'The person in charge of these tasks <b>has left</b>', 'これらのタスクの担当者は<b>退職済み</b>です'],
  orphanAsk:    ['กรุณาแจ้งแอดมินหรือหัวหน้าเพื่อเปลี่ยนผู้รับผิดชอบ', 'Please ask an admin or the owner to choose a new person in charge', '管理者または責任者に担当者の変更を依頼してください'],
  orphanAdmin:  ['กรุณาเลือกผู้รับผิดชอบหลักคนใหม่', 'Please choose a new person in charge', '新しい担当者を選んでください'],
  duePrefix:    ['กำหนดส่ง {d}', 'Due {d}', '期限 {d}'],
  dueToday:     ['กำหนดส่ง {d} (วันนี้)', 'Due {d} (today)', '期限 {d}（本日）'],
  noDue:        ['ไม่มีกำหนดส่ง', 'No due date', '期限なし'],
  project:      ['โปรเจกต์: {p}', 'Project: {p}', 'プロジェクト：{p}'],
  daysLate:     ['เลย {n} วัน', '{n} day(s) late', '{n}日超過'],
  waitDays:     ['เกิน {n} วัน', '{n} day(s) over', '{n}日超過'],
  waitLine:     ['{r} · รอถึง {d} · ถ้ายังต้องรอ กด “ขยายเวลารอ” ในงาน', '{r} · waiting until {d} · if it must wait longer, use “Extend waiting” in the task', '{r}・{d}まで待ち・延長する場合はタスクの「待ち期間を延長」から'],
  startLine:    ['ถึงวันเริ่ม {d} แล้ว แต่ยัง “ยังไม่เริ่ม”', 'Start date {d} has passed, still “Not started”', '開始日 {d} を過ぎても「未着手」のままです'],
  formerLine:   ['ผู้รับผิดชอบเดิม: {p}', 'Previous person in charge: {p}', '前の担当者：{p}'],
  stateOver:    ['เลย {n} วัน', '{n} day(s) late', '{n}日超過'],
  stateToday:   ['ครบกำหนดวันนี้', 'Due today', '本日期限'],
  openTask:     ['เปิดงาน ›', 'Open task ›', 'タスクを開く ›'],
  chooseNew:    ['เลือกผู้รับผิดชอบใหม่ ›', 'Choose a new person ›', '担当者を選ぶ ›'],
  openApp:      ['เปิด Task & Project', 'Open Task & Project', 'Task & Project を開く'],
  footer:       ['อีเมลนี้ส่งอัตโนมัติทุกวันทำการ 08:00 น. เฉพาะงานหลักที่คุณเป็นผู้รับผิดชอบ (ไม่รวมงานย่อย) · งานเดิมจะเตือนวันแรก เว้น 2 วัน แล้วเตือนทุกวัน · ไม่ต้องตอบกลับอีเมลนี้',
                 'Sent automatically every working day at 08:00 for main tasks you are in charge of (not subtasks) · a task is shown the first day, then again from the 3rd day, every day · please do not reply',
                 '平日8:00に自動送信（担当のメインタスクのみ、サブタスクを除く）・初日に通知し、3日目から毎日再通知します・返信不要です'],
  weekdays:     [['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'], ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], ['日', '月', '火', '水', '木', '金', '土']],
  months:       [['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'],
                 ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], null]
};

var MYTASK_NOTIFY_KINDS_ = [
  { kind: 'over',      color: '#d64545', badge: '#fdeceb' },
  { kind: 'today',     color: '#c2410c', badge: '#fff1de' },
  { kind: 'waitOver',  color: '#b45309', badge: '#fff1de' },
  { kind: 'lateStart', color: '#636366', badge: '#f2f2f7' },
  { kind: 'orphan',    color: '#6d28d9', badge: '#f1ecfe' }
];


// ---------- small helpers ----------

// MD_Staff.Language: 'TH' / 'EN' / 'JP' (also 'th', 'en', 'ja')
function myTaskNotifyLang_(value) {
  const code = String(value || '').trim().toUpperCase();
  return code === 'EN' ? 1 : code === 'JP' || code === 'JA' ? 2 : 0;
}

function myTaskNotifyT_(lang, key, values) {
  let text = (MYTASK_NOTIFY_TEXT_[key] || [''])[lang] || MYTASK_NOTIFY_TEXT_[key][0];
  Object.keys(values || {}).forEach(function(name) {
    text = text.split('{' + name + '}').join(String(values[name]));
  });
  return text;
}

function myTaskNotifyEsc_(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// "2026-12-05", "2026/12/05 00:00:00", "05/12/2569" -> "2026-12-05"
function myTaskNotifyDay_(value) {
  const text = String(value == null ? '' : value).trim().split(/[ T]/)[0];
  return text ? myTaskDashboardDate_(text) : null;
}

function myTaskNotifyDays_(from, to) {
  return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
}

// "จ. 21 ธ.ค. 2026" / "Mon 21 Dec 2026" / "2026年12月21日（月）"
function myTaskNotifyDateText_(date, lang) {
  const value = new Date(date + 'T00:00:00Z');
  const weekday = MYTASK_NOTIFY_TEXT_.weekdays[lang][value.getUTCDay()];
  if (lang === 2) return value.getUTCFullYear() + '年' + (value.getUTCMonth() + 1) + '月' + value.getUTCDate() + '日（' + weekday + '）';
  return weekday + ' ' + value.getUTCDate() + ' ' + MYTASK_NOTIFY_TEXT_.months[lang][value.getUTCMonth()] + ' ' + value.getUTCFullYear();
}

function myTaskNotifyPeople_(value) {
  return String(value || '').split(/[,;\n]/).map(function(item) { return item.trim(); }).filter(Boolean);
}

function myTaskNotifyName_(row, field, lang) {
  const suffix = ['TrTH', 'TrEN', 'TrJP'][lang];
  return String((row && (row[field + '_' + suffix] || row[field])) || '').trim();
}


// ---------- what each open main task needs today ----------

// over > today > waitOver > lateStart; null when nothing to say
function myTaskNotifyKind_(task, today) {
  const due = myTaskNotifyDay_(task.Due_Date);
  if (due && due < today) return { kind: 'over', key: 'due:' + due, days: myTaskNotifyDays_(due, today), due: due };
  if (due && due === today) return { kind: 'today', key: 'due:' + due, days: 0, due: due };
  if (task.ID_Status === 'S05') {
    const until = myTaskNotifyDay_(task.Waiting_Until);
    if (until && until < today) return { kind: 'waitOver', key: 'wait:' + until, days: myTaskNotifyDays_(until, today), until: until, due: due };
  }
  if (task.ID_Status === 'S01') {
    const start = myTaskNotifyDay_(task.Start_Date);
    if (start && start < today) return { kind: 'lateStart', key: 'start:' + start, days: myTaskNotifyDays_(start, today), start: start, due: due };
  }
  return null;
}

// First day, then nothing for 2 days, then every day; never twice on one day
function myTaskNotifyDue_(log, today) {
  if (!log) return true;
  const last = myTaskNotifyDay_(log.Last_Date);
  const first = myTaskNotifyDay_(log.First_Date);
  if (last && last >= today) return false;
  if (!first) return true;
  return myTaskNotifyDays_(first, today) >= MYTASK_NOTIFY_GAP_DAYS_;
}


// ---------- read ----------

function myTaskNotifyRead_(today) {

  const taskQuery = {
    select: 'ID_Task,Task_Name,Task_Name_TrTH,Task_Name_TrEN,Task_Name_TrJP,Parent_Task_ID,ID_Project,' +
      'Person_In_Charge,Related_Person_In_Charge,ID_Status,Start_Date,Due_Date,Waiting_Reason,Waiting_Until',
    ID_Status: 'in.(' + MYTASK_NOTIFY_OPEN_.join(',') + ')',
    order: 'ID_Task.asc',
    limit: 5000
  };

  const since = Utilities.formatDate(new Date(Date.parse(today + 'T00:00:00Z') - 120 * 86400000), 'UTC', 'yyyy-MM-dd');

  const reads = myTaskSupabaseParallel_([
    { table: 'TD_Task', query: taskQuery },
    { table: 'MD_Staff', query: { select: 'ID_Staff,NickName,Email,Authority,Status,Language', order: 'ID_Staff.asc', limit: 5000 } },
    { table: 'TD_NotifyLog', query: { select: 'ID_Task,Recipient,Alert_Key,First_Date,Last_Date', Last_Date: 'gte.' + since, limit: 20000 } }
  ]);

  if (!reads[0].ok) {
    // Before SQL 014 the column Waiting_Until is missing: the same read without it works
    try {
      myTaskSupabaseGet_('TD_Task', Object.assign({}, taskQuery, {
        select: taskQuery.select.replace(',Waiting_Until', ''), limit: 1
      }), true);
    } catch (error) {
      throw reads[0].error;
    }
    return { error: 'WAIT_NOT_INSTALLED' };
  }
  if (!reads[1].ok) throw reads[1].error;
  if (!reads[2].ok) return { error: 'NOTIFY_NOT_INSTALLED' };

  const tasks = (reads[0].value || []).filter(function(task) {
    return !String(task.Parent_Task_ID || '').trim();
  });

  // Project names, only for the projects of these tasks
  const projectIds = tasks.map(function(task) { return String(task.ID_Project || '').trim(); })
    .filter(function(id, index, all) { return id && all.indexOf(id) === index; });
  let projects = {};
  if (projectIds.length) {
    try {
      myTaskSupabaseGet_('TD_Project', {
        select: 'ID_Project,Project_Name,Project_Name_TrTH,Project_Name_TrEN,Project_Name_TrJP',
        ID_Project: 'in.(' + projectIds.map(function(id) { return '"' + id.replace(/"/g, '') + '"'; }).join(',') + ')',
        limit: 5000
      }, true).forEach(function(row) { projects[row.ID_Project] = row; });
    } catch (error) {
      console.warn('Project names unavailable: ' + error.message);
    }
  }

  return { tasks: tasks, staff: reads[1].value || [], logs: reads[2].value || [], projects: projects };

}


// ---------- build ----------

function myTaskNotifyDigest_(options) {

  const opts = options || {};
  const today = opts.today && myTaskNotifyDay_(opts.today) ? myTaskNotifyDay_(opts.today) : myTaskDashboardToday_();
  const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
  const weekend = weekday === 0 || weekday === 6;
  const appUrl = String(opts.appUrl || MYTASK_NOTIFY_APP_URL_).replace(/\/+$/, '');

  if (weekend && !opts.force) {
    return { success: true, date: today, weekend: true, messages: [], counts: { people: 0, tasks: 0 } };
  }

  const data = myTaskNotifyRead_(today);
  if (data.error) return { success: false, error: data.error, date: today };

  // People: by email and by staff ID
  const byToken = {};
  data.staff.forEach(function(row) {
    const person = {
      staffId: String(row.ID_Staff || '').trim(),
      email: String(row.Email || '').trim().toLowerCase(),
      name: String(row.NickName || '').trim() || String(row.Email || '').trim(),
      active: String(row.Status || '').trim().toLowerCase() === 'available',
      manager: ['Owner', 'Admin'].indexOf(String(row.Authority || '').trim()) >= 0,
      lang: myTaskNotifyLang_(row.Language)
    };
    if (person.email) byToken[person.email] = person;
    if (person.staffId) byToken[person.staffId.toLowerCase()] = person;
  });
  const find = function(token) { return byToken[String(token || '').trim().toLowerCase()] || null; };
  const canMail = function(person) { return Boolean(person && person.active && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(person.email)); };
  const managers = Object.keys(byToken).map(function(key) { return byToken[key]; })
    .filter(function(person, index, all) { return canMail(person) && person.manager && all.indexOf(person) === index; });

  const logs = {};
  data.logs.forEach(function(row) {
    logs[[row.ID_Task, String(row.Recipient || '').toLowerCase(), row.Alert_Key].join('|')] = row;
  });

  const inbox = {};   // email -> { person, items: [] }
  const add = function(person, item) {
    const logKey = [item.task.ID_Task, person.email, item.key].join('|');
    if (!myTaskNotifyDue_(logs[logKey], today)) return;
    const box = inbox[person.email] || (inbox[person.email] = { person: person, items: [] });
    if (box.items.some(function(other) { return other.task.ID_Task === item.task.ID_Task; })) return;
    box.items.push(item);
  };

  data.tasks.forEach(function(task) {
    const people = myTaskNotifyPeople_(task.Person_In_Charge);
    const current = people.map(find).filter(canMail);

    if (current.length) {
      const state = myTaskNotifyKind_(task, today);
      if (!state) return;
      current.forEach(function(person) {
        add(person, Object.assign({ task: task }, state));
      });
      return;
    }

    // Every person in charge has left (or none is set): related people, else Admin / Owner
    const related = myTaskNotifyPeople_(task.Related_Person_In_Charge).map(find).filter(canMail);
    const receivers = related.length ? related : managers;
    const state = myTaskNotifyKind_(task, today) || { kind: '', days: 0, due: myTaskNotifyDay_(task.Due_Date) };
    const former = people.map(function(token) {
      const person = find(token);
      return person ? person.name : token;
    }).join(', ');
    receivers.forEach(function(person) {
      add(person, {
        task: task,
        kind: 'orphan',
        key: 'orphan:' + people.join(',').toLowerCase(),
        state: state.kind,
        days: state.days,
        due: state.due,
        former: former
      });
    });
  });

  const messages = Object.keys(inbox).sort().map(function(email) {
    return myTaskNotifyMessage_(inbox[email], today, appUrl, data.projects);
  });

  return {
    success: true,
    date: today,
    weekend: weekend,
    messages: messages,
    counts: {
      people: messages.length,
      tasks: messages.reduce(function(sum, message) { return sum + message.ack.length; }, 0)
    }
  };

}

function myTaskNotifyMessage_(box, today, appUrl, projects) {

  const person = box.person;
  const lang = person.lang;
  const T = function(key, values) { return myTaskNotifyT_(lang, key, values); };
  const E = myTaskNotifyEsc_;
  const total = box.items.length;
  const dateText = myTaskNotifyDateText_(today, lang);
  const link = function(task) { return appUrl + '/?task=' + encodeURIComponent(task.ID_Task); };
  const badge = function(text, look) {
    return '<span style="background:' + look.badge + ';color:' + look.color + ';border-radius:6px;padding:2px 7px;font-size:12px;font-weight:700;white-space:nowrap">' + E(text) + '</span> ';
  };

  const text = [T('hello', { name: person.name }), '', T('intro', { n: total }).replace(/<\/?b>/g, ''), ''];
  let html = '';

  MYTASK_NOTIFY_KINDS_.forEach(function(look) {
    const items = box.items.filter(function(item) { return item.kind === look.kind; });
    if (!items.length) return;

    html += '<div style="margin:0 0 6px;font-weight:800;color:' + look.color + '">● ' + E(T(look.kind)) + ' (' + items.length + ')</div>';
    text.push('■ ' + T(look.kind) + ' (' + items.length + ')');
    if (look.kind === 'orphan') {
      html += '<p style="margin:0 0 6px;color:#3a3a3c;font-size:13px">' + T('orphanIntro') + ' · ' + E(T(person.manager ? 'orphanAdmin' : 'orphanAsk')) + '</p>';
      text.push(T('orphanIntro').replace(/<\/?b>/g, '') + ' · ' + T(person.manager ? 'orphanAdmin' : 'orphanAsk'));
    }
    html += '<table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:14px;font-size:13.5px">';

    items.forEach(function(item) {
      const task = item.task;
      const name = myTaskNotifyName_(task, 'Task_Name', lang) || task.ID_Task;
      const project = projects[String(task.ID_Project || '').trim()];
      const projectName = project ? myTaskNotifyName_(project, 'Project_Name', lang) : '';
      let sub = '';
      let mark = '';
      let action = T('openTask');

      if (item.kind === 'over') {
        sub = T('duePrefix', { d: item.due });
        mark = badge(T('daysLate', { n: item.days }), look);
      } else if (item.kind === 'today') {
        sub = T('dueToday', { d: item.due });
      } else if (item.kind === 'waitOver') {
        sub = T('waitLine', { r: String(task.Waiting_Reason || '—').trim().replace(/\s*\n\s*/g, ': '), d: item.until });
        mark = badge(T('waitDays', { n: item.days }), look);
      } else if (item.kind === 'lateStart') {
        sub = T('startLine', { d: item.start });
      } else {
        sub = T('formerLine', { p: item.former || '—' }) + ' · ' + (item.due ? T('duePrefix', { d: item.due }) : T('noDue'));
        if (item.state === 'over') mark = badge(T('stateOver', { n: item.days }), MYTASK_NOTIFY_KINDS_[0]);
        if (item.state === 'today') mark = badge(T('stateToday'), MYTASK_NOTIFY_KINDS_[1]);
        if (person.manager) action = T('chooseNew');
      }
      if (projectName && item.kind !== 'orphan') sub += ' · ' + T('project', { p: projectName });

      html += '<tr style="border-top:1px solid #f0f0f3">' +
        '<td style="padding:8px 0;vertical-align:top"><b>' + E(name) + '</b><br><span style="color:#8e8e93;font-size:12px">' + E(sub) + '</span></td>' +
        '<td style="padding:8px 0 8px 8px;text-align:right;vertical-align:top;white-space:nowrap">' + mark +
        '<a href="' + E(link(task)) + '" style="color:#007aff;font-size:12.5px;font-weight:700;text-decoration:none">' + E(action) + '</a></td></tr>';
      text.push('- ' + name + ' · ' + sub.replace(/\s+/g, ' ') + ' · ' + link(task));
    });

    html += '</table>';
    text.push('');
  });

  const page =
    '<div style="background:#f2f2f7;padding:20px 12px;font-family:-apple-system,\'Segoe UI\',Tahoma,sans-serif">' +
    '<div style="max-width:640px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e5ea">' +
    '<div style="background:#007aff;color:#ffffff;padding:16px 22px;font-size:18px;font-weight:800">✓ Task &amp; Project</div>' +
    '<div style="padding:20px 22px;color:#1c1c1e;font-size:14px;line-height:1.55">' +
    '<p style="margin:0 0 4px;font-size:16px;font-weight:700">' + E(T('hello', { name: person.name })) + '</p>' +
    '<p style="margin:0 0 16px;color:#3a3a3c">' + T('intro', { n: total }) + '</p>' +
    html +
    '<a href="' + E(appUrl) + '" style="display:inline-block;background:#007aff;color:#ffffff;border-radius:10px;padding:10px 18px;font-weight:700;text-decoration:none">' + E(T('openApp')) + '</a>' +
    '<p style="margin:18px 0 0;color:#8e8e93;font-size:11.5px;line-height:1.5">' + E(T('footer')) + '</p>' +
    '</div></div></div>';

  text.push(T('openApp') + ': ' + appUrl, '', T('footer'));

  return {
    to: person.email,
    name: person.name,
    language: ['TH', 'EN', 'JP'][lang],
    subject: T('subject', { n: total, d: dateText }),
    html: page,
    text: text.join('\n'),
    ack: box.items.map(function(item) {
      return { taskId: item.task.ID_Task, recipient: person.email, key: item.key };
    })
  };

}


// ---------- after sending ----------

function myTaskNotifyMark_(date, ack) {

  const day = myTaskNotifyDay_(date);
  if (!day) return { success: false, error: 'INVALID_DATE' };

  const items = (Array.isArray(ack) ? ack : []).filter(function(item) {
    return item && typeof item === 'object' &&
      String(item.taskId || '').trim() && String(item.taskId).length <= 200 &&
      /^[^@\s]+@[^@\s]+$/.test(String(item.recipient || '').trim()) &&
      String(item.key || '').trim() && String(item.key).length <= 500;
  }).map(function(item) {
    return { taskId: String(item.taskId).trim(), recipient: String(item.recipient).trim().toLowerCase(), key: String(item.key).trim() };
  });

  if (!items.length) return { success: true, marked: 0 };
  if (items.length > 5000) return { success: false, error: 'TOO_MANY' };

  try {
    return myTaskSupabaseRpc_('mytask_notify_mark_v1', { p_date: day, p_items: items });
  } catch (error) {
    if (/SUPABASE RPC ERROR: 404 \|/.test(String(error && error.message))) {
      return { success: false, error: 'NOTIFY_NOT_INSTALLED' };
    }
    throw error;
  }

}


function testMyTaskNotifyRules() {
  const today = '2026-12-21';
  const results = [];
  const check = function(name, ok) { results.push((ok ? 'PASS ' : 'FAIL ') + name); };
  check('over', myTaskNotifyKind_({ ID_Status: 'S02', Due_Date: '2026-12-18' }, today).kind === 'over');
  check('today', myTaskNotifyKind_({ ID_Status: 'S05', Due_Date: '2026-12-21' }, today).kind === 'today');
  check('wait over', myTaskNotifyKind_({ ID_Status: 'S05', Due_Date: '2026-12-30', Waiting_Until: '2026-12-20' }, today).kind === 'waitOver');
  check('wait not yet', myTaskNotifyKind_({ ID_Status: 'S05', Waiting_Until: '2026-12-21' }, today) === null);
  check('late start', myTaskNotifyKind_({ ID_Status: 'S01', Start_Date: '2026-12-20' }, today).kind === 'lateStart');
  check('in progress not late start', myTaskNotifyKind_({ ID_Status: 'S02', Start_Date: '2026-12-20' }, today) === null);
  check('first time', myTaskNotifyDue_(null, today));
  check('day 2 quiet', !myTaskNotifyDue_({ First_Date: '2026-12-20', Last_Date: '2026-12-20' }, today));
  check('day 3 again', myTaskNotifyDue_({ First_Date: '2026-12-18', Last_Date: '2026-12-18' }, today));
  check('every day after', myTaskNotifyDue_({ First_Date: '2026-12-10', Last_Date: '2026-12-18' }, today));
  check('not twice a day', !myTaskNotifyDue_({ First_Date: '2026-12-10', Last_Date: '2026-12-21' }, today));
  Logger.log(results.join('\n'));
  return results.every(function(line) { return line.indexOf('PASS') === 0; });
}
