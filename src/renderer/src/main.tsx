import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installDemoChannel } from './state/beats';
import { installKeymap } from './state/keys';
import './app.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Kepler: the root element is missing from index.html');
}

// Before the first render: a beat or a keystroke that arrives during a warm load
// must find its listener already attached.
installDemoChannel();
installKeymap();

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
