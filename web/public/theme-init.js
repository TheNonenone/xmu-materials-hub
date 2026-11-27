(function () {
  try {
    var t = localStorage.getItem('cd-theme');
    if (t === 'eye' || t === 'dark') {
      document.documentElement.setAttribute('data-theme', t);
    }
  } catch (e) {
    /* ignore */
  }
})();
