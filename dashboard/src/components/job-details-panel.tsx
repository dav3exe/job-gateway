'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * The scrolling region around the selected job. When another job is shown it scrolls back to the
 * top, but it is never remounted, so keyboard focus and an open flyer dialog survive the minute refresh.
 */
export function JobDetailsPanel({ jobId, className, children }: { jobId: string; className?: string; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const shown = useRef(jobId);

  useEffect(() => {
    if (shown.current === jobId) return;
    shown.current = jobId;
    panel.current?.scrollTo({ top: 0 });
  }, [jobId]);

  return (
    <div ref={panel} tabIndex={0} role="region" aria-label="Job details" className={className}>
      {children}
    </div>
  );
}
