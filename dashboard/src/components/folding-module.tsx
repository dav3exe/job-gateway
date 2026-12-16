import { Minus, Plus } from 'lucide-react';

interface FoldingModuleProps {
  id: string;
  title: string;
  /** Open when the page loads. */
  defaultOpen?: boolean;
  className?: string;
  children: React.ReactNode;
}

/**
 * A module whose body folds away: the same hairline box and red-tabbed head, with a plus or minus at the
 * end of the head saying whether it is open. Native <details>, so it opens by keyboard and screen readers
 * announce it as expandable without any script; ScrollToHash opens it when a link points at it or inside it.
 */
export function FoldingModule({ id, title, defaultOpen = false, className = '', children }: FoldingModuleProps) {
  return (
    <details id={id} open={defaultOpen} className={`module group scroll-mt-2 ${className}`}>
      <summary className="module-head cursor-pointer list-none border-b-0 group-open:border-b transition-colors duration-200 ease-out hover:bg-paper [&::-webkit-details-marker]:hidden">
        <h2 className="contents">{title}</h2>
        <Plus aria-hidden size={16} strokeWidth={1.5} className="ml-auto group-open:hidden" />
        <Minus aria-hidden size={16} strokeWidth={1.5} className="ml-auto hidden group-open:block" />
      </summary>
      {children}
    </details>
  );
}
