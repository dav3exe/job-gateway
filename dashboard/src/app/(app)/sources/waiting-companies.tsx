'use client';

import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { waitingCompanies, type WaitingCompany } from '@/lib/inboxes';
import type { ExpectedReply } from '@/schemas/gateway.schema';

/** Fewer companies than this are found at a glance, so no search box. */
const SEARCH_FROM = 9;
/** A short list stays one column, so it reads as a list and not as one line; each column after that takes this many more. */
const PER_COLUMN = 5;
const MAX_COLUMNS = 4;

/** The company a note is open for, and the point on screen it opens from. */
interface Note {
  company: WaitingCompany;
  x: number;
  y: number;
  from: 'mouse' | 'keyboard' | 'touch';
}

/**
 * Who the owner is waiting to hear from: the same for every inbox, so it is said once above them, closed behind its
 * count. A list to read, so nothing in it looks like a button. Hovering over a company, or tapping or tabbing to it,
 * says which inbox a reply is looked for in.
 */
export function WaitingCompanies({ items }: { items: ExpectedReply[] }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [oldestFirst, setOldestFirst] = useState(false);
  const { companies, unnamed } = waitingCompanies(items);
  const wanted = query.trim().toLowerCase();
  const found = companies.filter((company) => company.name.toLowerCase().includes(wanted));
  if (oldestFirst) found.reverse();
  const count = companies.length;
  const flipLabel = oldestFirst ? 'Show newest first' : 'Show oldest first';
  const missing =
    unnamed === 0
      ? null
      : `${String(unnamed)} ${unnamed === 1 ? "application doesn't have a company name, so its reply is" : "applications don't have a company name, so their replies are"} harder to find. Your AI agent will add the name if the job post gives one.`;

  if (count === 0) {
    return (
      <div className="border-t border-line-soft bg-paper px-5 py-2.5 text-sm">
        <p>{missing ?? "You're not waiting to hear from any company yet. Once you apply for a job, we'll look for the reply."}</p>
      </div>
    );
  }
  return (
    <div className="border-t border-line-soft bg-paper">
      <div className="flex flex-wrap items-center gap-x-3 px-5 py-1 max-md:gap-x-1">
        <p className="text-sm font-bold max-md:flex-1">
          Waiting to hear from <span className="num">{count}</span> {count === 1 ? 'company' : 'companies'}
        </p>
        {open ? (
          <p className="text-[0.8125rem] text-muted max-md:order-last max-md:w-full max-md:pb-2">Dates show when you applied, {oldestFirst ? 'oldest' : 'newest'} first</p>
        ) : null}
        <div className="ml-auto flex items-center gap-3 max-md:gap-1">
          {open && count > 1 ? (
            <Tooltip>
              <TooltipTrigger
                type="button"
                className="icon-btn hover:bg-line max-md:size-9"
                aria-label={flipLabel}
                onClick={() => {
                  setOldestFirst(!oldestFirst);
                }}
              >
                {oldestFirst ? <ArrowUpNarrowWide aria-hidden className="size-4.5" /> : <ArrowDownWideNarrow aria-hidden className="size-4.5" />}
              </TooltipTrigger>
              <TooltipContent>{flipLabel}</TooltipContent>
            </Tooltip>
          ) : null}
          <Button
            type="button"
            variant="text"
            size="text"
            className="min-h-9 text-[0.8125rem]"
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
      </div>
      <div id={id} hidden={!open} className="px-5 pb-3.5">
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
        {/* A new list for each order, so it starts from its top again. */}
        <CompanyList key={String(oldestFirst)} companies={found} />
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

/** The companies, read down one column and then the next, with one note that keeps to the right of the pointer. */
function CompanyList({ companies }: { companies: WaitingCompany[] }) {
  const list = useRef<HTMLUListElement>(null);
  const [note, setNote] = useState<Note | null>(null);
  const columns = Math.min(MAX_COLUMNS, Math.max(1, Math.ceil(companies.length / PER_COLUMN)));
  const noteAtName = (company: WaitingCompany, row: HTMLElement, from: 'keyboard' | 'touch') => {
    const name = (row.firstElementChild ?? row).getBoundingClientRect();
    setNote({ company, from, x: from === 'touch' ? name.left : name.right, y: from === 'touch' ? name.bottom : name.top + name.height / 2 });
  };
  return (
    <div className="scroll-panel -mr-2.5 max-h-88 overflow-y-auto overscroll-contain pr-2.5">
      <ul
        ref={list}
        className="gap-x-8 [column-rule:1px_solid_var(--color-edge)]"
        style={{ columns: `${String(columns)} 16rem`, maxWidth: columns < MAX_COLUMNS ? `${String(columns * 20.5)}rem` : undefined }}
        onPointerLeave={() => {
          setNote(null);
        }}
      >
        {companies.map((company) => (
          <li key={company.name} className="break-inside-avoid border-b border-line">
            <button
              type="button"
              className="flex w-full cursor-default items-baseline justify-between gap-4 py-1.5 text-left text-sm -outline-offset-2"
              onPointerMove={(event) => {
                if (event.pointerType === 'mouse') setNote({ company, from: 'mouse', x: event.clientX, y: event.clientY });
              }}
              onClick={(event) => {
                if (!window.matchMedia('(hover: hover)').matches) noteAtName(company, event.currentTarget, 'touch');
              }}
              onFocus={(event) => {
                if (event.currentTarget.matches(':focus-visible')) noteAtName(company, event.currentTarget, 'keyboard');
              }}
              onBlur={() => {
                setNote((current) => (current?.company.name === company.name ? null : current));
              }}
            >
              <span className="min-w-0 font-medium break-words">{company.name}</span>
              <span className="num shrink-0 text-[0.8125rem] leading-5 text-muted">{company.when}</span>
              <span className="sr-only">{company.where}</span>
            </button>
          </li>
        ))}
      </ul>
      <Tooltip
        open={note !== null}
        onOpenChange={(next) => {
          if (!next) setNote(null);
        }}
      >
        {/* The note hangs from this point, not from a row, so it can sit beside the pointer and move with it. */}
        <TooltipTrigger asChild>
          <span aria-hidden className="pointer-events-none fixed" style={{ left: note?.x, top: note?.y }} />
        </TooltipTrigger>
        {note ? (
          <TooltipContent
            side={note.from === 'touch' ? 'bottom' : 'right'}
            align={note.from === 'touch' ? 'start' : 'center'}
            sideOffset={note.from === 'mouse' ? 16 : 8}
            updatePositionStrategy="always"
            className="note-through"
            // Pressing another company moves the note there; it must not close it first.
            onPointerDownOutside={(event) => {
              if (event.target instanceof Node && list.current?.contains(event.target)) event.preventDefault();
            }}
          >
            <b className="block">{note.company.name}</b>
            {note.company.where}
          </TooltipContent>
        ) : null}
      </Tooltip>
    </div>
  );
}
