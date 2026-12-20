import { useEffect, useState } from 'react';
import { LogoIcon } from './Logo';
import { desktopDownloads, detectDesktopPlatform, type DesktopPlatform } from './desktop-downloads';
import { Guide, Privacy, Terms } from './Pages';

const project = 'https://github.com/jamesmontemagno/my-file-converter';
const launchVideo = './media/localmorph-windows-launch.mp4';
const platforms = ['windows', 'mac'] as const;

function PlatformIcon({ platform }: { platform: DesktopPlatform }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
      {platform === 'windows' ? (
        <path d="M1 1h10v10H1zm12 0h10v10H13zM1 13h10v10H1zm12 0h10v10H13z" />
      ) : (
        <path d="M17.4.5c.1 1.4-.5 2.9-1.4 3.9-.9 1-2.3 1.8-3.7 1.7-.2-1.4.5-2.9 1.4-3.8C14.6 1.3 16.1.6 17.4.5ZM20.9 8.3a5.3 5.3 0 0 0-2.6 4.5c0 2.4 1.6 4.2 3.2 4.8-.3 1.1-1 2.4-1.8 3.5-1 1.4-2 2.6-3.5 2.6-1.4 0-2.1-.9-3.9-.9s-2.5.9-3.9.9c-1.5 0-2.6-1.4-3.6-2.8C2.7 18 1.1 12.7 3.3 9c1-1.7 2.9-2.9 5-2.9 1.5 0 2.9 1 4 1s2.9-1.2 4.7-1.1c.8 0 2.7.3 3.9 2.3Z" />
      )}
    </svg>
  );
}

function StoreLink({ platform }: { platform: DesktopPlatform }) {
  const { store, url } = desktopDownloads[platform];
  return (
    <a className="store-link" href={url} target="_blank" rel="noreferrer">
      <PlatformIcon platform={platform} />
      <span>
        <small>{platform === 'windows' ? 'Get it from the' : 'Download on the'}</small>
        {store}
      </span>
    </a>
  );
}

function AppPreview({ initialPlatform }: { initialPlatform: DesktopPlatform }) {
  const [selected, setSelected] = useState(initialPlatform);
  const { screenshot, name } = desktopDownloads[selected];

  return (
    <figure className="preview">
      <a href={screenshot} target="_blank" rel="noreferrer" aria-label={`Open full-size LocalMorph for ${name} screenshot`}>
        <img src={screenshot} alt={`LocalMorph for ${name} showing a file queue, coastal preview and output settings`} />
      </a>
      <figcaption role="group" aria-label="Preview the desktop apps">
        {platforms.map(platform => (
          <button key={platform} aria-pressed={selected === platform} onClick={() => setSelected(platform)}>
            <PlatformIcon platform={platform} />
            {desktopDownloads[platform].name}
          </button>
        ))}
      </figcaption>
    </figure>
  );
}

function LaunchVideo() {
  const [videoError, setVideoError] = useState(false);

  return (
    <section id="demo" className="demo" tabIndex={-1} aria-labelledby="demo-title">
      <div>
        <h2 id="demo-title">See LocalMorph in action.</h2>
        <p>Watch a 30-second tour of the Windows app, from adding a folder to trimming a clip.</p>
        <a href="#/docs">Read the app guide <span aria-hidden="true">→</span></a>
      </div>
      <div>
        <video
          controls
          playsInline
          preload="none"
          poster="./media/localmorph-windows-poster.webp"
          src={launchVideo}
          aria-label="LocalMorph for Windows launch video"
          onError={() => setVideoError(true)}
        >
          <track kind="captions" src="./media/localmorph-windows-launch.vtt" srcLang="en" label="English" />
        </video>
        {videoError && <p role="status">Video unavailable. Try the MP4 or read the transcript.</p>}
        <div className="video-links">
          <details>
            <summary>Video transcript</summary>
            <p>
              LocalMorph. Your files. Your computer. Now on Windows. Convert video, audio, and images
              locally, without uploading them to a conversion server. Add files or folders and convert
              a batch. Use quick presets to get ready for your next share. Preview and trim clips,
              extract audio, join compatible clips, or split a video. Get LocalMorph for Windows from
              localmorph.com, with the official app available on the Microsoft Store. FFmpeg and FFprobe are
              installed separately; the app&apos;s Tools page guides setup. Original instrumental music
              plays throughout; there is no speech.
            </p>
          </details>
          <a href={launchVideo} download>Download MP4</a>
        </div>
      </div>
    </section>
  );
}

