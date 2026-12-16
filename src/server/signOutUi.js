// Sign-out button at the right end of the user box in the sidebar ("Nok · พนักงาน  ⎋").
// Added to the page by src/app/route.js, so the gas/ files stay as on Apps Script.

export const SIGN_OUT_UI = `
<style>
  .c-signout-form { display: flex; flex: none; margin: -4px -6px -4px auto; }
  .c-signout {
    display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0;
    color: #a1a1aa; background: none; border: 0; border-radius: 8px; cursor: pointer;
  }
  .c-signout:hover, .c-signout:focus-visible { color: #ffffff; background: rgba(255,255,255,.12); }
</style>
<script>
(function () {
  var LABEL = { th: 'ออกจากระบบ', en: 'Sign out', ja: 'ログアウト' };

  function label() {
    return LABEL[document.documentElement.lang] || LABEL.th;
  }

  function update() {
    var button = document.querySelector('.c-signout');
    if (!button) return;
    button.title = label();
    button.setAttribute('aria-label', label());
  }

  function add() {
    var box = document.querySelector('.c-userbox');
    if (!box || box.querySelector('.c-signout')) return;
    var form = document.createElement('form');
    form.method = 'post';
    form.action = '/auth/logout';
    form.className = 'c-signout-form';
    form.innerHTML = '<button type="submit" class="c-signout">' +
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg></button>';
    box.appendChild(form);
    update();
  }

  document.addEventListener('mytask:languagechange', update);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add);
  else add();
})();
</script>`;
