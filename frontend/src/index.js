import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import './components/common/MediaThumb.css';
import './components/theatre/TheatreMode.css';
import './apiInterceptor';
import App from './App';
import reportWebVitals from './reportWebVitals';
import { isProductionHost } from './config/seo';

// Suppress verbose console output in production builds
if (process.env.NODE_ENV === 'production') {
  console.log = () => {};
  console.debug = () => {};
}

// Ensure preview deployments and local environments are never indexed by crawlers
if (typeof document !== 'undefined' && !isProductionHost()) {
  let robotsMeta = document.querySelector('meta[name="robots"]');
  if (!robotsMeta) {
    robotsMeta = document.createElement('meta');
    robotsMeta.name = 'robots';
    document.head.appendChild(robotsMeta);
  }
  robotsMeta.content = 'noindex,nofollow';
}

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals();
