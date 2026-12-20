import { useEffect, useState } from 'react';
import BrowserApp, { browserPage } from './BrowserApp';
import DesktopSite from './DesktopSite';
import converterStyles from './converter.css?inline';
import desktopStyles from './index.css?inline';

function isStandaloneLaunch() {
  const displayMode = typeof window.matchMedia === 'function'
    && (window.matchMedia('(display-mode: standalone)').matches
      || window.matchMedia('(display-mode: window-controls-overlay)').matches);
  return displayMode || ('standalone' in navigator && navigator.standalone === true);
}

export default function App() {
  const [hash, setHash] = useState(() => window.location.hash || (isStandaloneLaunch() ? '#/app' : ''));
  const page = browserPage(hash);

  useEffect(() => {
    if (!window.location.hash && isStandaloneLaunch()) window.history.replaceState(null, '', '#/app');
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return (
    <>
      <style>{page ? converterStyles : desktopStyles}</style>
      {/* Keep the file, active conversion and Bridge pairing in memory across navigation. */}
      <BrowserApp page={page} />
      {!page && <DesktopSite hash={hash} />}
    </>
  );
}
