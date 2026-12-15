import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/public-sans';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router';
import { App } from '../src/App.js';
import '../src/styles.css';
import './demo.css';
import { installDemoBackend } from './install.js';

installDemoBackend();

const root = document.getElementById('root');

if (root === null) {
  throw new Error('Missing #root element');
}

createRoot(root).render(
  <StrictMode>
    <p className="demo-banner">
      Live demo. It runs in your browser on a made-up account: any username shows the same sample
      repositories, scored by the real rules. Nothing is sent anywhere.{' '}
      <a href="https://github.com/Nishiyuuu/repo-health">Source code</a>
    </p>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
