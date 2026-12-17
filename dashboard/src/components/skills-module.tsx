'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Minus, Plus } from 'lucide-react';
import { Module } from '@/components/module';
import { RetryButton } from '@/components/retry-button';
import { SkillCredit } from '@/components/skill-credit';
import { Button } from '@/components/ui/button';
import { GatewayError } from '@/lib/gateway-core';
import { browserGateway, type SkillState } from '@/lib/gateway-browser';
import { gatewayKeys } from '@/lib/query-keys';
import { skillView, type SkillAction } from '@/lib/skill-state';
import { cn } from '@/lib/utils';
import { publishedSkillsSchema, skillPackageSchema, type PublishedSkill, type SkillPackage } from '@/schemas/skill.schema';

/** The catalogue changes a few times a month, and every read wakes the free database. */
const STALE_MS = 10 * 60_000;

async function fetchSkills(): Promise<PublishedSkill[]> {
  const response = await fetch('/api/skills');
  if (!response.ok) throw new Error(`Reading the skills failed (${String(response.status)}).`);
  return publishedSkillsSchema.parse(await response.json()).data;
}

/** One skill with its files, from our own server, for the browser to hand to the owner's gateway. */
async function fetchPackage(slug: string): Promise<SkillPackage> {
  const response = await fetch(`/api/skills/${encodeURIComponent(slug)}`);
  if (response.status === 404) throw new Error('This skill was taken down. Reload the page.');
  if (!response.ok) throw new Error(`Reading the skill failed (${String(response.status)}). Try again.`);
  return skillPackageSchema.parse(await response.json()).data;
}

/** Can this browser add skills: only with the paired gateway answering, and one new enough to know about them. */
type Adding = { can: true; states: Map<string, SkillState> } | { can: false; why: string | null; retry?: () => Promise<unknown> };

/**
 * The Agent page's list of published skills, from our own server (accounts only), with or without a paired gateway.
 * With it (S2), each skill can be added to the owner's agent: the browser hands the skill to the gateway, and the
 * agent explains it and asks the owner in its own chat. Where each skill stands comes from the gateway.
 */
export function SkillsModule({ gateway }: { gateway: boolean }) {
  const skills = useQuery({ queryKey: ['account', 'skills'], queryFn: fetchSkills, staleTime: STALE_MS });
  const states = useQuery({ queryKey: gatewayKeys.skillStates(), queryFn: () => browserGateway.skillStates(), enabled: gateway, retry: false });
  const count = skills.data?.length ?? 0;
  const adding: Adding = !gateway
    ? { can: false, why: 'To add a skill to your agent, start your gateway and open this page on the computer where it runs.' }
    : states.isPending
      ? { can: false, why: null }
      : states.isError
        ? states.error instanceof GatewayError && states.error.status === 404
          ? { can: false, why: 'Update the Job Gateway app to add skills to your agent from here.' }
          : { can: false, why: 'Your gateway did not say which skills your agent has.', retry: () => states.refetch() }
        : { can: true, states: new Map(states.data.map((state) => [state.slug, state])) };
  return (
    <Module id="skills" title="Skills for your agent" aside={count > 0 ? `${String(count)} ${count === 1 ? 'skill' : 'skills'}` : undefined} className="scroll-mt-2">
      {skills.isPending ? (
        <p className="px-4 py-3 text-[0.8125rem] text-muted">Loading…</p>
      ) : skills.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-[0.8125rem] text-muted">
          <p>The skills could not be loaded.</p>
          <RetryButton onRetry={() => skills.refetch()} />
        </div>
      ) : count === 0 ? (
        <p className="max-w-[70ch] px-4 py-3 text-[0.8125rem] text-pretty text-muted">No skills yet. When our team has checked one, it shows here.</p>
      ) : (
        <>
          <div className="flex flex-col gap-2 px-4 py-3 text-[0.8125rem]">
            <p className="max-w-[70ch] text-pretty">
              A skill teaches your agent to do one task well. Our team reads every line of a skill before it shows here. Add one, and your agent will explain it and ask
              you before setting it up.
            </p>
            {!adding.can && adding.why ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-muted" role={adding.retry ? 'alert' : undefined}>
                <p className="max-w-[70ch] text-pretty">{adding.why}</p>
                {adding.retry ? <RetryButton onRetry={adding.retry} /> : null}
              </div>
            ) : null}
          </div>
          <ul>
            {skills.data.map((skill) => (
              <SkillRow key={skill.slug} skill={skill} state={adding.can ? (adding.states.get(skill.slug) ?? null) : undefined} />
            ))}
          </ul>
        </>
      )}
    </Module>
  );
}

