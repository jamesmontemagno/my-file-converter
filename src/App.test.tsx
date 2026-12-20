import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import index from '../index.html?raw';
import App from './App';
import { desktopDownloads } from './desktop-downloads';

function renderSite(hash: string, platform = '') {
  vi.stubGlobal('window', { location: { hash } });
  vi.stubGlobal('navigator', { platform, userAgent: '', maxTouchPoints: 0 });
  return renderToStaticMarkup(<App />);
}

afterEach(() => vi.unstubAllGlobals());

describe('LocalMorph website', () => {
  it('advertises only the desktop apps in the static page and search metadata', () => {
    const apps = Array.from(index.matchAll(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/g),
      match => JSON.parse(match[1]));
    expect(apps).toHaveLength(2);
    for (const { name, url } of Object.values(desktopDownloads)) {
      expect(apps).toContainEqual(expect.objectContaining({
        '@type': 'SoftwareApplication', name: `LocalMorph for ${name}`, installUrl: url,
      }));
    }
    expect(index).not.toMatch(/#\/app|webmanifest|browser|bridge/i);
  });

  it.each(['', '#downloads'])('shows both stores and setup details at %j', hash => {
    const html = renderSite(hash);
    for (const app of Object.values(desktopDownloads)) {
      expect(html).toContain(`href="${app.url}"`);
      expect(html).toContain(app.requirements);
    }
    expect(html).toContain('Install FFmpeg and FFprobe separately');
    expect(html).toContain('FFmpeg and FFprobe are included');
    expect(html).toContain('id="downloads"');
    expect(html).toContain('href="#/app">Web converter</a>');
  });

  it('keeps the browser converter and Bridge available at #/app', () => {
    const html = renderSite('#/app');

    expect(html).toContain('Choose a file');
    expect(html).toContain('LocalMorph Bridge');
    expect(html).toContain('href="#/app/docs">Documentation</a>');
  });

  it('opens the converter on a standalone launch without a hash', () => {
    vi.stubGlobal('window', { location: { hash: '' } });
    vi.stubGlobal('navigator', { standalone: true });
    expect(renderToStaticMarkup(<App />)).toContain('Choose a file');
  });

  it.each([
    ['#/app/docs', 'Documentation', 'Install Local FFmpeg Bridge'],
    ['#/app/privacy', 'Privacy Policy', 'authenticated loopback process'],
    ['#/app/terms', 'Terms of Use', 'browser-based file conversion tool'],
  ])('links back to the converter from %s', (hash, heading, content) => {
    const html = renderSite(hash);
    expect(html).toContain(`<h1>${heading}</h1>`);
    expect(html).toContain(content);
    expect(html).toContain('href="#/app">Open converter</a>');
  });

  it.each([
    ['Win32', desktopDownloads.windows, desktopDownloads.mac],
    ['MacIntel', desktopDownloads.mac, desktopDownloads.windows],
  ] as const)('shows the matching store and screenshot first on %s', (platform, preferred, other) => {
    const html = renderSite('', platform);
    expect(html).toContain(`src="${preferred.screenshot}"`);
    expect(html.indexOf(preferred.url)).toBeGreaterThan(-1);
    expect(html.indexOf(preferred.url)).toBeLessThan(html.indexOf(other.url));
  });

  it.each([
    ['#/docs', 'Desktop app guide', 'FFmpeg and FFprobe'],
    ['#/privacy', 'Privacy Policy', 'Conversion history'],
    ['#/terms', 'Terms of Use', 'desktop apps'],
  ])('keeps the desktop information page at %s', (hash, heading, content) => {
    const html = renderSite(hash);
    expect(html).toContain(`<h1>${heading}</h1>`);
    expect(html).toContain(content);
    expect(html).toContain('href="#downloads"');
  });
});
