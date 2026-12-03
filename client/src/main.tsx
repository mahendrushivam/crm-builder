import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfigProvider } from 'antd';
import { App } from './App';
import { theme } from './theme';
import './index.css';

// Static helpers (message.success, Modal.confirm) render outside the React tree. Render them inside
// a themed provider so they use the same colours as the rest of the app (e.g. the AA-contrast red).
ConfigProvider.config({
  holderRender: (children) => <ConfigProvider theme={theme}>{children}</ConfigProvider>,
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
