import '../shared/zod-csp-config.js';

import React from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './ui/App.js';

document.documentElement.dataset.theme = window.chernovik.initialTheme;

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Renderer root element is missing.');
}

createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
