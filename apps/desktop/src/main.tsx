import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { installPreviewBackend } from './app/previewBackend';
import '@fontsource-variable/anuphan';
import '@fontsource-variable/noto-sans-thai';
import './styles/theme.css';
import './styles/tour.css';
import './styles/parallax.css';
import './styles/squeeze.css';
import './styles/studio.css';
import './styles/wilds.css';
import './styles/gallery.css';
import './styles/desk.css';

// Browser preview only: when no Tauri runtime is present, serve a small in-memory demo so every
// screen can be reviewed and tested with realistic servers. No-op inside the real app.
installPreviewBackend();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
