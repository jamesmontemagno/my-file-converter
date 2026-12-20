import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import {
  classifyMediaType,
  detectCapabilities,
  isTargetMimeSupported,
  targetFormatsFor,
  type CapabilityReport,
  type MediaKind,
} from './capabilities';
import {
  convertAudioToMp3,
  convertAudioToWav,
  convertImage,
  convertImageToBmp,
  convertImageToGif,
  convertViaMediaRecorder,
  convertVideoWithWebCodecs,
  isConversionAbortError,
  supportsNativeRoute,
  type ConversionActivity,
  type ConversionResult,
} from './conversion';
import {
  buildOutputName,
  describeSelectedOptions,
  stripExtension,
  type ConversionOptions,
} from './conversion-options';
import {
  BridgeError,
  convertThroughBridge,
  normalizeBridgeTargetMime,
  normalizeBridgeConnection,
  normalizeBridgeProgress,
  probeBridge,
  type BridgeConnection,
  type BridgeHealth,
} from './bridge/client';
import { LogoIcon } from './Logo';
import { BridgeLaunchActions } from './components/BridgeLaunchActions';
import { desktopDownloads, detectDesktopPlatform } from './desktop-downloads';
import {
  ConvertingStep,
  ResultsStep,
  SettingsStep,
  UploadStep,
  WizardStepper,
} from './components/converter';
import converterStyles from './converter.css?inline';

const APP_NAME = 'LocalMorph';
const DOWNLOADS_ID = 'downloads';
const DOWNLOADS_LINK = `#${DOWNLOADS_ID}`;
const LAUNCH_VIDEO_URL = '/media/localmorph-windows-launch.mp4';
const MAX_ACTIVITY_HISTORY_LENGTH = 160;
const MAX_RAW_OUTPUT_ENTRIES = 80;

type Page = 'landing' | 'app' | 'privacy' | 'terms' | 'docs';
type StatusMode = 'idle' | 'ready' | 'working' | 'success' | 'error' | 'canceled';
type ActivityTone = 'info' | 'success' | 'error';
type ActivityVariant = 'milestone' | 'raw';
type RouteDecision = 'bridge' | 'native' | 'encoder' | 'webcodecs' | 'blocked';
type ConverterStep = 'upload' | 'settings' | 'converting' | 'results';
type StepState = 'done' | 'current' | 'pending';
type BridgeState = 'disconnected' | 'connecting' | 'available' | 'missing-ffmpeg' | 'error';
type ActivityEntry = {
  id: number;
  message: string;
  detail?: string;
  progress: number;
  tone: ActivityTone;
  timestamp: string;
  variant: ActivityVariant;
  source?: 'native' | 'encoder' | 'bridge';
};
type ResolvedRoute = {
  decision: RouteDecision;
  reason: string;
  source?: 'native' | 'encoder' | 'bridge';
};
type SizeChangeSummary = {
  trend: 'smaller' | 'larger' | 'same';
  deltaLabel: string;
  summaryLabel: string;
};

type WizardStep = {
  id: ConverterStep;
  label: string;
  state: StepState;
};

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatEventTime(date: Date) {
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function clampProgress(value: number) {
  return Math.max(0, Math.min(1, value));
}

function formatPercentage(value: number) {
  const digits = value < 10 ? 1 : 0;
  return `${value.toFixed(digits)}%`;
}

function parsePositiveInteger(value: string) {
  if (!value.trim()) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.max(1, Math.round(parsed));
}

function getPageFromHash(): Page {
  if (window.location.hash === '#/app') return 'app';
  if (window.location.hash === '#/privacy') return 'privacy';
  if (window.location.hash === '#/terms') return 'terms';
  if (window.location.hash === '#/docs') return 'docs';
  return 'landing';
}

function hasStandaloneNavigatorFlag(nav: Navigator): nav is Navigator & { standalone?: boolean } {
  return 'standalone' in nav;
}

function isStandaloneLaunch() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    (hasStandaloneNavigatorFlag(navigator) && navigator.standalone === true)
  );
}

function getInitialPage(): Page {
  if (!window.location.hash && isStandaloneLaunch()) {
    window.location.hash = '#/app';
    return 'app';
  }

  return getPageFromHash();
}

function titleForPage(page: Page) {
  if (page === 'app') return `Convert a File Locally | ${APP_NAME}`;
  if (page === 'privacy') return `Privacy Policy | ${APP_NAME}`;
  if (page === 'terms') return `Terms of Use | ${APP_NAME}`;
  if (page === 'docs') return `File Conversion Guide | ${APP_NAME}`;
  return 'LocalMorph for Windows and Mac | Local File Converter';
}

function descriptionForPage(page: Page) {
  if (page === 'app')
    return 'Choose, shape, and convert images, audio, and video on your device with no managed-server uploads.';
  if (page === 'privacy')
    return 'LocalMorph privacy policy. Learn how browser and optional bridge conversion keep selected files on your device.';
  if (page === 'terms')
    return 'LocalMorph terms of use. Review the conditions under which you may use this browser-based file converter.';
  if (page === 'docs')
    return 'LocalMorph documentation. Learn about supported file formats and how browser-native conversion works.';
  return 'Convert video, audio, and images locally with LocalMorph for Windows and Mac. Batch files and trim clips in the desktop app, or use the browser converter.';
}

function canonicalForPage(page: Page) {
  const base = 'https://localmorph.com/';
  if (page === 'app') return `${base}#/app`;
  if (page === 'privacy') return `${base}#/privacy`;
  if (page === 'terms') return `${base}#/terms`;
  if (page === 'docs') return `${base}#/docs`;
  return base;
}