const TONES = { muted: 'text-muted', ink: 'font-bold text-ink', alarm: 'font-bold text-red' } as const;

/**
 * One skill: its name and one line, opening on what it does and whose work it builds on. At the right, where it
 * stands for this owner's agent and the one thing to do next; under it, one plain line on what happens now.
 * `state` is undefined when this browser cannot add skills (no buttons then), null when the skill was never offered.
 */
function SkillRow({ skill, state }: { skill: PublishedSkill; state: SkillState | null | undefined }) {
  const client = useQueryClient();
  const send = useMutation({
    mutationFn: async (action: SkillAction) => (action === 'remove' ? browserGateway.removeSkill(skill.slug) : browserGateway.offerSkill(await fetchPackage(skill.slug))),
    onSuccess: (saved) => {
      client.setQueryData<SkillState[]>(gatewayKeys.skillStates(), (old) => [...(old ?? []).filter((item) => item.slug !== saved.slug), saved]);
    },
  });
  const view = state === undefined ? null : skillView(state ?? undefined, skill.version);
  const action = view?.action ?? null;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)] border-t border-line-soft sm:grid-cols-[minmax(0,1fr)_auto]">
      <details className="group sm:col-start-1 sm:row-start-1 sm:row-end-3">
        <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 transition-colors duration-200 ease-out hover:bg-paper focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1 text-[0.8125rem]">
            <span className="block font-bold break-words">{skill.name}</span>
            <span className="block max-w-[70ch] text-pretty break-words text-muted">{skill.summary}</span>
          </span>
          <Plus aria-hidden size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 group-open:hidden" />
          <Minus aria-hidden size={16} strokeWidth={1.5} className="mt-0.5 hidden shrink-0 group-open:block" />
        </summary>
        <div className="flex flex-col gap-3 px-4 pt-1 pb-4">
          <p className="max-w-[70ch] text-[0.8125rem] break-words whitespace-pre-line">{skill.whatItDoes}</p>
          <p className="num text-xs text-muted">Version {skill.version}</p>
          {skill.credit ? <SkillCredit {...skill.credit} /> : null}
        </div>
      </details>
      {view && (view.label || action) ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-3 text-[0.8125rem] sm:col-start-2 sm:row-start-1 sm:justify-end sm:pt-3 sm:pb-0 sm:pl-6">
          {view.label ? <span className={cn('whitespace-nowrap', TONES[view.tone])}>{view.label}</span> : null}
          {action ? (
            <Button type="button" size="sm" disabled={send.isPending} aria-busy={send.isPending} onClick={() => send.mutate(action)}>
              {send.isPending ? (action === 'remove' ? 'Asking your agent…' : 'Sending to your agent…') : view.actionLabel}
            </Button>
          ) : null}
        </div>
      ) : null}
      {view?.note || send.isError ? (
        <div className="flex flex-col gap-1 px-4 pb-3 text-[0.8125rem] sm:col-span-2">
          {view?.note ? <p className="max-w-[70ch] text-pretty break-words text-muted">{view.note}</p> : null}
          {send.isError ? (
            <p role="alert" className="max-w-[70ch] text-pretty text-red">
              {send.error instanceof Error ? send.error.message : 'That did not work. Try again.'}
            </p>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
