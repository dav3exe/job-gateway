import Link from 'next/link';

interface ModuleProps {
  id?: string;
  title: string;
  /** Heading level inside the page outline. */
  level?: 'h2' | 'h3';
  action?: { href: string; label: string };
  className?: string;
  children: React.ReactNode;
}

/** A hairline-ruled work area headed by a small red tab: the dashboard's one container. */
export function Module({ id, title, level = 'h2', action, className = '', children }: ModuleProps) {
  const Heading = level;
  return (
    <section id={id} className={`module ${className}`} aria-label={title}>
      <Heading className="module-head">
        {title}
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
