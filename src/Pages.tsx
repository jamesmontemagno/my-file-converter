import { desktopDownloads } from './desktop-downloads';

export function Guide() {
  return (
    <article className="reading">
      <h1>Desktop app guide</h1>
      <p>Install LocalMorph, pick a format, and convert your first batch on your computer.</p>

      <h2>Set up your app</h2>
      {Object.values(desktopDownloads).map(({ name, requirements, setup, store, url }) => (
        <p key={name}>
          <strong>{name}:</strong> {requirements} Get LocalMorph from the <a href={url}>{store}</a>. {setup}
        </p>
      ))}
      <p>
        On Windows, open <strong>Tools</strong> for WinGet or manual setup instructions.
        FFmpeg and FFprobe are required for video, audio, and most image conversions.
        On Mac, the app also uses built-in macOS tools for photos, PDF pages, and text documents.
      </p>

      <h2>Convert files</h2>
      <ol>
        <li>Drag files into LocalMorph or choose <strong>Add files</strong> or <strong>Add folder</strong>.</li>
        <li>
          Choose a quick preset or an output format. Try MP4 for a video you want to share,
          WAV for an audio track, or JPEG for a folder of photos.
        </li>
        <li>Preview a file to trim a clip or choose tracks. Review the batch for incompatible files.</li>
        <li>Choose <strong>Convert</strong> and where to save the results. Follow progress in the queue.</li>
      </ol>
      <p>Open <strong>History</strong> to find completed files. Removing an entry leaves the files on disk.</p>
      <p>
        You can also use the <a href="#/app">browser converter</a> without installing the desktop app.
        For additional formats, <a href="#/app/docs">set up the optional LocalMorph Bridge</a> on this computer.
      </p>

      <h2>Why is a format unavailable?</h2>
      <p>
        Outputs depend on the source, platform, and available codecs. Check the message next to
        the file and review <strong>Tools</strong>. Windows may need another codec or tool.
        On Mac, choose an output supported by the bundled tools and macOS.
      </p>
      <a href="#downloads">See downloads and system requirements <span aria-hidden="true">→</span></a>
    </article>
  );
}

export function Privacy() {
  return (
    <article className="reading">
      <h1>Privacy Policy</h1>
      <p>
        LocalMorph for Windows and Mac converts files on your computer. The apps do not upload
        your files or send us any information. They have no accounts, analytics, advertising,
        or crash-reporting services. The Mac App Store edition has no network access.
      </p>

      <h2>What stays on your computer</h2>
      <p>The apps keep the following in private app storage:</p>
      <ul>
        <li>
          Conversion history: original and result file paths, formats, options, sizes, and times,
          so you can reopen or repeat a conversion. Removing an entry does not delete any file.
        </li>
        <li>Preferences such as theme, output folder, last-used formats, and any saved presets.</li>
        <li>On Mac, permissions you grant to access files and folders after the app restarts.</li>
        <li>
          A local diagnostics log with file paths and error details. It is not sent automatically;
          review it before sharing it in a support request.
        </li>
        <li>Temporary working files, which are removed after each conversion.</li>
      </ul>
      <p>Uninstalling the app removes its private storage but not the files you converted.</p>

      <h2>Tools, updates, and links</h2>
      <p>
        The Mac edition includes FFmpeg and FFprobe. The Windows edition uses FFmpeg, FFprobe,
        and other tools you install separately, for example with Windows Package Manager. Those
        tools and services have their own licenses and privacy policies. Updates come only
        through the Microsoft Store or the Mac App Store. The apps open links to this website,
        support, or tool documentation only when you click them.
      </p>

      <h2>Website hosting</h2>
      <p>
        Browser conversions run locally in your browser. If you connect LocalMorph Bridge, files
        are sent only to that loopback service on your computer. The site does not upload files to
        a managed conversion server or use advertising cookies. GitHub Pages may collect technical
        logs such as IP addresses, user agents, request times, and referrers when delivering the
        site. These are governed by{' '}
        <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">
          GitHub&apos;s privacy statement
        </a>.
      </p>
    </article>
  );
}

export function Terms() {
  return (
    <article className="reading">
      <h1>Terms of Use</h1>
      <p>
        These terms cover the LocalMorph website, browser converter, optional LocalMorph Bridge,
        and desktop apps for Windows and Mac. Store terms and third-party licenses also apply
        where relevant.
      </p>

      <h2>Your content and permissions</h2>
      <p>
        You are responsible for the files you choose to convert and for confirming that you have
        the rights, licenses, consents, and permissions needed to use and transform them.
      </p>

      <h2>Acceptable use</h2>
      <ul>
        <li>Use LocalMorph only in compliance with applicable law. Do not use it for infringing or abusive activity.</li>
        <li>Do not attempt to interfere with the site, hosting platform, or other users.</li>
        <li>Do not rely on the app for regulated, safety-critical, or guaranteed archival workflows.</li>
      </ul>

      <h2>Output limitations</h2>
      <p>
        Conversion depends on your operating system, installed tools, codecs, file formats, and
        device resources. Some conversions may fail, lose quality, or produce different results
        across devices. Keep your originals and check the results.
      </p>

      <h2>No warranty</h2>
      <p>
        LocalMorph is provided on an &quot;as is&quot; and &quot;as available&quot; basis without warranties of any
        kind, whether express or implied, including warranties of merchantability, fitness for a
        particular purpose, non-infringement, availability, or accuracy of output.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the maximum extent permitted by law, the app owner and contributors are not liable for
        any indirect, incidental, special, consequential, or punitive damages, or for any loss of
        data, profits, goodwill, or business interruption arising from your use of the app.
      </p>

      <h2>Changes</h2>
      <p>
        These terms may be updated as the product evolves. Continued use after changes are
        published means you accept the revised terms.
      </p>
    </article>
  );
}
