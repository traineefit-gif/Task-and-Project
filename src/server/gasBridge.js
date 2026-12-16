// Put into the page instead of Apps Script's google.script.run:
// google.script.run.withSuccessHandler(ok).withFailureHandler(fail).name(args…)
// becomes POST /api/call/name. The page code (JavaScript.html …) is unchanged.

export const GAS_BRIDGE = `
<script>
(function () {
  function runner(onSuccess, onFailure) {
    return new Proxy({}, {
      get: function (_, name) {
        if (name === 'withSuccessHandler') return function (handler) { return runner(handler, onFailure); };
        if (name === 'withFailureHandler') return function (handler) { return runner(onSuccess, handler); };
        if (name === 'withUserObject') return function () { return runner(onSuccess, onFailure); };
        return function () {
          var args = Array.prototype.slice.call(arguments);
          function fail(error) { if (onFailure) onFailure(error); else console.error(error); }
          fetch('/api/call/' + encodeURIComponent(name), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ args: args })
          })
            .then(function (response) {
              // The session ended: sign in again
              if (response.status === 401) {
                window.location.assign('/login?error=expired');
                return new Promise(function () {});
              }
              return response.json().catch(function () { throw new Error('HTTP ' + response.status); });
            })
            .then(function (data) {
              if (data && data.ok) { if (onSuccess) onSuccess(data.value); }
              else fail(new Error((data && data.message) || 'SERVER_ERROR'));
            })
            .catch(fail);
        };
      }
    });
  }
  window.google = window.google || {};
  window.google.script = { run: runner(null, null) };
})();
</script>`;
