import type { Metadata } from 'next';
import Link from 'next/link';
import { ReadingPage } from '@/components/reading-page';
import { CONTACT_EMAIL, CONTACT_X, CONTACT_X_URL } from '@/lib/contact';

export const metadata: Metadata = { title: 'Notes for testers · Job Gateway' };

/** What a tester should know before installing (from docs/testers.md, which stays for readers of the repository). */
export default function TestersPage() {
  return (
    <ReadingPage title="Notes for testers" intro="Thank you for testing Job Gateway. Please read this before you install the app." current="/testers">
      <h2>What Job Gateway does</h2>
      <p>
        The Job Gateway app runs on your computer. It reads the WhatsApp groups, Telegram chats, job websites and job alert emails <strong>you choose</strong>, finds the job
        posts in them, and puts them in one list for your AI agent, and for you on the dashboard.
      </p>

      <h2>What it reads, and where that goes</h2>
      <ul>
        <li>It reads only the chats, websites and inboxes you choose on the dashboard.</li>
        <li>
          Everything it reads is kept on <strong>your computer</strong> and is not uploaded anywhere. On Windows that is the folder <code>%APPDATA%\Job Gateway</code>; on a Mac,{' '}
          <code>~/Library/Application Support/Job Gateway</code>.
        </li>
        <li>
          This website stores your sign-in (your Google account&rsquo;s email address), the name of each computer you connect, and the job websites you add with the jobs,
          drafts and application forms from them. Jobs from your chats and emails are never sent to it: it reads those straight from the app on your computer, in your
          browser. The <Link href="/privacy">privacy policy</Link> lists everything it keeps.
        </li>
        <li>
          The app never sends a message and never applies for a job by itself. Your AI agent works through the jobs the way you tell it to, and by default asks you to approve
          anything before it is sent.
        </li>
      </ul>

      <h2>The WhatsApp risk</h2>
      <p>
        The app reads WhatsApp through an unofficial library, linked the same way as WhatsApp Web. WhatsApp can restrict numbers that use unofficial apps, so{' '}
        <strong>a second phone number is safest</strong>. WhatsApp is optional: you can use only Telegram, job websites or job alert emails.
      </p>

      <h2>Installing the app</h2>
      <p>
        Download it from the <Link href="/login">Get started</Link> page. The app is not signed yet, so the first time you open it your computer warns you; the steps to get past
        the warning are on that page and on <Link href="/versions">Versions and updates</Link>.
      </p>

      <h2>How long messages are kept</h2>
      <p>
        On the dashboard&rsquo;s <strong>Gateway</strong> page, <strong>Message history</strong> sets how long the app keeps messages before deleting them: never, 30 days, 90
        days, 6 months or 1 year. A new install starts at 90 days. Before you save, it tells you how many messages it will delete. Chats are kept, and so are posts of jobs you
        shortlisted, applied to or contacted.
      </p>

      <h2>Removing it</h2>
      <ol>
        <li>
          In the app, click <strong>Delete all data</strong>. It removes everything the app saved: chats, jobs, links and keys. Then unlink it in WhatsApp (Settings, Linked
          devices) and in Telegram (Settings, Devices).
        </li>
        <li>Uninstall the app: on Windows in Settings, Apps; on a Mac, drag Job Gateway from Applications to the Bin.</li>
      </ol>

      <h2>Reporting a problem</h2>
      <p>
        Message <a href={CONTACT_X_URL}>{CONTACT_X}</a> on X or email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Say what you did, what happened, and which computer
        you use (Windows, a Mac with Apple Silicon, or a Mac with Intel). Never send keys, codes or passwords.
      </p>
      <p className="text-muted">This is a test version, provided as it is, with no promise that it works without problems. All rights reserved.</p>
    </ReadingPage>
  );
}
