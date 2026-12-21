import type { Metadata } from 'next';
import Link from 'next/link';
import { ReadingPage } from '@/components/reading-page';
import { APP_DOWNLOADS } from '@/lib/app-downloads';

export const metadata: Metadata = { title: 'Versions and updates · Job Gateway' };

/** Which file to download, the first open, updating and known issues (from docs/release-notes.md, which the releases on GitHub use). */
export default function VersionsPage() {
  return (
    <ReadingPage
      title="Versions and updates"
      intro="Which file to download for your computer, how to open it the first time, and how the app updates. Each link downloads the newest version."
      current="/versions"
    >
      <h2>Which file to download</h2>
      <ul>
        <li>
          <strong>Windows:</strong> <a href={APP_DOWNLOADS.windows}>Job-Gateway-Setup.exe</a>
        </li>
        <li>
          <strong>Mac with Apple Silicon (M1 or later):</strong> <a href={APP_DOWNLOADS.macArm}>Job-Gateway-mac-arm64.dmg</a>
        </li>
        <li>
          <strong>Mac with Intel:</strong> <a href={APP_DOWNLOADS.macIntel}>Job-Gateway-mac-x64.dmg</a>. Search by meaning does not run on Intel Macs; everything else does.
        </li>
      </ul>
      <p>
        Not sure which Mac you have? Open the Apple menu, then <strong>About This Mac</strong>. &ldquo;Chip: Apple M&hellip;&rdquo; is Apple Silicon; &ldquo;Processor:
        Intel&rdquo; is Intel.
      </p>

      <h2>Opening it the first time</h2>
      <p>The app is not signed yet, so your computer warns you the first time you open it.</p>
      <h3>On Windows</h3>
      <ol>
        <li>Open the download and install it.</li>
        <li>
          If &ldquo;Windows protected your PC&rdquo; appears, click <strong>More info</strong>, then <strong>Run anyway</strong>.
        </li>
      </ol>
      <h3>On a Mac</h3>
      <ol>
        <li>
          Open the download and drag <strong>Job Gateway</strong> onto <strong>Applications</strong>.
        </li>
        <li>
          Open Job Gateway. When macOS says it could not verify the app, click <strong>Done</strong>.
        </li>
        <li>
          Open <strong>System Settings</strong>, then <strong>Privacy &amp; Security</strong>. Scroll down and click <strong>Open Anyway</strong> beside &ldquo;Job Gateway was
          blocked&rdquo;.
        </li>
        <li>
          Enter your Mac password, then click <strong>Open</strong>.
        </li>
      </ol>
      <p>On a Mac, do this again each time you install a new version.</p>

      <h2>Updating</h2>
      <ul>
        <li>
          <strong>Windows:</strong> the app updates itself. It downloads the new version in the background and installs it when you quit, or when you click{' '}
          <strong>Restart to update</strong> in its window.
        </li>
        <li>
          <strong>Mac:</strong> the app tells you when a new version is out, under <strong>On this computer</strong>, <strong>Updates</strong>. Click{' '}
          <strong>Download update</strong>, quit Job Gateway, drag the new one onto Applications and choose <strong>Replace</strong>, then allow it again as above.
        </li>
      </ul>
      <p>Updating keeps your chats, jobs, links and keys.</p>

      <h2>Known issues</h2>
      <ul>
        <li>
          <strong>Mac:</strong> &ldquo;Start when I sign in&rdquo; (under On this computer) does not work yet. Open Job Gateway yourself after you sign in to your Mac.
        </li>
      </ul>
      <p>
        Before you start, read the <Link href="/testers">notes for testers</Link>.
      </p>
    </ReadingPage>
  );
}
