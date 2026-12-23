import type { Metadata } from 'next';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { emailKindSchema, unsubscribeQuerySchema } from '@/lib/unsubscribe-token';

export const metadata: Metadata = { title: 'Email settings · Job gateway', robots: { index: false } };

const WHAT = { drafts: 'emails when a draft waits for your approval', daily: 'the daily summary email', news: 'news and updates emails' } as const;

/**
 * Where "Turn these emails off" in an email leads. Opening it changes nothing (mail scanners open every link); the
 * button does, through the same route mail apps call for one-click unsubscribe. No sign-in: the link carries a token.
 */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const done = emailKindSchema.safeParse(params.done);
  const link = unsubscribeQuerySchema.safeParse(params);
  return (
    <main className="grid min-h-dvh place-items-center bg-page px-4">
      <div className="flex w-full max-w-sm flex-col items-center gap-6">
        <Image src="/logo.png" alt="" width={64} height={64} priority className="size-16 rounded-2xl" />
        <section className="module w-full" aria-labelledby="unsubscribe-heading">
          <h1 id="unsubscribe-heading" className="module-head">
            Email settings
          </h1>
          <div className="flex flex-col gap-4 p-5 text-[0.9375rem]">
            {done.success ? (
              <p role="status">Done. You will not get {WHAT[done.data]} any more. You can turn them back on from the Agent page.</p>
            ) : link.success ? (
              <form method="post" action={`/api/notifications/unsubscribe?${new URLSearchParams({ ...link.data, from: 'page' }).toString()}`} className="flex flex-col gap-4">
                <p>Stop {WHAT[link.data.k]}?</p>
                <Button type="submit" variant="primary" className="self-start">
                  Turn them off
                </Button>
              </form>
            ) : (
              <p>This link is not complete. You can turn emails off on the Agent page after you sign in.</p>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
