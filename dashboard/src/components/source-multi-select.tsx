'use client';

import { ChevronDown } from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useId, useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { fieldClasses } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { SourceIcon, type SourcePlatform } from './source-icon';
import { Button } from '@/components/ui/button';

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
  const idBase = useId();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [chosen, setChosen] = useState<SourcePlatform[]>(selected);
  const [open, setOpen] = useState(false);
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
    setOpen(false);
    // The pages with this filter read their address in the browser (useAddress), so changing it is enough.
    window.history.pushState(null, '', text ? `${pathname}?${text}` : pathname);
  };

  return (
    <div className="relative">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger className={cn(fieldClasses, 'flex cursor-pointer items-center gap-2 text-left text-[0.8125rem]')}>
          <span className="text-xs text-muted">From</span>
          <span className="truncate font-bold">{summary}</span>
          <ChevronDown aria-hidden className="ml-auto size-3.5 shrink-0" strokeWidth={1.75} />
        </PopoverTrigger>
        <PopoverContent>
          <div role="group" aria-label="Show posts from">
            {options.map((option) => {
              const id = `${idBase}-${option}`;
              return (
                <label key={option} htmlFor={id} className="flex min-h-9 cursor-pointer items-center gap-2 px-1.5 text-[0.8125rem] transition-colors duration-200 ease-out hover:bg-paper">
                  <Checkbox
                    id={id}
                    checked={chosen.includes(option)}
                    onCheckedChange={() => {
                      toggle(option);
                    }}
                  />
                  <SourceIcon platform={option} />
                  {LABELS[option]}
                </label>
              );
            })}
            {mode === 'navigate' ? (
              <Button type="button" className="mt-1.5 w-full" onClick={apply}>
                Apply
              </Button>
            ) : (
              <p className="px-1.5 pt-1 text-xs text-muted">Then press Search.</p>
            )}
          </div>
        </PopoverContent>
      </Popover>
      {mode === 'form' ? <input type="hidden" name={name} value={value} /> : null}
    </div>
  );
}
