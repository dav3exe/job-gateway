import Link from 'next/link';
import { Module } from '@/components/module';

/** The lasting note of website-only mode: what the app adds, and where to get it. */
export function MoreWithApp({ className }: { className?: string }) {
  return (
    <Module title="Want your chats and alert emails too?" className={className}>
      <p className="max-w-[70ch] px-4 py-3 text-[0.8125rem] text-pretty text-muted">
        Connect a gateway to get jobs from WhatsApp, Telegram and email. It is an app for your computer, and it can also search websites more often.{' '}
        <Link href="/gateway" className="font-bold text-ink underline underline-offset-2">
          Get the app or connect this browser
        </Link>
      </p>
    </Module>
  );
}
