import { useEffect, useState } from 'react';
import BrowserApp from './BrowserApp';
import DesktopSite from './DesktopSite';

function isStandaloneLaunch() {
  const displayMode = typeof window.matchMedia === 'function'
    && (window.matchMedia('(display-mode: standalone)').matches
      || window.matchMedia('(display-mode: window-controls-overlay)').matches);
  return displayMode || ('standalone' in navigator && navigator.standalone === true);
}

export default function App() {
  const [hash, setHash] = useState(window.location.hash);

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return hash === '#/app' || (!hash && isStandaloneLaunch())
    ? <BrowserApp />
    : <DesktopSite />;
}