function LandingPage() {
  const platform = detectDesktopPlatform(navigator);
  const storeOrder = platform === 'mac' ? (['mac', 'windows'] as const) : platforms;
  return (
    <>
      <section className="hero">
        <div>
          <h1>Convert files.<br /><span>Keep it local.</span></h1>
          <p>
            Convert video, audio, and images right on your Windows PC or Mac.
            From one clip to a whole folder, your files never leave your computer.
          </p>
          <div className="stores">
            {storeOrder.map(key => <StoreLink key={key} platform={key} />)}
          </div>
          {platform && (
            <small className="setup-note">
              {desktopDownloads[platform].requirements} {desktopDownloads[platform].setup}
            </small>
          )}
          <div className="hero-links">
            <a href="#demo">
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" strokeWidth="1.6" />
                <path d="M8 6v8l6-4z" fill="currentColor" />
              </svg>
              Watch demo
            </a>
            <a href="#downloads">System requirements <span aria-hidden="true">↓</span></a>
          </div>
        </div>
        <AppPreview initialPlatform={platform ?? 'mac'} />
      </section>

      <section id="features" className="features" tabIndex={-1} aria-label="App features">
        <article>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5" />
          </svg>
          <h2>Convert in batches</h2>
          <p>Add up to 2,000 files at once. Pick a preset and check the whole queue before you start.</p>
        </article>
        <article>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="5.5" cy="5.5" r="3.5" /><circle cx="5.5" cy="18.5" r="3.5" />
            <path d="m8 8 13 13M8 16 21 3" />
          </svg>
          <h2>Trim, split, and join</h2>
          <p>Preview a clip, keep just the section you need, or join compatible videos without re-encoding.</p>
        </article>
        <article>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M2 10v4m4-8v12m4-16v20m4-15v10m4-13v16m4-10v4" />
          </svg>
          <h2>Extract audio</h2>
          <p>Save the audio from a video, choose a track, or even out the volume across recordings.</p>
        </article>
      </section>

      <LaunchVideo />

      <section id="downloads" tabIndex={-1} aria-labelledby="downloads-title">
        <h2 id="downloads-title">Download LocalMorph</h2>
        <div className="downloads">
          {storeOrder.map(key => {
            const { name, url, store, requirements, setup } = desktopDownloads[key];
            return (
              <article key={key}>
                <h3><PlatformIcon platform={key} />LocalMorph for {name}</h3>
                <p>{requirements} {setup}</p>
                <a href={url} target="_blank" rel="noreferrer">Get it from the {store} <span aria-hidden="true">↗</span></a>
              </article>
            );
          })}
        </div>
      </section>
    </>
  );
}

const home = {
  title: 'LocalMorph for Windows and Mac | Local File Converter',
  description: 'Convert video, audio, and images locally on Windows and Mac. Batch files, trim clips, and extract audio without uploading your files.',
  Page: LandingPage,
};

const pages: Record<string, typeof home> = {
  '#/docs': {
    title: 'Desktop App Guide | LocalMorph',
    description: 'Set up LocalMorph on Windows or Mac, choose a preset, and convert your first batch.',
    Page: Guide,
  },
  '#/privacy': {
    title: 'Privacy Policy | LocalMorph',
    description: 'Learn how LocalMorph handles files, preferences, and conversion history on Windows and Mac.',
    Page: Privacy,
  },
  '#/terms': {
    title: 'Terms of Use | LocalMorph',
    description: 'Terms of use for the LocalMorph website and desktop apps for Windows and Mac.',
    Page: Terms,
  },
};

export default function App() {
  const [hash, setHash] = useState(window.location.hash);
  const page = pages[hash] ?? home;
  const { title, description, Page } = page;

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const canonical = `https://localmorph.com/${page === home ? '' : hash}`;
    document.title = title;
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', canonical);
    for (const [key, value] of Object.entries({ title, description, url: canonical })) {
      document.querySelectorAll(`meta[name="${key}"], meta[property="og:${key}"], meta[name="twitter:${key}"]`)
        .forEach(tag => tag.setAttribute('content', value));
    }

    // Direct links and links from another page can resolve before the section mounts.
    const section = document.getElementById(hash.slice(1));
    if (section) {
      section.focus({ preventScroll: true });
      section.scrollIntoView();
    } else {
      window.scrollTo(0, 0);
      if (page !== home) document.querySelector('main')?.focus({ preventScroll: true });
    }
  }, [hash, page, title, description]);

  return (
    <>
      <header>
        <a className="brand" href="#"><LogoIcon size={38} /> LocalMorph</a>
        <nav aria-label="Main navigation">
          <a href="#features">Features</a>
          <a href="#/app">Web converter</a>
          <a href="#/docs">App guide</a>
          <a className="action" href="#downloads">Download <span aria-hidden="true">↓</span></a>
        </nav>
      </header>
      <main tabIndex={-1}><Page /></main>
      <footer>
        <a className="brand" href="#"><LogoIcon size={28} /> LocalMorph</a>
        <nav aria-label="Footer">
          <a href="#/app">Web converter</a>
          <a href="#/docs">App guide</a>
          <a href={`${project}/issues`}>Support</a>
          <a href="#/privacy">Privacy Policy</a>
          <a href="#/terms">Terms of Use</a>
          <a href={project}>GitHub <span aria-hidden="true">↗</span></a>
        </nav>
      </footer>
    </>
  );
}
