import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import AppErrorBoundary from '@/components/AppErrorBoundary'
import '@/index.css'

// Recover once from stale Vite chunks after a new deployment.
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    const key = 'wams-preload-reload-at';
    const previous = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - previous > 30000) {
      sessionStorage.setItem(key, String(Date.now()));
      window.location.reload();
    }
  });
}

// Capture the browser's install event before React routes mount.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    window.__wamsDeferredInstallPrompt = event
    window.dispatchEvent(new Event('wams-install-prompt-available'))
  })
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch((error) => {
      console.warn('Offline app shell could not be registered:', error);
    });
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
)
