(function () {
  var colors = { paper: '#f7f4ee', eye: '#edf2e5', dark: '#121512' };
  var theme = 'dark';
  try {
    var stored = localStorage.getItem('cd-theme');
    if (stored === 'paper' || stored === 'eye' || stored === 'dark') {
      theme = stored;
    } else {
      // 第一次访问：默认夜间模式
      localStorage.setItem('cd-theme', 'dark');
    }
  } catch (e) {
    /* 隐私模式下依旧默认夜间 */
  }
  if (theme === 'paper') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', theme);
  }
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', colors[theme] || colors.dark);
})();