function setMetaTag(name: string, content: string, property = false) {
  const attr = property ? 'property' : 'name';
  let tag = document.querySelector<HTMLMetaElement>(`meta[${attr}="${name}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attr, name);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function setCanonicalTag(href: string) {
  let tag = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!tag) {
    tag = document.createElement('link');
    tag.setAttribute('rel', 'canonical');
    document.head.appendChild(tag);
  }
  tag.setAttribute('href', href);
}

function routeLabel(route: RouteDecision) {
  if (route === 'bridge') return 'Local FFmpeg Bridge';
  if (route === 'native') return 'Native browser path';
  if (route === 'encoder') return 'Software encoder path';
  if (route === 'webcodecs') return 'WebCodecs hardware path';
  return 'Waiting for input';
}

function sourceForRouteDecision(route: RouteDecision) {
  if (route === 'bridge') return 'bridge' as const;
  if (route === 'native') return 'native' as const;
  if (route === 'encoder' || route === 'webcodecs') return 'encoder' as const;
  return undefined;
}

function isNativeConversionRoute(route: string) {
  return route === 'native-image' || route === 'native-mediarecorder';
}

function resolveRoute(args: {
  file: File | null;
  mediaType: MediaKind;
  targetMime: string;
  browserTargetSupported: boolean;
  bridgeTargetSupported: boolean;
  bridgeAvailable: boolean;
  routePreference: 'auto' | 'browser';
}): ResolvedRoute {
  const {
    file,
    mediaType,
    targetMime,
    browserTargetSupported,
    bridgeTargetSupported,
    bridgeAvailable,
    routePreference,
  } = args;

  if (!file || !targetMime) {
    return {
      decision: 'blocked',
      reason: 'Select a file and target format to see the conversion route.',
    };
  }

  if (routePreference === 'auto' && bridgeAvailable && bridgeTargetSupported) {
    return {
      decision: 'bridge',
      reason: 'This conversion will use the connected LocalMorph Bridge and FFmpeg on this device.',
      source: 'bridge',
    };
  }

  if (targetMime === 'audio/mpeg' || targetMime === 'audio/wav') {
    if ((mediaType === 'audio' || mediaType === 'video') && browserTargetSupported) {
      const extractionHint = mediaType === 'video' ? ' Audio will be extracted from the video track.' : '';
      return {
        decision: 'encoder',
        reason: `This conversion will use the local software audio encoder path.${extractionHint}`,
        source: 'encoder',
      };
    }

    return {
      decision: 'blocked',
      reason: 'Audio encoder outputs currently support audio or video input files only.',
    };
  }

  // GIF and BMP use software encoders
  if (targetMime === 'image/gif' || targetMime === 'image/bmp') {
    if (mediaType === 'image') {
      return {
        decision: 'encoder',
        reason: `This conversion uses a local software encoder for ${targetMime === 'image/gif' ? 'GIF' : 'BMP'} output.`,
        source: 'encoder',
      };
    }
    return {
      decision: 'blocked',
      reason: 'This image format requires an image input file.',
    };
  }

  // AV1 via WebCodecs
  if (targetMime === 'video/webm;codecs=av01') {
    if (mediaType === 'video' && browserTargetSupported) {
      return {
        decision: 'webcodecs',
        reason: 'This conversion uses the WebCodecs API for hardware-accelerated AV1 encoding.',
        source: 'encoder',
      };
    }
    return {
      decision: 'blocked',
      reason: 'AV1 encoding requires a video input and WebCodecs VideoEncoder support.',
    };
  }

  if (browserTargetSupported && supportsNativeRoute(file, targetMime)) {
    return {
      decision: 'native',
      reason: 'This format combination can use the fast native browser route.',
      source: 'native',
    };
  }

  return {
    decision: 'blocked',
    reason: 'This format combination is not supported by your browser\'s native encoders.',
  };
}

function describeSizeChange(inputBytes: number, outputBytes: number): SizeChangeSummary {
  const delta = outputBytes - inputBytes;
  const absoluteDelta = Math.abs(delta);

  if (absoluteDelta === 0) {
    return {
      trend: 'same',
      deltaLabel: '0 B',
      summaryLabel: 'No size change',
    };
  }

  const percentage = inputBytes > 0 ? (absoluteDelta / inputBytes) * 100 : 0;
  const direction = delta < 0 ? 'smaller' : 'larger';
  const signedDelta = `${delta < 0 ? '-' : '+'}${formatBytes(absoluteDelta)}`;

  return {
    trend: direction,
    deltaLabel: signedDelta,
    summaryLabel: `${formatPercentage(percentage)} ${direction} (${signedDelta})`,
  };
}

function sizeChangeGuidance(args: {
  inputFile: File;
  outputMime: string;
  result: ConversionResult;
}) {
  const change = describeSizeChange(args.inputFile.size, args.result.blob.size);

  if (change.trend === 'same') {
    return 'The converted file is effectively the same size as the original.';
  }

  if (change.trend === 'smaller') {
    return 'The converted file is smaller than the source and ready to download.';
  }

  const nativeRoute = isNativeConversionRoute(args.result.route);
  const webMediaOutput = args.outputMime.includes('webm') || args.outputMime.includes('webp');

  if (nativeRoute && webMediaOutput) {
    return 'Browser-native WebM/WebP encoders can increase file size for some sources.';
  }

  return 'This output is larger than the source. Try a different format if file size matters more than speed.';
}

function retryTargetFor(args: {
  mediaType: MediaKind;
  currentTargetMime: string;
  supportedOptions: Array<{ value: string; label: string; supported: boolean }>;
}) {
  const { mediaType, currentTargetMime, supportedOptions } = args;
  const available = supportedOptions.filter((option) => option.supported);

  if (available.length <= 1) {
    return null;
  }

  const preferredOrder =
    mediaType === 'image'
      ? ['image/webp', 'image/jpeg', 'image/avif', 'image/png']
      : mediaType === 'audio'
        ? ['audio/mpeg', 'audio/wav', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
        : mediaType === 'video'
          ? [
              'audio/mpeg',
              'audio/wav',
              'video/webm;codecs=vp9,opus',
              'video/webm;codecs=vp8,opus',
              'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
            ]
          : [];

  const nextByPreference = preferredOrder
    .map((mime) => available.find((option) => option.value === mime))
    .find((option) => option && option.value !== currentTargetMime);

  if (nextByPreference) {
    return nextByPreference;
  }

  return available.find((option) => option.value !== currentTargetMime) ?? null;
}

function previewForResult(downloadUrl: string, result: ConversionResult) {
  if (result.blob.type.startsWith('image/')) {
    return <img className="preview-image" src={downloadUrl} alt={result.outputName} />;
  }

  if (result.blob.type.startsWith('audio/')) {
    return <audio className="preview-media" src={downloadUrl} controls />;
  }

  if (result.blob.type.startsWith('video/')) {
    return <video className="preview-media" src={downloadUrl} controls playsInline />;
  }

  return <p className="muted">Preview is not available for this output type.</p>;
}

function statusCopyFor(mode: StatusMode) {
  if (mode === 'working') {
    return {
      label: 'Converting now',
      detail: 'Live updates are streaming while the browser works.',
    };
  }

  if (mode === 'success') {
    return {
      label: 'Preview ready',
      detail: 'Conversion finished and the download is ready below.',
    };
  }

  if (mode === 'error') {
    return {
      label: 'Needs attention',
      detail: 'The latest conversion hit an error. Check the live log for details.',
    };
  }

  if (mode === 'canceled') {
    return {
      label: 'Canceled',
      detail: 'The active conversion was stopped before the output was produced.',
    };
  }

  if (mode === 'ready') {
    return {
      label: 'Ready to convert',
      detail: 'Configuration is loaded and waiting for you to start.',
    };
  }

  return {
    label: 'Waiting for input',
    detail: 'Load a file and the converter will start reporting activity here.',
  };
}

function sourceLabel(source?: 'native' | 'encoder' | 'bridge') {
  if (source === 'bridge') return 'Local FFmpeg Bridge';
  if (source === 'native') return 'Browser pipeline';
  if (source === 'encoder') return 'Software audio encoder';
  return '';
}

function HamburgerMenu() {
  const [open, setOpen] = useState(false);
  return (
    <div className="hamburger-menu">
      <button
        className="hamburger-button ghost-button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Menu"
      >
        ☰
      </button>
      {open && (
        <>
          <div className="hamburger-overlay" onClick={() => setOpen(false)} />
          <nav className="hamburger-dropdown">
            <a href="#/docs" onClick={() => setOpen(false)}>
              Documentation
            </a>
            <a href="#/privacy" onClick={() => setOpen(false)}>
              Privacy
            </a>
            <a href="#/terms" onClick={() => setOpen(false)}>
              Terms
            </a>
          </nav>
        </>
      )}
    </div>
  );
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-nav">
        <div className="footer-links">
          <span className="footer-heading">Explore</span>
          <a href="#">Home</a>
          <a href="#/app">Converter</a>
          <a href={DOWNLOADS_LINK}>Desktop downloads</a>
          <a href="#/docs">Documentation</a>
        </div>
        <div className="footer-links">
          <span className="footer-heading">Legal</span>
          <a href="#/privacy">Privacy Policy</a>
          <a href="#/terms">Terms of Use</a>
        </div>
      </div>
      <div className="footer-meta">
        <p className="muted footer-note">
          {APP_NAME} keeps conversion on your device. Get the Windows or Mac desktop app, or use browser
          tools with an optional local bridge. The website&apos;s legal pages cover the browser and
          bridge workflows; see the store listings for desktop-app information.
        </p>
        <a
          className="footer-project-link"
          href="https://github.com/jamesmontemagno/my-file-converter"
          target="_blank"
          rel="noreferrer"
        >
          GitHub project
        </a>
      </div>
    </footer>
  );
}

function UpdateNotification() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW();

  function close() {
    setOfflineReady(false);
    setNeedRefresh(false);
  }

  if (!offlineReady && !needRefresh) return null;

  return (
    <div className="pwa-toast" role="alert">
      <div className="pwa-toast-body">
        {offlineReady ? (
          <span>{APP_NAME} is ready to work offline.</span>
        ) : (
          <span>A new version of {APP_NAME} is available.</span>
        )}
      </div>
      <div className="pwa-toast-actions">
        {needRefresh && (
          <button className="ghost-button pwa-toast-btn" onClick={() => updateServiceWorker(true)}>
            Update now
          </button>
        )}
        <button className="ghost-button pwa-toast-btn" onClick={close}>
          Dismiss
        </button>
      </div>
    </div>
  );
}

const INSTALL_STEPS: { platform: string; steps: string[] }[] = [
  {
    platform: 'Chrome / Edge (desktop)',
    steps: [
      'Look for the install icon (⊕) in the browser address bar.',
      'Click it and choose "Install".',
      'The app opens in its own window without browser chrome.',
    ],
  },
  {
    platform: 'Chrome (Android)',
    steps: [
      'Tap the three-dot menu in the top-right corner.',
      'Select "Add to Home screen".',
      'Tap "Add" to confirm.',
    ],
  },
  {
    platform: 'Safari (iPhone / iPad)',
    steps: [
      'Tap the Share button at the bottom of Safari.',
      'Scroll down and tap "Add to Home Screen".',
      'Tap "Add" in the top-right corner.',
    ],
  },
  {
    platform: 'Firefox (desktop)',
    steps: [
      'Install the "Progressive Web Apps for Firefox" extension.',
      'Click the PWA icon that appears in the address bar.',
      'Click "Install" to pin the app.',
    ],
  },
];

const SUPPORTED_FORMAT_HIGHLIGHTS: {
  title: string;
  description: string;
  examples: string[];
}[] = [
  {
    title: 'Images',
    description: 'Useful for screenshots, product shots, and assets you need in a different format.',
    examples: ['PNG to JPEG', 'PNG or JPEG to WebP', 'HEIC / HEIF to PNG', 'Image to GIF or BMP'],
  },
  {
    title: 'Audio',
    description: 'Great for recordings, podcast clips, and extracting audio you can reuse elsewhere.',
    examples: ['Audio to MP3', 'Audio to WAV', 'Audio to Ogg Opus', 'Video to MP3 or WAV'],
  },
  {
    title: 'Video',
    description: 'Helpful when you need a more compatible video format or a browser-friendly export.',
    examples: [
      'Video to WebM (VP8 or VP9)',
      'Video to MP4 when supported',
      'Video to WebM AV1 on supported browsers',
      'Video to MP3 or WAV',
    ],
  },
];

function FeaturesSection({ onOpenApp }: { onOpenApp: () => void }) {
  return (
    <section className="landing-section">
      <div className="section-header">
        <span className="eyebrow">How it works</span>
        <h2>Convert files in four clear steps</h2>
        <p className="hero-text">
          The home screen already covers the benefits, so this section focuses on the flow people
          follow from upload to download.
        </p>
      </div>
      <div className="workflow-steps">
        <div>
          <span>1</span>
          <h3>Choose a file</h3>
          <p>Upload a video, audio clip, or image and let the app detect the best options.</p>
        </div>
        <div>
          <span>2</span>
          <h3>Pick the output</h3>
          <p>Select the format that makes sense and see whether the browser can handle it natively.</p>
        </div>
        <div>
          <span>3</span>
          <h3>Convert with visibility</h3>
          <p>Follow clear progress updates so you always know what route is running.</p>
        </div>
        <div>
          <span>4</span>
          <h3>Preview and download</h3>
          <p>Check the converted result right in the app before saving it to your device.</p>
        </div>
      </div>
      <section className="cta-band">
        <h2>Ready to try the full converter experience?</h2>
        <button onClick={onOpenApp}>Go to the app workspace</button>
      </section>
    </section>
  );
}

function SupportedFormatsSection() {
  return (
    <section className="landing-section">
      <div className="section-header">
        <span className="eyebrow">Supported conversions</span>
        <h2>Popular file formats you can convert right in the browser</h2>
        <p className="hero-text">
          Here are some of the most useful conversions {APP_NAME} already supports. This is not the
          full list, and the exact outputs shown in the app can vary by browser.
        </p>
      </div>
      <div className="feature-grid supported-formats-grid">
        {SUPPORTED_FORMAT_HIGHLIGHTS.map((group) => (
          <article key={group.title} className="feature-card supported-format-card">
            <h3>{group.title}</h3>
            <p>{group.description}</p>
            <ul className="supported-format-list">
              {group.examples.map((example) => (
                <li key={example}>{example}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <p className="supported-formats-note">
        Want the full breakdown? Open the app to see live browser support, or check the{' '}
        <a href="#/docs">documentation</a> for more details.
      </p>
    </section>
  );
}

function InstallSection() {
  const [activeTab, setActiveTab] = useState(0);
  const { platform, steps } = INSTALL_STEPS[activeTab] ?? INSTALL_STEPS[0];

  return (
    <section className="landing-section install-section">
      <div className="section-header">
        <h2>Install the browser version</h2>
        <p className="hero-text">
          Pin the browser converter to your home screen or desktop for quick access. This is
          separate from the <a href={DOWNLOADS_LINK}>Windows and Mac desktop apps</a>,
          which include batch conversion and additional media tools.
        </p>
      </div>
      <div className="tab-bar" role="tablist">
        {INSTALL_STEPS.map(({ platform: p }, i) => (
          <button
            key={p}
            id={`tab-install-${i}`}
            role="tab"
            aria-selected={activeTab === i}
            aria-controls={`tabpanel-install-${i}`}
            className={`tab-btn${activeTab === i ? ' tab-btn--active' : ''}`}
            onClick={() => setActiveTab(i)}
          >
            {p}
          </button>
        ))}
      </div>
      <div
        id={`tabpanel-install-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`tab-install-${activeTab}`}
        className="install-tabpanel"
      >
        <h3>{platform}</h3>
        <ol className="install-steps-list">
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function LaunchVideo() {
  const [videoError, setVideoError] = useState(false);

  return (
    <section className="landing-launch" aria-labelledby="launch-heading">
      <div className="landing-launch-heading">
        <div>
          <h2 id="launch-heading">A little less file friction.<br />A lot more desktop power.</h2>
          <p>Meet LocalMorph for Windows in 30 seconds. A quick look at the real app, with a little room to breathe.</p>
        </div>
        <a href={desktopDownloads.windows.url} target="_blank" rel="noreferrer">
          Get it from the Microsoft Store <span aria-hidden="true">→</span>
        </a>
      </div>
      <video
        className="landing-launch-video"
        controls
        playsInline
        preload="none"
        poster="/media/localmorph-windows-poster.webp"
        src={LAUNCH_VIDEO_URL}
        aria-label="LocalMorph for Windows launch video"
        aria-describedby="launch-video-description"
        onError={() => setVideoError(true)}
      >
        <track kind="captions" src="/media/localmorph-windows-launch.vtt" srcLang="en" label="English" />
        Your browser does not support this video. <a href={LAUNCH_VIDEO_URL}>Download the MP4</a>.
      </video>
      <div className="landing-launch-meta">
        <p id="launch-video-description">30 seconds · Music, no voiceover · Captions available</p>
        <a href={LAUNCH_VIDEO_URL} download>Download the launch video (MP4)</a>
      </div>
      {videoError && (
        <p role="status">
          The video could not be loaded. Try the MP4 download above, or read the transcript below.
        </p>
      )}
      <details className="landing-launch-transcript">
        <summary>Read the video transcript</summary>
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
    </section>
  );
}

function DesktopDownloads() {
  return (
    <section className="landing-downloads" id={DOWNLOADS_ID} tabIndex={-1} aria-labelledby="downloads-heading">
      <h2 id="downloads-heading">Download LocalMorph</h2>
      <div className="landing-download-options">
        {Object.values(desktopDownloads).map(({ name, store, url, requirements, setup }) => (
          <article key={name}>
            <h3>LocalMorph for {name}</h3>
            <p>{requirements} {setup}</p>
            <a href={url} target="_blank" rel="noreferrer">
              Get it from the {store} <span aria-hidden="true">→</span>
            </a>
          </article>
        ))}
      </div>
    </section>
  );
}

function LandingPage({ onOpenApp }: { onOpenApp: () => void }) {
  const platform = detectDesktopPlatform(navigator);
  const download = platform ? desktopDownloads[platform] : null;
  const otherPlatform = platform === 'mac' ? desktopDownloads.windows.name : desktopDownloads.mac.name;

  useEffect(() => {
    // The browser may resolve the fragment before React mounts the landing page.
    if (window.location.hash === DOWNLOADS_LINK) {
      const downloads = document.getElementById(DOWNLOADS_ID);
      downloads?.focus({ preventScroll: true });
      downloads?.scrollIntoView();
    }
  }, []);

  return (
    <main className="landing-page">
      <header className="landing-topbar">
        <a className="brand brand-link" href="#">
          <LogoIcon size={28} />
          {APP_NAME}
        </a>
        <nav className="landing-nav" aria-label="Main navigation">
          <a href={DOWNLOADS_LINK}>Downloads</a>
          <a href="#/docs">Guide</a>
          <button className="landing-nav-action" onClick={onOpenApp}>
            Open web converter
          </button>
        </nav>
      </header>

      <section className="landing-hero">
        <div className="landing-copy">
          <h1>Your files.<br />Your computer.<br /><span>On Windows &amp; Mac.</span></h1>
          <p>
            Meet the official LocalMorph desktop app. Convert video, audio, and images, work through
            a whole batch, and trim clips. Your files stay on your device, not a conversion server.
          </p>
          <div className="landing-actions">
            {download && (
              <a className="landing-primary-action" href={download.url} target="_blank" rel="noreferrer">
                Get LocalMorph for {download.name}
              </a>
            )}
            <button className={download ? 'landing-browser-action' : 'landing-primary-action'} onClick={onOpenApp}>
              Use in your browser <span aria-hidden="true">→</span>
            </button>
          </div>
          <a className="landing-download-link" href={DOWNLOADS_LINK}>
            {download ? `See the ${otherPlatform} download` : 'See Windows and Mac downloads'}
          </a>
          {download && (
            <p className="landing-setup-note">
              Available on the {download.store}. {download.requirements} {download.setup}
            </p>
          )}
          <div className="landing-example">
            <span>PNG</span>
            <i aria-hidden="true" />
            <strong>WEBP</strong>
            <small>one of many possibilities</small>
          </div>
        </div>

        <figure className="route-board">
          <figcaption className="route-board-header">
            <span>A desktop conversion</span>
            <b>On your device</b>
          </figcaption>
          <dl className="route-file route-file-source">
            <dt>Input</dt>
            <dd>
              <strong>coastal-walk.mov</strong>
              <small>Your original clip</small>
            </dd>
          </dl>
          <div className="route-line" aria-hidden="true">
            <span />
            <i />
            <span />
          </div>
          <dl className="route-engine">
            <dt>Selected engine</dt>
            <dd>
              <strong>{download ? `LocalMorph for ${download.name}` : 'LocalMorph desktop'}</strong>
              <small>{download?.setup ?? 'Powered by FFmpeg'}</small>
            </dd>
          </dl>
          <dl className="route-file route-file-output">
            <dt>Output</dt>
            <dd>
              <strong>coastal-walk.mp4</strong>
              <small>The format you need, saved locally</small>
            </dd>
          </dl>
        </figure>
      </section>

      <section className="landing-assurances" aria-label="LocalMorph assurances">
        <div>
          <strong>Stays on your device</strong>
          <p>Your media is processed locally, without uploading it to a conversion server.</p>
        </div>
        <div>
          <strong>Built for the whole batch</strong>
          <p>Add files or folders, choose your output, and follow the queue in the desktop app.</p>
        </div>
        <div>
          <strong>More than a format change</strong>
          <p>Preview, trim, extract audio, and prepare clips for whatever comes next.</p>
        </div>
      </section>

      <DesktopDownloads />

      <LaunchVideo />

      <section className="landing-lanes">
        <div className="landing-section-intro">
          <h2>Made for the conversions that interrupt your day.</h2>
          <p>
            The desktop app brings quick presets and hands-on media tools together, with
            conversion that stays on your computer.
          </p>
        </div>
        <div className="conversion-lanes">
          <article>
            <span>01</span>
            <div>
              <h3>A batch, not one file at a time</h3>
              <p>Add photos or whole folders and convert compatible files together.</p>
            </div>
            <strong>PNG → WebP</strong>
          </article>
          <article>
            <span>02</span>
            <div>
              <h3>Keep the part that matters</h3>
              <p>Trim a clip, extract its audio, or choose the audio tracks you want to keep.</p>
            </div>
            <strong>Video → MP3</strong>
          </article>
          <article>
            <span>03</span>
            <div>
              <h3>Ready for your next share</h3>
              <p>Choose a sharing preset, join compatible clips, or split a video into shorter parts.</p>
            </div>
            <strong>MOV → MP4</strong>
          </article>
        </div>
      </section>

      <section className="landing-bridge">
        <div>
          <h2>Prefer a browser tab? You&apos;re already here.</h2>
        </div>
        <div>
          <p>
            The browser converter is still here, with no installation needed for supported formats.
            For broader format support, optionally pair LocalMorph Bridge with FFmpeg on the same device.
          </p>
          <button className="landing-secondary-action" onClick={onOpenApp}>Open web converter</button>
          <a href="#/docs">Explore browser formats and bridge setup <span aria-hidden="true">→</span></a>
        </div>
      </section>

      <Footer />
    </main>
  );
}

function LegalLayout({
  title,
  summary,
  children,
}: {
  title: string;
  summary: string;
  children: ReactNode;
}) {
  return (
    <main className="page">
      <header className="topbar">
        <a className="brand brand-link" href="#">
          <LogoIcon size={28} />
          {APP_NAME}
        </a>
        <nav className="nav-actions">
          <a className="text-link" href="#/app">
            Open converter
          </a>
          <HamburgerMenu />
        </nav>
      </header>

      <section className="legal-shell">
        <article className="card legal-card">
          <h1>{title}</h1>
          <p className="legal-summary">{summary}</p>
          {children}
        </article>
      </section>

      <Footer />
    </main>
  );
}

function PrivacyPage() {
  return (
    <LegalLayout
      title="Privacy Policy"
      summary={`${APP_NAME} is built for local conversion. This policy explains what stays on your device in the browser, the optional bridge, and the Windows and Mac desktop apps, plus what limited technical data hosting providers may process.`}
    >
      <section>
        <h2>1. Local file processing</h2>
        <p>
          Files selected in {APP_NAME} are processed on your device. Browser routes keep them in
          the browser tab. If you explicitly connect LocalMorph Bridge, the browser sends them to
          that authenticated loopback process on the same device for FFmpeg conversion. The app
          does not upload files to a managed application server.
        </p>
      </section>

      <section>
        <h2>2. Information the app uses while running</h2>
        <p>
          While you use the converter, the app may read file metadata that is available in the
          browser, such as the file name, size, and MIME type, so it can show route selection,
          progress, and output details.
        </p>
        <p>
          That information is used only within the running browser session unless your browser or an
          extension stores it separately.
        </p>
      </section>

      <section>
        <h2>3. Hosting and technical logs</h2>
        <p>
          If this site is hosted on a platform such as GitHub Pages, the hosting provider may
          collect standard technical logs like IP address, user agent, request time, and referrer as
          part of delivering the site. Those logs are outside the in-browser conversion flow and are
          governed by the hosting provider&apos;s own policies.
        </p>
      </section>

      <section>
        <h2>4. Local environment considerations</h2>
        <p>
          {APP_NAME} can use browser-native APIs or an optional LocalMorph Bridge. Output quality,
          codec support, and conversion availability may vary by browser version, OS, installed
          media components, and the FFmpeg available to the bridge.
        </p>
        <ul>
          <li>Your files remain on your device in both browser and bridge workflows.</li>
          <li>
            The bridge uses a per-launch pairing token and retains temporary job files for up to one
            hour after a conversion completes, fails, or is canceled.
          </li>
          <li>Different browsers may support different output formats and codecs.</li>
          <li>Large files may fail based on device memory and browser limits.</li>
        </ul>
      </section>

      <section>
        <h2>5. Desktop apps for Windows and Mac</h2>
        <p>
          {APP_NAME} for Windows (Microsoft Store) and Mac (Mac App Store) convert files on your
          computer. They have no accounts, analytics, advertising, or crash-reporting services,
          and they do not upload your files or send us any information. The Mac App Store edition
          has no network access at all.
        </p>
        <p>The apps keep the following only on your computer, in their private app storage:</p>
        <ul>
          <li>
            Conversion history: original and result file paths, formats, options, sizes, and times,
            so you can reopen or repeat a conversion. Removing an entry does not delete any file.
          </li>
          <li>Preferences such as the theme, output folder, and last-used formats.</li>
          <li>
            On Mac, file and folder access permissions you grant, so the app can keep using them
            after it restarts.
          </li>
          <li>
            A local diagnostics log with file paths and error details. It is never sent anywhere;
            review it before sharing it in a support request.
          </li>
          <li>Temporary working files, which are removed after each conversion.</li>
        </ul>
        <p>
          The Mac edition includes FFmpeg and FFprobe. The Windows edition uses FFmpeg, FFprobe,
          and other tools you install separately, for example with Windows Package Manager; those
          tools and services have their own licenses and privacy policies. Updates come only
          through the Microsoft Store or the Mac App Store. Links to our website, support, or tool
          documentation open in your browser only when you click them. Uninstalling the app
          removes its private storage but not files you converted.
        </p>
      </section>

      <section>
        <h2>6. Cookies and storage</h2>
        <p>
          {APP_NAME} does not require an account and does not intentionally rely on advertising
          cookies. The current app experience primarily uses in-memory session state while the page
          is open.
        </p>
      </section>

      <section>
        <h2>7. Your choices</h2>
        <p>
          You can stop using the app at any time by closing the page. You should avoid using the app
          with sensitive files unless you have reviewed the hosting setup and browser environment.
        </p>
      </section>
    </LegalLayout>
  );
}

function TermsPage() {
  return (
    <LegalLayout
      title="Terms of Use"
      summary={`These terms govern access to ${APP_NAME}. They are meant to set expectations for acceptable use, output limitations, and liability for a browser-based file conversion tool.`}
    >
      <section>
        <h2>1. Use of the service</h2>
        <p>
          {APP_NAME} is provided as a browser-based file conversion tool. You may use it only in
          compliance with applicable law and only for content you have the right to process.
        </p>
      </section>

      <section>
        <h2>2. Your content and permissions</h2>
        <p>
          You are responsible for the files you choose to convert and for confirming that you have
          the rights, licenses, consents, and permissions needed to use and transform them.
        </p>
      </section>

      <section>
        <h2>3. Acceptable use</h2>
        <ul>
          <li>Do not use the app for unlawful, infringing, or abusive activity.</li>
          <li>Do not attempt to interfere with the site, hosting platform, or other users.</li>
          <li>
            Do not rely on the app for regulated, safety-critical, or guaranteed archival workflows.
          </li>
        </ul>
      </section>

      <section>
        <h2>4. Browser and output limitations</h2>
        <p>
          Conversion behavior depends on browser capabilities, codecs, file formats, memory limits,
          and device constraints. Some conversions may fail, be lossy, or produce different results
          across browsers and devices.
        </p>
      </section>

      <section>
        <h2>5. No warranty</h2>
        <p>
          {APP_NAME} is provided on an &quot;as is&quot; and &quot;as available&quot; basis without warranties of any
          kind, whether express or implied, including warranties of merchantability, fitness for a
          particular purpose, non-infringement, availability, or accuracy of output.
        </p>
      </section>

      <section>
        <h2>6. Limitation of liability</h2>
        <p>
          To the maximum extent permitted by law, the app owner and contributors are not liable for
          any indirect, incidental, special, consequential, or punitive damages, or for any loss of
          data, profits, goodwill, or business interruption arising from your use of the app.
        </p>
      </section>

      <section>
        <h2>7. Changes</h2>
        <p>
          These terms may be updated as the product evolves. Continued use of the app after changes
          are published means you accept the revised terms.
        </p>
      </section>
    </LegalLayout>
  );
}

type BridgePlatform = 'windows' | 'macos' | 'linux';

const bridgePlatformGuides: Record<
  BridgePlatform,
  { label: string; instructions: string; command: string }
> = {
  windows: {
    label: 'Windows',
    instructions:
      'Install the .NET 10 SDK and FFmpeg with Winget, then start the bridge in PowerShell or Windows Terminal.',
    command: `winget install --id Microsoft.DotNet.SDK.10 -e --source winget
winget install --id Gyan.FFmpeg.Shared -e --source winget
dnx LocalMorph.Bridge`,
  },
  macos: {
    label: 'macOS',
    instructions:
      'Install the .NET SDK and FFmpeg with Homebrew, verify the SDK reports version 10, then start the bridge.',
    command: `brew install --cask dotnet-sdk
brew install ffmpeg
dotnet --version
dnx LocalMorph.Bridge`,
  },
  linux: {
    label: 'Linux',
    instructions:
      'Install the .NET 10 SDK and FFmpeg packages for your distribution, then start the bridge.',
    command: `sudo apt install dotnet-sdk-10.0 ffmpeg
dnx LocalMorph.Bridge`,
  },
};

const bridgePlatforms = Object.keys(bridgePlatformGuides) as BridgePlatform[];

function BridgeInstallGuide() {
  const [platform, setPlatform] = useState<BridgePlatform>('windows');

  function selectPlatform(nextPlatform: BridgePlatform) {
    setPlatform(nextPlatform);
    document.getElementById(`bridge-tab-${nextPlatform}`)?.focus();
  }

  function handlePlatformKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentPlatform: BridgePlatform) {
    const currentIndex = bridgePlatforms.indexOf(currentPlatform);
    let nextIndex = currentIndex;

    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % bridgePlatforms.length;
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + bridgePlatforms.length) % bridgePlatforms.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = bridgePlatforms.length - 1;
    if (nextIndex === currentIndex) return;

    event.preventDefault();
    selectPlatform(bridgePlatforms[nextIndex]);
  }

  return (
    <section className="bridge-install-guide">
      <h2>3. Install Local FFmpeg Bridge</h2>
      <p>
        The bridge is optional. It runs as a .NET tool when you need a format the browser cannot
        convert well; browser conversion works without any installation.
      </p>
      <BridgeLaunchActions />
      <p className="bridge-download-note">
        <a href="https://dotnet.microsoft.com/download/dotnet/10.0" target="_blank" rel="noreferrer">
          Download the .NET 10 SDK
        </a>{' '}
        or use the platform commands below. Linux package availability depends on your distribution; see the{' '}
        <a href="https://learn.microsoft.com/dotnet/core/install/linux" target="_blank" rel="noreferrer">
          official Linux installation guide
        </a>
        .
      </p>
      <div className="bridge-platform-tabs">
        <div role="tablist" aria-label="Bridge setup operating system">
          {bridgePlatforms.map((option) => (
            <button
              key={option}
              type="button"
              role="tab"
              aria-selected={platform === option}
              aria-controls={`bridge-guide-${option}`}
              id={`bridge-tab-${option}`}
              tabIndex={platform === option ? 0 : -1}
              className={platform === option ? 'is-active' : ''}
              onClick={() => selectPlatform(option)}
              onKeyDown={(event) => handlePlatformKeyDown(event, option)}
            >
              {bridgePlatformGuides[option].label}
            </button>
          ))}
        </div>
        {bridgePlatforms.map((option) => {
          const guide = bridgePlatformGuides[option];
          return (
            <div
              key={option}
              id={`bridge-guide-${option}`}
              role="tabpanel"
              aria-labelledby={`bridge-tab-${option}`}
              className="bridge-platform-panel"
              hidden={platform !== option}
            >
              <p>{guide.instructions}</p>
              <pre>
                <code>{guide.command}</code>
              </pre>
            </div>
          );
        })}
      </div>
      <p>
        The bridge prints a new <code>LOCALMORPH_BRIDGE=...</code> line every time it starts. Paste
        that complete line into the converter&apos;s Bridge startup line field, then choose{' '}
        <strong>Connect bridge</strong>. Keep the token private and pair again after restarting the bridge.
      </p>
      <p>
        <a
          className="bridge-guide-link"
          href="https://www.nuget.org/packages/LocalMorph.Bridge"
          target="_blank"
          rel="noreferrer"
        >
          Open the LocalMorph Bridge package
        </a>
      </p>
    </section>
  );
}

