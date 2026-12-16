'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';

/**
 * The job this panel is writing into the address by itself (the first job, not a tap). Kept in memory,
 * not in Web Storage (which some browsers block), and only for that one navigation: RevealOnSmallScreens
 * reads it when the selection lands and it is gone right after, so a later explicit pick of the same job
 * (from Search, say) still scrolls to it on a phone.
 */
let autoPicked: string | null = null;

/** True when this selection is the panel's own pick; clears the note once the current effects have run. */
export function isAutoPicked(jobId: string): boolean {
  if (autoPicked !== jobId) {
    autoPicked = null;
    return false;
  }
  // Effects can run twice in a row (React's development checks), so clear after this task, not now.
  setTimeout(() => {
    if (autoPicked === jobId) autoPicked = null;
  }, 0);
  return true;
}

interface JobDetailsPanelProps {
  jobId: string;
  /** True when the address names this job; false when it is shown only because it is first in the list. */
  chosen: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * The scrolling region around the selected job. When another job is shown it scrolls back to the
 * top, but it is never remounted, so keyboard focus survives. A job shown only because it was first
 * in the list is written into the address (job=<id>), so the minute refresh keeps showing it even
 * when newer jobs arrive, and an open flyer dialog is not swapped or closed under the owner.
 */
export function JobDetailsPanel({ jobId, chosen, className, children }: JobDetailsPanelProps) {
  const panel = useRef<HTMLDivElement>(null);
  const shown = useRef(jobId);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (shown.current === jobId) return;
    shown.current = jobId;
    panel.current?.scrollTo({ top: 0 });
  }, [jobId]);

  useEffect(() => {
    if (chosen) return;
    // Tell RevealOnSmallScreens this selection was not a tap, so a phone does not jump past the list.
    autoPicked = jobId;
    const params = new URLSearchParams(searchParams.toString());
    params.set('job', jobId);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [chosen, jobId, pathname, router, searchParams]);

  return (
    <div ref={panel} tabIndex={0} role="region" aria-label="Job details" className={className}>
      {children}
    </div>
  );
}
