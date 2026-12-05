import type { SVGProps } from 'react';

interface ScrollTextIconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  /** Width and height in px. */
  size?: number;
}

/**
 * The "scroll-text" outline icon, drawn inline so it works offline with no icon fetch.
 * Paths copied from Lucide (lucide-react 1.86.0, ISC licence, https://lucide.dev/icons/scroll-text).
 * Decorative: the button that holds it carries the accessible name.
 */
export function ScrollTextIcon({ size = 16, strokeWidth = 1.5, ...props }: ScrollTextIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path d="M15 12h-5" />
      <path d="M15 8h-5" />
      <path d="M19 17V5a2 2 0 0 0-2-2H4" />
      <path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3" />
    </svg>
  );
}
