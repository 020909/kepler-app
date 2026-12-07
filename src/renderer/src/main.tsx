import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installDemoChannel } from './state/beats';
import { installKeymap } from './state/keys';
import { GalleryStation } from './stations/gallery/GalleryStation';
import { galleryRoute } from './stations/gallery/gallery-route';
import './app.css';
/* Last, after every component sheet: the 7 Dec 2026 overhaul layer (design/overhaul.css). */
import './design/overhaul.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Kepler: the root element is missing from index.html');
}

/**
 * The gallery is a boot decision, not a route inside the shell: it replaces the window rather than
 * sitting in it, and it is reached only by loading the document with `#gallery=` in its hash. A
 * person's boot never carries that, so a person's boot never pays for the check.
 */
const gallery = galleryRoute(typeof window === 'undefined' ? '' : window.location.hash);

if (gallery === null) {
  // Before the first render: a beat or a keystroke that arrives during a warm load
  // must find its listener already attached.
  installDemoChannel();
  installKeymap();
}

createRoot(container).render(
  <StrictMode>{gallery === null ? <App /> : <GalleryStation route={gallery} />}</StrictMode>,
);
