/* The proposal's own controls (language, light or dark, a page's states, notes). None of this ships. */
(function () {
  var root = document.documentElement, q = new URLSearchParams(location.search), ar = root.lang === 'ar', M = window.MOCK || {};
  var get = function (k) { try { return localStorage.getItem('mock:' + k); } catch (e) { return null; } }, put = function (k, v) { try { localStorage.setItem('mock:' + k, v); } catch (e) {} };
  root.dataset.notes = q.get('notes') || 'on';
  root.dataset.say = q.get('say') || 'now';
  function show(s) {
    root.dataset.state = s;
    document.querySelectorAll('[data-in]').forEach(function (el) { el.hidden = el.dataset.in.split(' ').indexOf(s) < 0; });
    document.dispatchEvent(new CustomEvent('mock:state', { detail: s }));
  }
  window.mockShow = function (s) { show(s); var sel = document.querySelector('.mockbar select'); if (sel) sel.value = s; };
  if (M.states) show(M.states.some(function (s) { return s[0] === q.get('state'); }) ? q.get('state') : M.states[0][0]);
  if (q.get('bare') === '1') return;
  var bar = document.createElement('div'); bar.className = 'mockbar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', ar ? 'أدوات المقترح' : 'Proposal controls');
  var add = function (tag, text, on) { var b = document.createElement(tag); b.textContent = text; if (on) b.addEventListener('click', on); bar.append(b); return b; };
  add('a', ar ? 'كل الصفحات' : 'All pages').href = '../index.html';
  if (M.states) {
    var sel = document.createElement('select'); sel.setAttribute('aria-label', ar ? 'الحالة' : 'State');
    M.states.forEach(function (s) { var o = document.createElement('option'); o.value = s[0]; o.textContent = s[1]; sel.append(o); });
    sel.value = root.dataset.state; sel.addEventListener('change', function () { show(sel.value); }); bar.append(sel);
  }
  if (document.querySelector('[data-when]')) { var l = add('button', ar ? 'نص ما بعد الخطوة 10' : 'Text after step 10', function () { root.dataset.say = root.dataset.say === 'later' ? 'now' : 'later'; l.setAttribute('aria-pressed', root.dataset.say === 'later'); }); l.setAttribute('aria-pressed', root.dataset.say === 'later'); }
  if (document.querySelector('.note')) { var n = add('button', ar ? 'ملاحظات' : 'Notes', function () { root.dataset.notes = root.dataset.notes === 'on' ? 'off' : 'on'; n.setAttribute('aria-pressed', root.dataset.notes === 'on'); }); n.setAttribute('aria-pressed', root.dataset.notes === 'on'); }
  add('button', ar ? 'فاتح أو داكن' : 'Light or dark', function () { var d = root.dataset.theme === 'dark' ? 'light' : 'dark'; root.dataset.theme = d; put('theme', d); });
  var other = add('a', ar ? 'English' : 'العربية'); other.href = '../' + (ar ? 'en' : 'ar') + '/' + location.pathname.split('/').pop();
  other.addEventListener('click', function () { other.href = other.href.split('?')[0] + (root.dataset.state ? '?state=' + root.dataset.state : ''); });
  document.body.append(bar);
})();
