import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './styles/neo-tactile.css';
import App from './App';
import { ErrorBoundary } from './components/common/ErrorBoundary';

// 1. Suppress benign Three.js 0.187+ deprecation notices from third-party internals (@react-three/fiber)
const originalWarn = console.warn;
console.warn = (...args: unknown[]) => {
  const msg = typeof args[0] === 'string' ? args[0] : '';
  if (
    msg.includes('THREE.Clock: This module has been deprecated') ||
    msg.includes('Clock: This module has been deprecated') ||
    msg.includes('THREE.WebGLShadowMap: PCFSoftShadowMap has been removed') ||
    msg.includes('PCFSoftShadowMap has been removed')
  ) {
    return;
  }
  originalWarn.apply(console, args);
};

// 2. Configure React 19 createRoot error boundaries & handlers
const container = document.getElementById('root');
if (!container) {
  throw new Error('Failed to find root DOM element');
}

const root = createRoot(container, {
  onCaughtError(error, errorInfo) {
    console.warn('[React Caught Error]', error, errorInfo?.componentStack);
  },
  onUncaughtError(error, errorInfo) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('ResizeObserver') || message.includes('node to be removed is not a child')) {
      return;
    }
    console.warn('[React Uncaught Error]', error, errorInfo?.componentStack);
  },
});

root.render(
  <StrictMode>
    <ErrorBoundary fallbackTitle="Spatial Studio System Suspended">
      <App />
    </ErrorBoundary>
  </StrictMode>
);

