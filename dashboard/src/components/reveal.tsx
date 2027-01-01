import type { ReactNode } from 'react';

/** Something that comes and goes with a choice: it fades in while it opens to its own height, and out the same way. */
export function Reveal({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
  return (
    <div id={id} className="reveal" data-open={open} inert={!open}>
      <div>{children}</div>
    </div>
  );
}