function DocsPage() {
  return (
      <LegalLayout
        title="Documentation"
        summary={`${APP_NAME} converts images, audio, and video on your device. Choose the Windows or Mac desktop app, or use the browser converter.`}
      >
      <section>
        <h2>Get the Windows desktop app</h2>
        <p>
          The <a href={desktopDownloads.windows.url} target="_blank" rel="noreferrer">official LocalMorph app on the Microsoft Store</a>{' '}
          supports batch conversion, quick presets, media previews, trimming, audio extraction,
          compatible-clip joining, and video splitting. Conversion runs on your PC.
        </p>
        <p>
          FFmpeg and FFprobe are not included in the Store package. Open the desktop app&apos;s
          Tools page for WinGet installation or manual setup guidance. Some formats need additional
          tools or Windows codecs. The browser and optional bridge workflow is documented below;
          installing the desktop app does not require setting up the browser bridge.
        </p>
      </section>
      <section>
        <h2>Get the Mac desktop app</h2>
        <p>
          Get <a href={desktopDownloads.mac.url} target="_blank" rel="noreferrer">LocalMorph from the Mac App Store</a>.{' '}
          {desktopDownloads.mac.requirements} {desktopDownloads.mac.setup}
        </p>
      </section>
      <section>
        <h2>1. Supported formats</h2>
        <p>
          {APP_NAME} supports the following file types. Exact output availability depends on your
          browser and the codecs it has installed.
        </p>
        <h3>Images</h3>
        <ul>
          <li>
            <strong>PNG (.png)</strong> — lossless raster format; exported via the Canvas{' '}
            <code>toBlob</code> API in all modern browsers.
          </li>
          <li>
            <strong>JPEG (.jpg)</strong> — lossy raster format with adjustable quality; supported
            via Canvas in all modern browsers.
          </li>
          <li>
            <strong>WebP (.webp)</strong> — modern format with both lossy and lossless modes;
            supported in Chrome, Edge, Firefox, and recent Safari via Canvas.
          </li>
          <li>
            <strong>AVIF (.avif)</strong> — next-generation format with excellent compression;
            Canvas support varies by browser version.
          </li>
        </ul>
        <h3>Audio</h3>
        <ul>
          <li>
            <strong>WebM Opus (.webm)</strong> — open container with the Opus codec; supported
            natively in most browsers via the MediaRecorder API.
          </li>
          <li>
            <strong>Ogg Opus (.ogg)</strong> — alternative container for Opus audio; MediaRecorder
            support varies by browser.
          </li>
          <li>
            <strong>MP4 Audio (.m4a)</strong> — AAC audio in an MP4 container; typically requires
            browser support for MP4 recording.
          </li>
        </ul>
        <h3>Video</h3>
        <ul>
          <li>
            <strong>WebM VP8+Opus (.webm)</strong> — open video format; MediaRecorder support is
            broad across Chrome and Firefox.
          </li>
          <li>
            <strong>WebM VP9+Opus (.webm)</strong> — higher-efficiency WebM variant; support varies
            by browser.
          </li>
          <li>
            <strong>MP4 H.264+AAC (.mp4)</strong> — widely compatible format; available only when
            your browser supports MP4 recording.
          </li>
        </ul>
      </section>

      <section>
        <h2>2. How conversion works</h2>
        <p>
          {APP_NAME} checks the selected format and available local conversion paths. It uses a
          connected Local FFmpeg Bridge when selected, otherwise it runs a browser-native conversion
          or reports that the format is unavailable.
        </p>
        <h3>Native browser route</h3>
        <p>
          For images, the app draws your file onto an HTML canvas element and exports it in the
          target format using the browser&apos;s built-in <code>toBlob</code> API. This is fast,
          requires no additional downloads, and keeps all data on your device.
        </p>
        <p>
          For audio and video, the app decodes your source file using an HTML media element and
          pipes the stream into the MediaRecorder API, which re-encodes it in the selected format.
          This path works well for WebM output in Chrome and Firefox.
        </p>
        <h3>Local FFmpeg Bridge route</h3>
        <p>
          LocalMorph Bridge is a separately started, lightweight companion that detects an FFmpeg
          installation on your device. Pair it with the loopback URL and one-time token shown at
          startup. Selected files are sent only to the authenticated bridge on your device, which
          runs FFmpeg and returns the output to the browser.
        </p>
      </section>

      <BridgeInstallGuide />

      <section>
        <h2>4. Conversion route status</h2>
        <p>
          The converter shows a route indicator before and during conversion so you always know
          which path is active:
        </p>
        <ul>
          <li>
            <strong>Native browser path</strong> — the selected format is supported directly by
            your browser with no additional modules required.
          </li>
          <li>
            <strong>Audio encoder path</strong> — MP3 and WAV audio outputs are processed with a
            local software encoder running in your browser tab, including extraction from video.
          </li>
          <li>
            <strong>Local FFmpeg Bridge</strong> — the selected file is converted by FFmpeg through
            a paired loopback companion on this device.
          </li>
          <li>
            <strong>Waiting for input / Unsupported</strong> — conversion cannot run until a
            compatible file and output format are selected.
          </li>
        </ul>
        <p>
          Trim controls let you select a start and end time for audio and video conversions.
          Channel mode lets you choose mono or stereo output for MP3 and WAV exports.
        </p>
      </section>

      <section>
        <h2>5. Browser requirements</h2>
        <p>
          {APP_NAME} requires a modern browser released in the last two to three years. The
          following capabilities are used:
        </p>
        <ul>
          <li>
            <strong>Canvas API</strong> — required for all image conversions.
          </li>
          <li>
            <strong>MediaRecorder API</strong> — required for the native audio and video route.
          </li>
          <li>
            <strong>Blob and URL APIs</strong> — used for generating download links and previewing
            output in the browser.
          </li>
          <li>
            <strong>LocalMorph Bridge (optional)</strong> — requires a separately started bridge
            and an FFmpeg executable on its PATH.
          </li>
        </ul>
        <p>
          Chrome, Edge, and Firefox provide the broadest format coverage. Safari supports images and
          some audio formats natively but has more limited MediaRecorder codec support.
        </p>
      </section>

      <section>
        <h2>6. Privacy and data flow</h2>
        <p>
          Files are never sent to a managed application server as part of conversion. Browser routes
          process them in the tab; bridge routes send them only to the paired loopback process on the
          same device for temporary FFmpeg processing.
        </p>
        <p>
          See the <a href="#/privacy">Privacy Policy</a> for the full data handling disclosure.
        </p>
      </section>
    </LegalLayout>
  );
}

