function testSupabase() {

  requireMyTaskUser_();

  const props = PropertiesService.getScriptProperties();

  const url = props.getProperty("SUPABASE_URL");
  const key = props.getProperty("SUPABASE_KEY");

  if (!url || !key) {
    throw new Error("Missing Supabase configuration");
  }

  const response = UrlFetchApp.fetch(
    url.replace(/\/+$/, "") + "/rest/v1/CD_Status?select=*",
    {
      method: "get",
      headers: {
        "apikey": key,
        "Accept": "application/json"
      },
      muteHttpExceptions: true
    }
  );

  Logger.log("Status Code: " + response.getResponseCode());
  Logger.log("Response: " + response.getContentText());
}

function doGet() {

  return HtmlService

    .createTemplateFromFile('Index')

    .evaluate()

    .setTitle('Task & Project')

    .addMetaTag(
      'viewport',
      'width=device-width, initial-scale=1'
    );

}


function myTaskUiInclude_(filename) {

  return HtmlService

    .createHtmlOutputFromFile(filename)

    .getContent();

}

function testFrontendIntegration() {

  requireMyTaskUser_();

  const started = Date.now();

  let passed = 0;
  let failed = 0;

  Logger.log(
    '===== FRONTEND INTEGRATION TEST ====='
  );

  const checks = [

    // Authentication
    ['requireMyTaskUser_', typeof requireMyTaskUser_],

    // Master Data
    ['getMasterData', typeof getMasterData],
    ['getStatusList', typeof getStatusList],
    ['getKanbanStatusList', typeof getKanbanStatusList],

    // Dashboard
    ['getMyTaskDashboard', typeof getMyTaskDashboard],

    // Task
    ['getMyTaskList', typeof getMyTaskList],
    ['getMyTaskDetail', typeof getMyTaskDetail],
    ['createMyTask', typeof createMyTask],
    ['updateMyTask', typeof updateMyTask],
    ['updateMyTaskStatus', typeof updateMyTaskStatus],

    // Subtask
    ['createMyTaskSubtask', typeof createMyTaskSubtask],

    // Project
    ['getMyTaskProjectList', typeof getMyTaskProjectList],
    ['getMyTaskProjectDetail', typeof getMyTaskProjectDetail],

    // Comments
    ['getMyTaskComments', typeof getMyTaskComments],
    ['createMyTaskComment', typeof createMyTaskComment],

    // Activity
    ['getMyTaskActivity', typeof getMyTaskActivity],

    // Web App
    ['doGet', typeof doGet],
    ['myTaskUiInclude_', typeof myTaskUiInclude_]

  ];

  checks.forEach(function(check) {

    const name = check[0];
    const exists = check[1] === 'function';

    if (exists) {

      passed++;
      Logger.log('PASS | ' + name);

    } else {

      failed++;
      Logger.log('FAIL | ' + name + ' NOT FOUND');

    }

  });

  // Check HTML files

  const htmlFiles = [
    'Index',
    'CSS',
    'JavaScript',
    'TaskUI'
  ];

  htmlFiles.forEach(function(file) {

    try {

      const content = HtmlService
        .createHtmlOutputFromFile(file)
        .getContent();

      if (!content.trim()) {

        throw new Error('EMPTY_FILE');

      }

      passed++;

      Logger.log(
        'PASS | ' + file + '.html exists'
      );

    } catch (error) {

      failed++;

      Logger.log(
        'FAIL | ' + file + '.html | ' +
        error.message
      );

    }

  });

  // Check HTML template rendering

  try {

    const output = doGet().getContent();

    if (!output || !output.trim()) {

      throw new Error('EMPTY_HTML_OUTPUT');

    }

    passed++;

    Logger.log('PASS | HTML Template Rendering');

  } catch (error) {

    failed++;

    Logger.log(
      'FAIL | HTML Template Rendering | ' +
      error.message
    );

  }

  Logger.log('==============================');
  Logger.log('Total: ' + (passed + failed));
  Logger.log('Passed: ' + passed);
  Logger.log('Failed: ' + failed);

  Logger.log(
    'Execution Time: ' +
    (Date.now() - started) + ' ms'
  );

  Logger.log(
    'RESULT: ' +
    (failed === 0 ? 'PASS' : 'FAIL')
  );

  Logger.log('==============================');

}
