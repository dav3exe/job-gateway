import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface FoldingModuleProps {
  id: string;
  title: string;
  /** A few words at the right of the head, such as the setting now. */
  aside?: React.ReactNode;
  /** Open when the page loads. */
  defaultOpen?: boolean;
  className?: string;
  children: React.ReactNode;
}

/**
 * A module whose body folds away, with a chevron that turns when it opens. Native <details>, so it opens by
 * keyboard and screen readers announce it as expandable without any script; ScrollToHash opens it when a link
 * points at it or inside it.
 */
export function FoldingModule({ id, title, aside, defaultOpen = false, className, children }: FoldingModuleProps) {
  return (
    <details id={id} open={defaultOpen} className={cn('module group scroll-mt-2', className)}>
      <summary className="module-head cursor-pointer list-none border-b-transparent transition-colors duration-150 ease-out group-open:border-b-line-soft hover:bg-paper [&::-webkit-details-marker]:hidden">
        <h2 className="contents">{title}</h2>
        {aside ? <span className="head-aside">{aside}</span> : null}
        <ChevronDown aria-hidden size={18} strokeWidth={1.75} className={cn('fold-chevron shrink-0 text-muted', !aside && 'ml-auto')} />
      </summary>
      {children}
    </details>
  );
}
