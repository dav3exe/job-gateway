'use client';

import { Button } from '@/components/ui/button';

/**
 * Shown when a page cannot load its data. In production Next.js hides server error text from the
 * browser, so this cannot tell a stopped gateway from other failures: it gives both recovery steps.
 */
export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="module mx-auto mt-6 max-w-xl" aria-labelledby="error-heading">
      <h1 id="error-heading" className="module-head">
        This page could not load its data
      </h1>
      <div className="flex flex-col gap-3 p-3 text-[0.8125rem]">
        <p>The usual cause is that the gateway on this computer is not running. Start it in a terminal in the gateway folder, wait a few seconds, then try again:</p>
        <p className="text-muted">On Windows:</p>
        <code className="block bg-paper px-2 py-1.5">npm.cmd run dev</code>
        <p className="text-muted">On macOS or Linux:</p>
        <code className="block bg-paper px-2 py-1.5">npm run dev</code>
        <p className="text-muted">These are the setup commands from the README. If you run a built copy, start it with npm start instead (npm.cmd start on Windows), after npm run build.</p>
        <p className="text-muted">If the gateway is running and this keeps happening, check data/logs/gateway.log in the gateway folder.</p>
        <Button type="button" className="self-start" onClick={reset}>
          Try again
        </Button>
      </div>
    </section>
  );
}
