// Runs before the first paint so a dark phone never flashes white. Plain old JavaScript on
// purpose: this file must also run on devices that are too old for the rest of the app.
(function () {
  var t = 'auto', root = document.documentElement;
  try { t = localStorage.getItem('brakoll.theme') || 'auto'; } catch (e) { /* private mode */ }
  var dark = t === 'dark' || (t === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
  var ok = window.indexedDB && window.DecompressionStream && window.HTMLDialogElement && HTMLDialogElement.prototype.showModal && window.crypto && crypto.subtle;
  if (!ok) document.addEventListener('DOMContentLoaded', function () {
    var p = document.createElement('p');
    p.className = 'old';
    p.textContent = 'Den här enheten eller webbläsaren är för gammal för Bra koll. Appen behöver iOS 16.4 eller nyare, eller en uppdaterad Chrome, Edge, Safari eller Firefox.';
    document.body.insertBefore(p, document.body.firstChild);
  });
})();
