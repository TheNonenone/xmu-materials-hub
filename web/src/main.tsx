import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './auth';
import { readPrefillFromHref, setPendingPrefill } from './lib/uploader-prefill';
import './styles.css';

// 上传助手会带着 #fill= 数据打开页面；先接住再清掉地址栏里的长串，
// 这样即使被登录页拦一次，登录完之后上传页仍能拿到数据。
const prefill = readPrefillFromHref(window.location.href);
if (prefill) {
  setPendingPrefill(prefill.payload);
  try {
    window.history.replaceState(null, '', prefill.cleanUrl);
  } catch {
    // 个别内嵌浏览器不允许改地址，忽略即可
  }
}

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);

// PWA：只在生产环境注册，避免开发时缓存干扰热更新
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    // 新版本 service worker 接管后自动刷新一次，避免继续运行旧壳里的旧逻辑。
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      reloading = true;
      window.location.reload();
    });
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => registration.update())
      .catch(() => undefined);
  });
}
