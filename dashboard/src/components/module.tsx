import Link from 'next/link';
import { cn } from '@/lib/utils';

interface ModuleProps {
  id?: string;
  title: string;
  /** Heading level inside the page outline. */
  level?: 'h2' | 'h3';
  action?: { href: string; label: string };
  /** Short text or a badge at the far right of the head, such as "7 jobs" or the job's status. */
  aside?: React.ReactNode;
  /** The head is for screen readers only, where a tab right above already names the module. */
  headHidden?: boolean;
  /** Something in here waits for the owner: a red edge along the top. */
  needsOwner?: boolean;
  className?: string;
  children: React.ReactNode;
}

/** The dashboard's one container: a white box with a hairline edge and a plain title. */
export function Module({ id, title, level = 'h2', action, aside, headHidden = false, needsOwner = false, className, children }: ModuleProps) {
  const Heading = level;
  return (
    <section id={id} className={cn('module', needsOwner && 'needs-owner', className)} aria-label={title}>
      <Heading className={headHidden ? 'sr-only' : 'module-head'}>
        {title}
        {aside ? <span className="head-aside">{aside}</span> : null}
        {action ? (
          <Link href={action.href} className="head-link">
            {action.label}
          </Link>
        ) : null}
      </Heading>
      {children}
    </section>
  );
}
