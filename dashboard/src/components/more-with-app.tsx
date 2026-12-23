import Link from 'next/link';
import { Module } from '@/components/module';

/** The lasting note of website-only mode: what the app adds, and where to get it. */
export function MoreWithApp({ className }: { className?: string }) {
  return (
    <Module title="Want jobs from your chats too?" className={className}>
      <p className="max-w-[70ch] px-5 py-3 text-[0.8125rem] text-pretty text-muted">
        Install the Job Gateway app on your computer to find jobs in WhatsApp, Telegram and email too.{' '}
        <Link href="/gateway" className="font-medium text-ink underline">
          Get the app
        </Link>
      </p>
    </Module>
  );
}
