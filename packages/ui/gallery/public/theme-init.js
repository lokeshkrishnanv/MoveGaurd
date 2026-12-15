/* Gallery pre-paint theme (same contract as the apps' theme-init.js): ?theme= wins, then storage, then system. */
(function () {
  var KEY = 'mg-theme';
  var theme = null;
  try {
    var fromUrl = new URLSearchParams(window.location.search).get('theme');
    if (fromUrl === 'light' || fromUrl === 'dark') theme = fromUrl;
  } catch (e) {}
  if (!theme) {
    try {
      var stored = localStorage.getItem(KEY);
      if (stored === 'light' || stored === 'dark') theme = stored;
    } catch (e) {}
  }
  if (!theme) theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.colorScheme = theme;
})();
