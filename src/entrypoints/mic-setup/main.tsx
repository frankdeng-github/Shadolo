import React from 'react';
import ReactDOM from 'react-dom/client';
import { MicSetupApp } from './MicSetupApp';
import '../sidepanel/styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MicSetupApp />
  </React.StrictMode>,
);
