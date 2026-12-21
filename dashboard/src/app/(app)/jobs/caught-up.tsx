'use client';

import Link from 'next/link';
import { Bot, ChevronRight, FilePen, Inbox, ListChecks, NotebookPen, Send, Star, Undo2, type LucideIcon } from 'lucide-react';
import { onOurServer, useDataSource } from '@/components/data-source';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import { setupLinks } from '@/lib/setup-links';
import type { Summary } from '@/schemas/gateway.schema';

interface Step {
  key: string;
  href: string;
  icon: LucideIcon;
  title: string;
  detail: string;
}

interface CaughtUpProps {
  /** Job counts (kind job), for the follow-up steps. */
  summary: Summary;
  /** Drafts of any kind waiting for the owner's approval. */
  draftsPending: number;
  /** Nowhere to read jobs from yet: no watched chat, alert inbox or job site. */
  noSources: boolean;
  /** The owner's general instructions are not written yet. */
  noInstructions: boolean;
  /** Whether an agent is listening or working; null when the gateway's health could not be read. */
  agentOn: boolean | null;
  /** When the newest job was found, or null when none exists yet. */
  newestAt: string | null;
  /** A source filter is on, so "nothing new" is only about those sources. */
  filtered: boolean;
}

const plural = (count: number, one: string, many = `${one}s`) => `${String(count)} ${count === 1 ? one : many}`;

/**
 * Shown in place of an empty New list (and when Shortlisted is empty too), so an empty inbox reads as
 * "caught up, here is what to do next" rather than "nothing to do here" (Tolu, 12 Dec 2026). Steps come
 * from real counts only: what blocks new jobs first (no sources, no instructions, no agent), then work still open (the shortlist,
 * drafts, applied jobs to follow up, skipped jobs to look over), then more places to look.
 */
export function CaughtUp({ summary, draftsPending, noSources, noInstructions, agentOn, newestAt, filtered }: CaughtUpProps) {
  const source = useDataSource();
  const links = setupLinks(source);
  const hosted = onOurServer(source);
  const steps: Step[] = [];
  // Setup is only mentioned when there is nowhere to read jobs from; a set-up gateway is never told to set up.
  if (noSources) {
    steps.push({
      key: 'setup',
      href: links.setup,
      icon: ListChecks,
      title: 'Set up where jobs come from',
      detail: hosted ? 'No job websites are set up yet, so no jobs can arrive.' : 'No chats, job websites or alert emails are set up yet, so no jobs can arrive.',
    });
  } else if (noInstructions) {
    steps.push({
      key: 'instructions',
      href: links.instructions,
      icon: NotebookPen,
      title: 'Tell your agent what you want',
      detail: 'Tell it the roles, places and pay you want, and what to skip. It makes better choices with your own words.',
    });
  }
  if (agentOn === false) {
    steps.push({
      key: 'agent',
      href: links.startAgent,
      icon: Bot,
      title: 'Start your agent',
      detail: hosted ? 'Your websites are searched only when your agent runs.' : 'New jobs and website searches wait until your AI agent is running.',
    });
  }
  if (summary.shortlisted > 0) {
    steps.push({
      key: 'shortlisted',
      href: '/jobs?status=shortlisted',
      icon: Star,
      title: `Work through ${plural(summary.shortlisted, 'shortlisted job')}`,
      detail: 'Jobs you or your agent marked as worth applying to.',
    });
  }
  if (draftsPending > 0) {
    steps.push({
      key: 'drafts',
      href: '/agent#approval',
      icon: FilePen,
      title: `Approve ${plural(draftsPending, 'draft')}`,
      detail: 'Your agent wrote them and sends nothing until you say yes.',
    });
  }
  if (summary.applied > 0) {
    steps.push({
      key: 'applied',
      href: '/jobs?status=applied',
      icon: Send,
      title: `Follow up on ${plural(summary.applied, 'job')} you applied to`,
      detail: 'Check for replies, and follow up where it has gone quiet.',
    });
  }
  if (summary.skipped > 0) {
    steps.push({
      key: 'skipped',
      href: '/jobs?status=skipped',
      icon: Undo2,
      title: `Look over ${plural(summary.skipped, 'skipped job')}`,
      detail: 'Your agent can be wrong. Put any job back with one click.',
    });
  }
  // With nothing set up, the first step already says it.
  if (!noSources) {
    steps.push({
      key: 'sources',
      href: '/sources',
      icon: Inbox,
      title: 'Add more places to look',
      detail: hosted ? 'More job websites mean more jobs.' : 'More chats, job websites or alert emails mean more jobs.',
    });
  }

  return (
    <Module title="Nothing new right now" className="lg:col-span-12">
      <p className="border-b border-line-soft px-3 py-2.5 text-[0.8125rem]">
        {filtered ? 'No new jobs from the sources you picked.' : newestAt ? 'Every job that came in has been shortlisted, applied to or skipped.' : 'No jobs have come in yet.'}{' '}
        {newestAt ? (
          <span className="text-muted">
            Last job found <TimeAgo iso={newestAt} />. New ones show here as they arrive.
          </span>
        ) : (
          <span className="text-muted">New ones show here as they arrive.</span>
        )}
      </p>
      <h3 className="px-3 pt-2.5 pb-1 text-[0.6875rem] font-bold tracking-[0.02em] text-muted">What you can do next</h3>
      <ul className="[&>li:last-child>a]:border-b-0">
        {steps.map((step) => (
          <li key={step.key}>
            <Link href={step.href} className="row-link grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center">
              <step.icon aria-hidden className="size-4 justify-self-center" strokeWidth={1.5} />
              <span className="min-w-0">
                <span className="block font-bold">{step.title}</span>
                <span className="block text-xs text-muted">{step.detail}</span>
              </span>
              <span aria-hidden className="flex size-7 items-center justify-center border border-line">
                <ChevronRight className="size-4" strokeWidth={1.5} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Module>
  );
}
