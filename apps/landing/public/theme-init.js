/* MoveGuard pre-paint theme: runs before CSS paints to avoid a theme flash. External file (CSP: no inline script). */
(function () {
  var KEY = 'mg-theme';
  var theme = null;
  try {
    var params = new URLSearchParams(window.location.search);
    var fromUrl = params.get('theme');
    if (fromUrl === 'light' || fromUrl === 'dark') {
      theme = fromUrl;
      localStorage.setItem(KEY, theme);
      params.delete('theme');
      var qs = params.toString();
      history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash);
    }
  } catch (e) {}
  if (!theme) {
    try {
      var stored = localStorage.getItem(KEY);
      if (stored === 'light' || stored === 'dark') theme = stored;
    } catch (e) {}
  }
  if (!theme) {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.colorScheme = theme;
  // Browser UI colour follows the chosen theme, not only the system one (same values as THEME_COLORS in @moveguard/ui).
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', theme === 'dark' ? '#161513' : '#fbf8f2');
})();
