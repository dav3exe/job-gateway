import Image from 'next/image';
import Link from 'next/link';

const LINKS = [
  { href: '/testers', label: 'Notes for testers' },
  { href: '/versions', label: 'Versions' },
  { href: '/privacy', label: 'Privacy' },
] as const;

const linkClass = 'underline-offset-4 transition-colors duration-200 ease-out hover:underline aria-[current=page]:text-white aria-[current=page]:underline';

function PageLinks({ current }: { current?: string }) {
  return LINKS.map((link) => (
    <Link key={link.href} href={link.href} aria-current={current === link.href ? 'page' : undefined} className={linkClass}>
      {link.label}
    </Link>
  ));
}

/**
 * The top bar of the pages anyone can open (the sign-in page, notes for testers, versions, privacy): the brand, then the
 * three reading pages and Sign in. From 768 px it is one 56 px line; below, the reading pages move to a second row.
 * `signIn` is where Sign in goes: Google sign-in on the hosted dashboard, the sign-in page elsewhere.
 */
export function PublicHeader({ signIn, current }: { signIn: string; current?: string }) {
  return (
    <header className="bg-ink text-white">
      <div className="mx-auto flex h-14 w-full max-w-[76rem] items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="flex min-h-11 items-center gap-3">
          {/* The cropped mark on black: lighten drops its black ground into the bar's ink. The name beside it is the link text. */}
          <Image src="/brand/jg-mark.png" alt="" width={48} height={32} priority className="h-8 w-12 mix-blend-lighten" />
          <span className="text-[1.0625rem] leading-6 font-bold tracking-[-0.01em]">Job Gateway</span>
        </Link>
        <nav aria-label="About Job Gateway" className="ml-auto flex items-center gap-6 text-[0.8125rem] text-white/90 max-md:hidden">
          <PageLinks current={current} />
        </nav>
        <a
          href={signIn}
          className="flex min-h-10 items-center rounded-[2px] border border-white/40 px-4 text-[0.8125rem] font-medium transition-colors duration-200 ease-out hover:bg-white hover:text-ink max-md:ml-auto"
        >
          Sign in
        </a>
      </div>
      <nav aria-label="About Job Gateway" className="flex h-10 items-center gap-6 border-t border-white/15 px-4 text-[0.8125rem] text-white/90 sm:px-6 md:hidden">
        <PageLinks current={current} />
      </nav>
    </header>
  );
}
