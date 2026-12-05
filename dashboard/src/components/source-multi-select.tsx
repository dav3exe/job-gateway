'use client';

import { ChevronDown } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { SourceIcon, type SourcePlatform } from './source-icon';

const LABELS: Record<SourcePlatform, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', web: 'Websites', email: 'Email' };

interface Props {
  options: SourcePlatform[];
  selected: SourcePlatform[];
  /** URL or form field name holding the comma-separated choice. */
  name: string;
  /**
   * navigate: Apply updates the page URL (Jobs, Messages). form: the choice is sent with the
   * surrounding GET form (Search, Sources).
   */
  mode: 'navigate' | 'form';
}

/** A dropdown with a tick box per source; ticking none or all means every source. */
export function SourceMultiSelect({ options, selected, name, mode }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [chosen, setChosen] = useState<SourcePlatform[]>(selected);
  const details = useRef<HTMLDetailsElement>(null);

  // Clicking anywhere outside the dropdown, or pressing Esc, closes it.
  useEffect(() => {
    const close = (event: PointerEvent | KeyboardEvent) => {
      const element = details.current;
      if (!element?.open) return;
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !element.contains(event.target as Node)) element.open = false;
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  const all = chosen.length === 0 || chosen.length === options.length;
  const summary = all ? 'All sources' : chosen.map((option) => LABELS[option]).join(', ');
  const value = all ? '' : chosen.join(',');

  const toggle = (option: SourcePlatform) => {
    setChosen((current) => (current.includes(option) ? current.filter((item) => item !== option) : options.filter((item) => current.includes(item) || item === option)));
  };

  const apply = () => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(name, value);
    else params.delete(name);
    // A new filter starts again from the first page.
    for (const key of ['cursor', 'trail', 'page', 'job']) params.delete(key);
    const text = params.toString();
    if (details.current) details.current.open = false;
    router.push(text ? `${pathname}?${text}` : pathname, { scroll: false });
  };

  return (
    <details ref={details} className="relative">
      <summary className="field flex min-h-9 cursor-pointer list-none items-center gap-2 text-[0.8125rem]">
        <span className="text-xs text-muted">From</span>
        <span className="truncate font-bold">{summary}</span>
        <ChevronDown aria-hidden className="ml-auto size-3.5 shrink-0" strokeWidth={1.75} />
      </summary>
      <fieldset className="absolute z-10 mt-1 w-56 border border-ink bg-white p-1.5">
        <legend className="sr-only">Show posts from</legend>
        {options.map((option) => (
          <label key={option} className="flex min-h-9 cursor-pointer items-center gap-2 px-1.5 text-[0.8125rem] hover:bg-paper">
            <input type="checkbox" checked={chosen.includes(option)} onChange={() => { toggle(option); }} className="size-4 accent-ink" />
            <SourceIcon platform={option} />
            {LABELS[option]}
          </label>
        ))}
        {mode === 'navigate' ? (
          <button type="button" className="btn mt-1.5 w-full" onClick={apply}>
            Apply
          </button>
        ) : (
          <p className="px-1.5 pt-1 text-xs text-muted">Then press Search.</p>
        )}
      </fieldset>
      {mode === 'form' ? <input type="hidden" name={name} value={value} /> : null}
    </details>
  );
}