export default function App() {
  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = converterStyles;
    document.head.append(style);
    return () => style.remove();
  }, []);

  const [page, setPage] = useState<Page>(() => getInitialPage());
  const [activeStep, setActiveStep] = useState<ConverterStep>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [quality, setQuality] = useState(0.9);
  const [status, setStatus] = useState('Select a file to begin.');
  const [statusDetail, setStatusDetail] = useState('Load a file and the converter will start reporting activity here.');
  const [progress, setProgress] = useState(0);
  const [statusMode, setStatusMode] = useState<StatusMode>('idle');
  const [result, setResult] = useState<ConversionResult | null>(null);
  const [downloadUrl, setDownloadUrl] = useState('');
  const [capabilities, setCapabilities] = useState<CapabilityReport | null>(null);
  const [bridgeConnection, setBridgeConnection] = useState<BridgeConnection | null>(null);
  const [bridgeHealth, setBridgeHealth] = useState<BridgeHealth | null>(null);
  const [bridgeState, setBridgeState] = useState<BridgeState>('disconnected');
  const [bridgeUrl, setBridgeUrl] = useState('');
  const [bridgeToken, setBridgeToken] = useState('');
  const [bridgeDetail, setBridgeDetail] = useState('');
  const [routePreference, setRoutePreference] = useState<'auto' | 'browser'>('auto');
  const [busy, setBusy] = useState(false);
  const [cancelRequested, setCancelRequested] = useState(false);
  const [activityLog, setActivityLog] = useState<ActivityEntry[]>([]);
  const [logOpen, setLogOpen] = useState(false);
  const [statusSource, setStatusSource] = useState<'native' | 'encoder' | 'bridge' | undefined>();
  const [lastActivityAt, setLastActivityAt] = useState(() => Date.now());
  const progressRef = useRef(0);
  const activeAbortController = useRef<AbortController | null>(null);

  const mediaType: MediaKind = classifyMediaType(file);
  const targetOptions = useMemo(() => targetFormatsFor(mediaType), [mediaType]);
  const targetOptionsWithSupport = useMemo(() => {
    const bridgeTargets = new Set(bridgeHealth?.supportedTargets ?? []);
    return targetOptions.map((option) => {
      const browserSupported = isTargetMimeSupported(option.value, capabilities);
      const bridgeTargetMime = normalizeBridgeTargetMime(option.value);
      const bridgeSupported =
        bridgeState === 'available' && bridgeTargetMime !== null && bridgeTargets.has(bridgeTargetMime);
      return {
        ...option,
        browserSupported,
        bridgeSupported,
        supported: browserSupported || (routePreference === 'auto' && bridgeSupported),
      };
    });
  }, [bridgeHealth, bridgeState, capabilities, routePreference, targetOptions]);
  const [targetMime, setTargetMime] = useState('');
  const [outputBaseName, setOutputBaseName] = useState('');
  const [imageWidth, setImageWidth] = useState('');
  const [imageHeight, setImageHeight] = useState('');
  const [keepAspectRatio, setKeepAspectRatio] = useState(true);
  const [trimStart, setTrimStart] = useState('');
  const [trimEnd, setTrimEnd] = useState('');
  const [channelMode, setChannelMode] = useState('auto');
  const [videoEncodingSpeed, setVideoEncodingSpeed] = useState<'fast' | 'balanced' | 'quality'>('balanced');
  const [videoFrameRate, setVideoFrameRate] = useState('');
  const [audioBitrate, setAudioBitrate] = useState('');
  const [audioSampleRate, setAudioSampleRate] = useState('');
  const [wavBitDepth, setWavBitDepth] = useState<16 | 24 | 32>(16);

  useEffect(() => {
    const onHashChange = () => setPage(getPageFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    document.title = titleForPage(page);
    const description = descriptionForPage(page);
    const canonical = canonicalForPage(page);
    const title = titleForPage(page);

    setMetaTag('description', description);
    setMetaTag('og:title', title, true);
    setMetaTag('og:description', description, true);
    setMetaTag('og:url', canonical, true);
    setMetaTag('twitter:title', title);
    setMetaTag('twitter:description', description);
    setMetaTag('twitter:url', canonical);
    setCanonicalTag(canonical);
  }, [page]);

  useEffect(() => {
    setCapabilities(detectCapabilities());
  }, []);

  useEffect(() => {
    setTargetMime((currentTarget) => {
      const currentOption = targetOptionsWithSupport.find((option) => option.value === currentTarget);
      if (currentOption?.supported) return currentTarget;

      const firstSupported = targetOptionsWithSupport.find((option) => option.supported);
      return firstSupported?.value ?? targetOptionsWithSupport[0]?.value ?? '';
    });
  }, [targetOptionsWithSupport]);

  useEffect(() => {
    if (!result) {
      setDownloadUrl('');
      return undefined;
    }

    const url = URL.createObjectURL(result.blob);
    setDownloadUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [result]);

  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  useEffect(() => {
    if (!busy || statusMode !== 'working') return;

    const interval = window.setInterval(() => {
      const silenceMs = Date.now() - lastActivityAt;
      if (silenceMs < 10_000) return;
      const silenceSec = Math.round(silenceMs / 1000);
      setStatusDetail(`Conversion is still running (no output for ${silenceSec}s).`);
    }, 4000);

    return () => window.clearInterval(interval);
  }, [busy, lastActivityAt, statusMode]);
  const requestedOptions = useMemo<ConversionOptions>(
    () => ({
      outputBaseName: outputBaseName.trim(),
      image: {
        width: parsePositiveInteger(imageWidth),
        height: parsePositiveInteger(imageHeight),
        keepAspectRatio,
      },
      media: {
        trimStart: parseFloat(trimStart) || 0,
        trimEnd: parseFloat(trimEnd) || 0,
        channelMode: channelMode as 'auto' | 'mono' | 'stereo',
        videoEncodingSpeed,
        videoFrameRate: parsePositiveInteger(videoFrameRate),
        audioBitrate: parsePositiveInteger(audioBitrate),
        audioSampleRate: parsePositiveInteger(audioSampleRate),
        wavBitDepth,
      },
    }),
    [
      audioBitrate,
      audioSampleRate,
      channelMode,
      imageHeight,
      imageWidth,
      keepAspectRatio,
      outputBaseName,
      trimStart,
      trimEnd,
      videoEncodingSpeed,
      videoFrameRate,
      wavBitDepth,
    ],
  );
  const selectedTargetOption = useMemo(
    () => targetOptionsWithSupport.find((option) => option.value === targetMime),
    [targetMime, targetOptionsWithSupport],
  );
  const browserTargetSupported = selectedTargetOption?.browserSupported ?? false;
  const bridgeTargetSupported = selectedTargetOption?.bridgeSupported ?? false;
  const selectedOptions = useMemo(
    () => describeSelectedOptions(mediaType, requestedOptions, targetMime),
    [mediaType, requestedOptions, targetMime],
  );
  const selectedAdjustments = useMemo(
    () => selectedOptions.filter((entry) => !entry.startsWith('Save as ')),
    [selectedOptions],
  );
  const outputFileName = file && targetMime ? buildOutputName(file.name, targetMime, outputBaseName) : '—';
  const resultOutputName = result && file && targetMime ? buildOutputName(file.name, targetMime, outputBaseName) : result?.outputName ?? '';

  const resolvedRoute = useMemo(
    () =>
      resolveRoute({
        file,
        mediaType,
        targetMime,
        browserTargetSupported,
        bridgeTargetSupported,
        bridgeAvailable: bridgeState === 'available',
        routePreference,
      }),
    [
      bridgeState,
      bridgeTargetSupported,
      browserTargetSupported,
      file,
      mediaType,
      routePreference,
      targetMime,
    ],
  );
  const routeDecision = resolvedRoute.decision;
  const recommendedTargetLabel = useMemo(
    () => targetOptionsWithSupport.find((option) => option.supported)?.label,
    [targetOptionsWithSupport],
  );
  const routeReason = useMemo(() => {
    if (resolvedRoute.decision === 'blocked' && file && targetMime && !browserTargetSupported) {
      if (recommendedTargetLabel) {
        return `This output format is not available in your browser. Try ${recommendedTargetLabel}.`;
      }
      return 'No compatible output format is available in your browser for this file type.';
    }

    return resolvedRoute.reason;
  }, [browserTargetSupported, file, recommendedTargetLabel, resolvedRoute, targetMime]);
  const routeSource = resolvedRoute.source;
  const routeDisplayLabel = routeLabel(routeDecision);

  const canConvert = Boolean(file && targetMime && routeDecision !== 'blocked');
  const uploadSupportSummary = useMemo(() => {
    if (!file) return 'Select a file to preview supported output formats.';
    const lowerName = file.name.toLowerCase();
    const isHeicLike =
      file.type.includes('heic') ||
      file.type.includes('heif') ||
      lowerName.endsWith('.heic') ||
      lowerName.endsWith('.heif');

    const supportedLabels = targetOptionsWithSupport
      .filter((option) => option.supported)
      .map((option) => option.label.replace(/\s*\(.*?\)$/, ''));

    if (!supportedLabels.length) {
      return 'No compatible output formats detected for this file type. Connect LocalMorph Bridge to use local FFmpeg.';
    }

    if (isHeicLike) {
      return `Supported outputs: ${supportedLabels.join(', ')}. HEIC/HEIF input is decoded locally before export.`;
    }

    const bridgeSuffix =
      bridgeState === 'available' && routePreference === 'auto'
        ? ' Local FFmpeg Bridge is connected and preferred.'
        : '';
    return `Supported outputs: ${supportedLabels.join(', ')}.${bridgeSuffix}`;
  }, [bridgeState, file, routePreference, targetOptionsWithSupport]);
  const retryTargetOption = useMemo(
    () =>
      retryTargetFor({
        mediaType,
        currentTargetMime: targetMime,
        supportedOptions: targetOptionsWithSupport,
      }),
    [mediaType, targetMime, targetOptionsWithSupport],
  );
  const canTryDifferentFormat = Boolean(retryTargetOption);
  const stepOrder: ConverterStep[] = ['upload', 'settings', 'converting', 'results'];
  const activeStepIndex = stepOrder.indexOf(activeStep);
  const wizardSteps: WizardStep[] = stepOrder.map((step, index) => ({
    id: step,
    label:
      step === 'upload'
        ? 'Choose file'
        : step === 'settings'
          ? 'Set options'
          : step === 'converting'
            ? 'Convert locally'
            : 'Preview & download',
    state: index < activeStepIndex ? 'done' : index === activeStepIndex ? 'current' : 'pending',
  }));
  const statusIndicator = useMemo(() => statusCopyFor(statusMode), [statusMode]);
  const recentMilestones = useMemo(
    () =>
      [...activityLog]
        .filter((entry) => entry.variant === 'milestone')
        .slice(-3)
        .reverse(),
    [activityLog],
  );
  const rawOutputEntries = useMemo(
    () => activityLog.filter((entry) => entry.variant === 'raw').slice(-MAX_RAW_OUTPUT_ENTRIES),
    [activityLog],
  );
  const liveStatusDetail = statusDetail || statusIndicator.detail;
  const sizeChange = useMemo(
    () => (file && result ? describeSizeChange(file.size, result.blob.size) : null),
    [file, result],
  );
  const sizeGuidance = useMemo(
    () =>
      file && result
        ? sizeChangeGuidance({
            inputFile: file,
            outputMime: result.blob.type || targetMime,
            result,
          })
        : '',
    [file, result, targetMime],
  );

  function initializeForFile(nextFile: File | null) {
    setResult(null);
    setFile(nextFile);
    setProgress(0);
    setOutputBaseName(nextFile ? stripExtension(nextFile.name) : '');
    setImageWidth('');
    setImageHeight('');
    setKeepAspectRatio(true);
    setTrimStart('');
    setTrimEnd('');
    setChannelMode('auto');
    setVideoEncodingSpeed('balanced');
    setVideoFrameRate('');
    setAudioBitrate('');
    setAudioSampleRate('');
    setWavBitDepth(16);
    setStatus(nextFile ? 'File loaded. Configure your output format.' : 'Select a file to begin.');
    setStatusDetail(
      nextFile
        ? 'Choose an output format to see the live route and progress details.'
        : 'Load a file and the converter will start reporting activity here.',
    );
    setStatusMode(nextFile ? 'ready' : 'idle');
    setStatusSource(undefined);
    setCancelRequested(false);
    setLogOpen(false);
    setLastActivityAt(Date.now());
    setActivityLog(
      nextFile
        ? [
            {
              id: 1,
              message: `Loaded ${nextFile.name} (${formatBytes(nextFile.size)})`,
              detail: 'File metadata is ready and the browser can configure the conversion route.',
              progress: 0,
              tone: 'info',
              timestamp: formatEventTime(new Date()),
              variant: 'milestone',
            },
            {
              id: 2,
              message: 'Configure your output format and start conversion when ready.',
              detail: 'The live progress view will update as soon as the conversion begins.',
              progress: 0,
              tone: 'info',
              timestamp: formatEventTime(new Date()),
              variant: 'milestone',
            },
          ]
        : [],
    );
    setActiveStep(nextFile ? 'settings' : 'upload');
  }

  function restartConverter() {
    if (busy) return;
    setQuality(0.9);
    initializeForFile(null);
  }

  function goBackToUploadStep() {
    if (busy) return;
    setActiveStep('upload');
  }

  function goToSettingsStep() {
    if (!file || busy) return;
    setActiveStep('settings');
  }

  function clearBridgeConnection() {
    setBridgeConnection(null);
    setBridgeHealth(null);
    setBridgeState('disconnected');
    setBridgeDetail('');
  }

  async function connectBridge() {
    setBridgeState('connecting');
    setBridgeDetail('');

    try {
      const connection = normalizeBridgeConnection(bridgeUrl, bridgeToken);
      const health = await probeBridge(connection);
      setBridgeConnection(connection);
      setBridgeHealth(health);
      setBridgeState('available');
      setBridgeDetail(
        `Connected to LocalMorph Bridge ${health.version} with FFmpeg ${health.ffmpeg.version ?? 'available'}.`,
      );
      if (file) {
        markConfigurationChanged('Local FFmpeg Bridge connected. This conversion will use FFmpeg on this device.');
      }
    } catch (error) {
      setBridgeConnection(null);
      setBridgeHealth(null);
      setBridgeState(error instanceof BridgeError && error.code === 'ffmpeg-missing' ? 'missing-ffmpeg' : 'error');
      setBridgeDetail(error instanceof Error ? error.message : 'Could not connect to LocalMorph Bridge.');
    }
  }

  function handleBridgeUrlChange(nextBridgeUrl: string) {
    setBridgeUrl(nextBridgeUrl);
    if (bridgeConnection) clearBridgeConnection();
  }

  function handleBridgeTokenChange(nextBridgeToken: string) {
    setBridgeToken(nextBridgeToken);
    if (bridgeConnection) clearBridgeConnection();
  }

  function startConversionStep() {
    if (!canConvert || busy) return;
    setActiveStep('converting');
    void runConversion();
  }

  function goToSettingsForAdjustments() {
    if (busy || !file) return;
    setActiveStep('settings');
    setStatusMode('ready');
    setStatus('Adjust your output settings and run another conversion.');
    setStatusDetail('Pick a format or quality profile, then convert again.');
  }

  function tryDifferentFormat() {
    if (!retryTargetOption || busy || !file) return;
    setTargetMime(retryTargetOption.value);
    setActiveStep('settings');
    markConfigurationChanged(`Switched to ${retryTargetOption.label}. Ready to convert.`);
  }

  function handleTargetMimeChange(nextTargetMime: string) {
    setTargetMime(nextTargetMime);
    if (file) {
      const nextTarget = targetOptions.find((option) => option.value === nextTargetMime);
      markConfigurationChanged(`Target format set to ${nextTarget?.label ?? nextTargetMime}. Ready to convert.`);
    }
  }

  function handleOutputBaseNameChange(nextOutputBaseName: string) {
    setOutputBaseName(nextOutputBaseName);
    if (file) {
      markConfigurationChanged('Output file name updated. Ready to convert.');
    }
  }

  function handleImageWidthChange(nextImageWidth: string) {
    setImageWidth(nextImageWidth);
    if (file) {
      markConfigurationChanged('Image size updated. Ready to convert.');
    }
  }

  function handleImageHeightChange(nextImageHeight: string) {
    setImageHeight(nextImageHeight);
    if (file) {
      markConfigurationChanged('Image size updated. Ready to convert.');
    }
  }

  function handleKeepAspectRatioChange(nextKeepAspectRatio: boolean) {
    setKeepAspectRatio(nextKeepAspectRatio);
    if (file) {
      markConfigurationChanged('Aspect ratio preference updated. Ready to convert.');
    }
  }

  function handleQualityChange(nextQuality: number) {
    setQuality(nextQuality);
    if (file) {
      markConfigurationChanged('Output quality updated. Ready to convert.');
    }
  }

  function handleTrimStartChange(nextTrimStart: string) {
    setTrimStart(nextTrimStart);
    if (file) {
      markConfigurationChanged('Trim start updated. Ready to convert.');
    }
  }

  function handleTrimEndChange(nextTrimEnd: string) {
    setTrimEnd(nextTrimEnd);
    if (file) {
      markConfigurationChanged('Trim end updated. Ready to convert.');
    }
  }

  function handleChannelModeChange(nextChannelMode: string) {
    setChannelMode(nextChannelMode);
    if (file) {
      markConfigurationChanged('Output channel mode updated. Ready to convert.');
    }
  }

  function navigate(next: Page) {
    if (next === 'app') {
      window.location.hash = '#/app';
    } else if (next === 'privacy') {
      window.location.hash = '#/privacy';
    } else if (next === 'terms') {
      window.location.hash = '#/terms';
    } else if (next === 'docs') {
      window.location.hash = '#/docs';
    } else {
      window.location.hash = '';
    }

    setPage(next);
  }

  function handleProgress(activity: ConversionActivity, tone: ActivityTone = 'info') {
    const normalizedProgress = clampProgress(activity.progress);
    const detail = activity.detail?.trim() || '';
    const rawOutput = activity.rawOutput?.trim() || '';

    setStatus(activity.message);
    setStatusDetail(detail);
    setProgress(normalizedProgress);
    setStatusSource(activity.source);
    setLastActivityAt(Date.now());
    setActivityLog((previous) => {
      const nextEntries = [...previous];
      const timestamp = formatEventTime(new Date());
      let lastMilestoneIndex = -1;

      for (let index = nextEntries.length - 1; index >= 0; index -= 1) {
        if (nextEntries[index].variant === 'milestone') {
          lastMilestoneIndex = index;
          break;
        }
      }

      let nextId = nextEntries[nextEntries.length - 1]?.id ?? 0;
      const lastMilestone = lastMilestoneIndex >= 0 ? nextEntries[lastMilestoneIndex] : undefined;

      if (tone === 'info' && lastMilestone && lastMilestone.message === activity.message && lastMilestone.tone === tone) {
        nextEntries[lastMilestoneIndex] = {
          ...lastMilestone,
          detail: detail || lastMilestone.detail,
          progress: normalizedProgress,
          timestamp,
          source: activity.source ?? lastMilestone.source,
        };
      } else {
        nextId += 1;
        nextEntries.push({
          id: nextId,
          message: activity.message,
          detail,
          progress: normalizedProgress,
          tone,
          timestamp,
          variant: 'milestone',
          source: activity.source,
        });
      }

      if (rawOutput) {
        nextId += 1;
        nextEntries.push({
          id: nextId,
          message: rawOutput,
          detail: `${activity.message}${detail ? ` • ${detail}` : ''}`,
          progress: normalizedProgress,
          tone,
          timestamp,
          variant: 'raw',
          source: activity.source,
        });
      }

      return nextEntries.slice(-MAX_ACTIVITY_HISTORY_LENGTH);
    });
  }

  function markConfigurationChanged(message: string) {
    setResult(null);
    setProgress(0);
    setStatus(message);
    setStatusDetail('The conversion configuration changed. Start a new run when ready.');
    setStatusMode(file ? 'ready' : 'idle');
    setStatusSource(undefined);
    setLastActivityAt(Date.now());
    if (!busy && file) {
      setActiveStep('settings');
    }
  }

  function cancelConversion() {
    if (!busy || cancelRequested) return;
    setCancelRequested(true);
    handleProgress(
      {
        progress: progressRef.current,
        message: 'Cancel requested',
        detail: 'Stopping the current conversion and cleaning up local work.',
        source: statusSource,
      },
      'info',
    );
    activeAbortController.current?.abort();
  }

  async function runConversion() {
    if (!file || !targetMime) return;

    const abortController = new AbortController();
    activeAbortController.current = abortController;
    setActiveStep('converting');
    setBusy(true);
    setCancelRequested(false);
    setStatusMode('working');
    setLogOpen(false);
    setResult(null);
    setStatusSource(routeSource);
    setActivityLog(() => {
      let nextId = 0;
      const nextEntries: ActivityEntry[] = [
        {
          id: (nextId += 1),
          message: `Starting ${routeDisplayLabel.toLowerCase()} conversion`,
          detail: `Preparing ${file.name} for local conversion.`,
          progress: 0,
          tone: 'info',
          timestamp: formatEventTime(new Date()),
          variant: 'milestone',
          source: routeSource,
        },
      ];
      const optionsLabel = selectedAdjustments.join(' • ');
      if (optionsLabel) {
        nextEntries.push({
          id: (nextId += 1),
          message: optionsLabel,
          detail: 'Selected output adjustments for this conversion.',
          progress: 0,
          tone: 'info',
          timestamp: formatEventTime(new Date()),
          variant: 'milestone',
          source: routeSource,
        });
      }
      return nextEntries;
    });
    handleProgress(
      {
        progress: 0.05,
        message: 'Preparing conversion job',
        detail: `Initializing ${routeDisplayLabel.toLowerCase()}.`,
        source: routeSource,
      },
    );

    try {
      let next: ConversionResult;

      if (routeDecision === 'native') {
        next =
          mediaType === 'image'
            ? await convertImage({
                file,
                targetMime,
                quality,
                imageOptions: requestedOptions.image,
                onProgress: handleProgress,
                signal: abortController.signal,
              })
            : await convertViaMediaRecorder({
                file,
                targetMime,
                trimStart: requestedOptions.media.trimStart,
                trimEnd: requestedOptions.media.trimEnd,
                onProgress: handleProgress,
                signal: abortController.signal,
              });
      } else if (routeDecision === 'bridge') {
        if (!bridgeConnection) {
          throw new BridgeError('LocalMorph Bridge is no longer connected. Reconnect it and try again.', 'connection');
        }
        const blob = await convertThroughBridge({
          connection: bridgeConnection,
          file,
          targetMime,
          mediaType,
          quality,
          options: requestedOptions,
          signal: abortController.signal,
          onProgress: (event) =>
            handleProgress({
              progress: normalizeBridgeProgress(event.progress),
              message: event.message,
              detail: event.detail,
              rawOutput: event.rawOutput,
              source: 'bridge',
            }),
        });
        next = {
          blob,
          outputName: '',
          route: 'local-ffmpeg-bridge',
        };
      } else if (routeDecision === 'encoder') {
        if (targetMime === 'image/gif') {
          next = await convertImageToGif({
            file,
            imageOptions: requestedOptions.image,
            onProgress: handleProgress,
            signal: abortController.signal,
          });
        } else if (targetMime === 'image/bmp') {
          next = await convertImageToBmp({
            file,
            imageOptions: requestedOptions.image,
            onProgress: handleProgress,
            signal: abortController.signal,
          });
        } else if (targetMime === 'audio/wav') {
          next = await convertAudioToWav({
            file,
            channelMode: requestedOptions.media.channelMode,
            trimStart: requestedOptions.media.trimStart,
            trimEnd: requestedOptions.media.trimEnd,
            onProgress: handleProgress,
            signal: abortController.signal,
          });
        } else {
          next = await convertAudioToMp3({
            file,
            channelMode: requestedOptions.media.channelMode,
            trimStart: requestedOptions.media.trimStart,
            trimEnd: requestedOptions.media.trimEnd,
            onProgress: handleProgress,
            signal: abortController.signal,
          });
        }
      } else if (routeDecision === 'webcodecs') {
        next = await convertVideoWithWebCodecs({
          file,
          onProgress: handleProgress,
          signal: abortController.signal,
        });
      } else {
        throw new Error(routeReason);
      }

      setResult({
        ...next,
        outputName: buildOutputName(file.name, targetMime, requestedOptions.outputBaseName),
      });
      setStatusMode('success');
      setActiveStep('results');
      handleProgress(
        {
          progress: 1,
          message: 'Conversion complete — preview ready below',
          detail: 'Review the preview or download the converted file.',
          source: routeSource,
        },
        'success',
      );
    } catch (error) {
      if (isConversionAbortError(error)) {
        setStatusMode('canceled');
        handleProgress({
          progress: 0,
          message: 'Conversion canceled',
          detail: 'The conversion was stopped before a new file was generated.',
          source: routeSource,
        });
      } else {
        setStatusMode('error');
        handleProgress(
          {
            progress: 0,
            message: 'Conversion failed',
            detail: error instanceof Error ? error.message : 'Unknown error',
            source: routeSource,
          },
          'error',
        );
        setLogOpen(true);
      }
    } finally {
      activeAbortController.current = null;
      setCancelRequested(false);
      setBusy(false);
    }
  }

  if (page === 'landing') {
    return (
      <>
        <UpdateNotification />
        <LandingPage onOpenApp={() => navigate('app')} />
      </>
    );
  }

  if (page === 'privacy') {
    return (
      <>
        <UpdateNotification />
        <PrivacyPage />
      </>
    );
  }

  if (page === 'terms') {
    return (
      <>
        <UpdateNotification />
        <TermsPage />
      </>
    );
  }

  if (page === 'docs') {
    return <DocsPage />;
  }

  return (
    <>
      <UpdateNotification />
      <main className="page">
      <header className="topbar">
        <a className="brand brand-link" href="#">
          <LogoIcon size={28} />
          {APP_NAME}
        </a>
        <HamburgerMenu />
      </header>

      <section className="workspace-hero">
        <div>
          <h1>Convert files locally.</h1>
          <p className="hero-text compact">
            Choose a file, compare the route, inspect the size change, and convert.
          </p>
        </div>
        <div className={`route-chip route-${routeDecision}`}>{routeDisplayLabel}</div>
      </section>

      <WizardStepper steps={wizardSteps} />

      <section className="wizard-panel">
        {activeStep === 'upload' ? (
          <UploadStep
            busy={busy}
            detectedType={file ? mediaType : '—'}
            sourceFormat={file?.type || '—'}
            fileSize={file ? formatBytes(file.size) : '—'}
            supportSummary={uploadSupportSummary}
            canContinue={Boolean(file)}
            onFileChange={initializeForFile}
            onContinue={goToSettingsStep}
          />
        ) : null}

        {activeStep === 'settings' ? (
          <SettingsStep
            busy={busy}
            mediaType={mediaType}
            file={file}
            selectedFileSummary={file ? `${file.name} (${formatBytes(file.size)})` : 'No file selected'}
            targetMime={targetMime}
            targetOptions={targetOptionsWithSupport}
            outputBaseName={outputBaseName}
            outputNamePlaceholder={file ? stripExtension(file.name) : 'converted-file'}
            imageWidth={imageWidth}
            imageHeight={imageHeight}
            keepAspectRatio={keepAspectRatio}
            quality={quality}
            trimStart={trimStart}
            trimEnd={trimEnd}
            channelMode={channelMode}
            videoEncodingSpeed={videoEncodingSpeed}
            videoFrameRate={videoFrameRate}
            audioBitrate={audioBitrate}
            audioSampleRate={audioSampleRate}
            wavBitDepth={String(wavBitDepth)}
            outputFileName={outputFileName}
            selectedAdjustments={selectedAdjustments}
            routeDisplayLabel={routeDisplayLabel}
            routeReason={routeReason}
            routePreference={routePreference}
            bridgeState={bridgeState}
            bridgeUrl={bridgeUrl}
            bridgeToken={bridgeToken}
            bridgeDetail={bridgeDetail}
            bridgeTuningAvailable={routeDecision === 'bridge'}
            canConvert={canConvert}
            onTargetMimeChange={handleTargetMimeChange}
            onOutputBaseNameChange={handleOutputBaseNameChange}
            onImageWidthChange={handleImageWidthChange}
            onImageHeightChange={handleImageHeightChange}
            onKeepAspectRatioChange={handleKeepAspectRatioChange}
            onQualityChange={handleQualityChange}
            onTrimStartChange={handleTrimStartChange}
            onTrimEndChange={handleTrimEndChange}
            onChannelModeChange={handleChannelModeChange}
            onVideoEncodingSpeedChange={(value) => {
              if (value !== 'fast' && value !== 'balanced' && value !== 'quality') return;
              setVideoEncodingSpeed(value);
              markConfigurationChanged('FFmpeg encoding speed updated. Ready to convert.');
            }}
            onVideoFrameRateChange={(value) => {
              setVideoFrameRate(value);
              markConfigurationChanged('FFmpeg frame rate updated. Ready to convert.');
            }}
            onAudioBitrateChange={(value) => {
              setAudioBitrate(value);
              markConfigurationChanged('FFmpeg audio bitrate updated. Ready to convert.');
            }}
            onAudioSampleRateChange={(value) => {
              setAudioSampleRate(value);
              markConfigurationChanged('FFmpeg audio sample rate updated. Ready to convert.');
            }}
            onWavBitDepthChange={(value) => {
              const bitDepth = Number(value);
              if (bitDepth !== 16 && bitDepth !== 24 && bitDepth !== 32) return;
              setWavBitDepth(bitDepth);
              markConfigurationChanged('FFmpeg WAV bit depth updated. Ready to convert.');
            }}
            onRoutePreferenceChange={setRoutePreference}
            onBridgeUrlChange={handleBridgeUrlChange}
            onBridgeTokenChange={handleBridgeTokenChange}
            onConnectBridge={() => void connectBridge()}
            onBack={goBackToUploadStep}
            onConvert={startConversionStep}
          />
        ) : null}

        {activeStep === 'converting' ? (
          <ConvertingStep
            status={status}
            statusMode={statusMode}
            statusIndicator={statusIndicator}
            progress={progress}
            busy={busy}
            liveStatusDetail={liveStatusDetail}
            statusSource={statusSource}
            recentMilestones={recentMilestones}
            logOpen={logOpen}
            rawOutputEntries={rawOutputEntries}
            cancelRequested={cancelRequested}
            canConvert={canConvert}
            onToggleLog={() => setLogOpen((open) => !open)}
            onCancel={cancelConversion}
            onConvertAgain={startConversionStep}
            onAdjustSettings={goToSettingsForAdjustments}
            onRestart={restartConverter}
            sourceLabel={sourceLabel}
          />
        ) : null}

        {activeStep === 'results' ? (
          <ResultsStep
            hasResult={Boolean(result && downloadUrl)}
            preview={result && downloadUrl ? previewForResult(downloadUrl, result) : null}
            routeLabel={result?.route || '—'}
            inputSizeLabel={file ? formatBytes(file.size) : '—'}
            outputSizeLabel={result ? formatBytes(result.blob.size) : '—'}
            sizeChange={sizeChange}
            mimeTypeLabel={result?.blob.type || 'unknown'}
            sizeGuidance={sizeGuidance}
            downloadUrl={downloadUrl}
            resultOutputName={resultOutputName}
            retryTargetLabel={retryTargetOption?.label ?? 'a different format'}
            canTryDifferentFormat={canTryDifferentFormat}
            onTryDifferentFormat={tryDifferentFormat}
            onRestart={restartConverter}
          />
        ) : null}

        <details className="card info-details">
          <summary>Technical support details</summary>
          <p className="muted">
            Browser capability details are available here if you need to understand route
            selection or troubleshoot a conversion.
          </p>
          <pre>{JSON.stringify(capabilities, null, 2)}</pre>
        </details>
      </section>

      <Footer />
    </main>
    </>
  );
}
