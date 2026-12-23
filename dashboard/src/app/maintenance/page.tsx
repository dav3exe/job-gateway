import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { authMode } from '@/lib/env';
import { isUnderMaintenance } from '@/lib/maintenance-state';
import { isAdmin } from '@/lib/session';

export const metadata: Metadata = { title: 'Under maintenance · Job Gateway' };

/**
 * Shown in place of every page while maintenance mode is on (proxy.ts, lib/maintenance.ts). Nothing on it does anything.
 * Only a signed-in admin sees a link, straight to /admin; everyone else, signed out included, sees no link at all. A
 * signed-out admin goes to /admin themselves, which proxy.ts sends to Google sign-in while maintenance is on.
 * Off, it sends visitors on to Home.
 */
export default async function MaintenancePage() {
  if (!(await isUnderMaintenance())) redirect('/');
  const admin = authMode() === 'accounts' && (await isAdmin());
  return (
    <main id="main" className="grid min-h-dvh place-items-center bg-page px-4 py-10">
      <div className="flex w-full max-w-md flex-col items-center gap-6">
        {/* The product name is in the heading below, so the logo is decoration to screen readers. */}
        <Image src="/logo.png" alt="" width={80} height={80} priority className="size-20 rounded-2xl" />
        <section className="module w-full" aria-labelledby="maintenance-heading">
          <h1 id="maintenance-heading" className="module-head">
            Under maintenance
          </h1>
          <div className="flex flex-col gap-3 p-5 text-[0.9375rem]">
            <p className="text-base font-bold text-pretty">Job Gateway is under maintenance right now.</p>
            <p className="text-pretty">We are finishing an update, so the website and the app downloads are paused for a little while.</p>
            <p className="text-pretty text-muted">Please do not download or install the app until this page is gone. Your jobs and settings are safe. Check back soon.</p>
          </div>
        </section>
        {admin ? (
          <Link href="/admin" className="text-sm font-bold underline underline-offset-4">
            Open the admin page
          </Link>
        ) : null}
      </div>
    </main>
  );
}
