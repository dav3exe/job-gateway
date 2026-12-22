'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { waitingCompanies } from '@/lib/inboxes';
import type { ExpectedReply } from '@/schemas/gateway.schema';

/** Fewer companies than this are found at a glance, so no search box. */
const SEARCH_FROM = 9;

/**
 * Who the owner is waiting to hear from: the same for every inbox, so it is said once above them, closed behind its
 * count. Hovering over a company, or tapping or tabbing to it, says which inbox a reply is looked for in.
 */
export function WaitingCompanies({ items }: { items: ExpectedReply[] }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState<string | null>(null);
  const { companies, unnamed } = waitingCompanies(items);
  const wanted = query.trim().toLowerCase();
  const found = companies.filter((company) => company.name.toLowerCase().includes(wanted));
  const count = companies.length;
  const missing =
    unnamed === 0
      ? null
      : `${String(unnamed)} ${unnamed === 1 ? "application doesn't have a company name, so its reply is" : "applications don't have a company name, so their replies are"} harder to find. Your AI agent will add the name if the job post gives one.`;

  if (count === 0) {
    return (
      <div className="border-t border-line-soft bg-paper px-4 py-2.5 text-sm">
        <p>{missing ?? "You're not waiting to hear from any company yet. Once you apply for a job, we'll look for the reply."}</p>
      </div>
    );
  }
  return (
    <div className="border-t border-line-soft bg-paper">
      <div className="flex flex-wrap items-center gap-x-3 px-4 py-1">
        <p className="text-sm font-bold">
          Waiting to hear from <span className="num">{count}</span> {count === 1 ? 'company' : 'companies'}
        </p>
        <Button
          type="button"
          variant="text"
          size="text"
          className="ml-auto min-h-9 text-[0.8125rem]"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => {
            setOpen(!open);
            setQuery('');
          }}
        >
          {open ? 'Hide list' : 'Show list'}
        </Button>
      </div>
      <div id={id} hidden={!open} className="px-4 pb-3.5">
        {count >= SEARCH_FROM ? (
          <div className="mb-2.5 max-w-80">
            <Label htmlFor={`${id}-find`} className="mb-1 block">Find a company</Label>
            <Input
              id={`${id}-find`}
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
            />
          </div>
        ) : null}
        <ul className="grid max-h-58 grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-x-6 overflow-y-auto overscroll-contain">
          {found.map((company) => (
            <li key={company.name} className="border-b border-line-soft">
              <Tooltip
                open={shown === company.name}
                onOpenChange={(next) => {
                  setShown((current) => (next ? company.name : current === company.name ? null : current));
                }}
              >
                <TooltipTrigger
                  type="button"
                  // A tap or click opens it too: a tooltip by itself closes on both.
                  onPointerDown={(event) => {
                    event.preventDefault();
                  }}
                  onClick={(event) => {
                    event.preventDefault();
                    setShown(company.name);
                  }}
                  className="flex min-h-8 w-full items-start justify-between gap-3 px-1.5 py-1 text-left text-sm -outline-offset-2 data-[state=delayed-open]:bg-white data-[state=instant-open]:bg-white"
                >
                  <span className="min-w-0 break-words">{company.name}</span>
                  <span className="num shrink-0 text-[0.8125rem] leading-5 text-muted">{company.when}</span>
                </TooltipTrigger>
                <TooltipContent>{company.where}</TooltipContent>
              </Tooltip>
            </li>
          ))}
        </ul>
        {found.length === 0 ? <p className="mt-2 text-[0.8125rem] text-muted">No company on this list matches that name.</p> : null}
        <p className="mt-2.5 max-w-[80ch] text-[0.8125rem] text-muted">
          We look in the inbox you applied with. If we don&apos;t know which one that was, we look in every inbox that checks for replies. We stop looking once you get an offer,
          aren&apos;t selected, or 120 days have passed.
        </p>
        {missing ? <p className="mt-1.5 max-w-[80ch] text-[0.8125rem] text-muted">{missing}</p> : null}
      </div>
    </div>
  );
}
