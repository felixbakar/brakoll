// Runs before the first paint so a dark phone never flashes white.
(function () {
  var t = 'auto';
  try { t = localStorage.getItem('brakoll.theme') || 'auto'; } catch (e) { /* private mode */ }
  var dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
