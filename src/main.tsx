import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { applyTheme } from './ui/theme';
import './ui/global.css';

applyTheme();

const container = document.getElementById('root');
if (!container) {
  throw new Error('index.html 里缺少 #root');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
