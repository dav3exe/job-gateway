'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { Module } from '@/components/module';
import { RetryButton } from '@/components/retry-button';
import { SkillCredit } from '@/components/skill-credit';
import { SkillSuggestions } from '@/components/skill-suggestions';
import { Button } from '@/components/ui/button';
import { GatewayError } from '@/lib/gateway-core';
import { browserGateway, type SkillState } from '@/lib/gateway-browser';
import { gatewayKeys } from '@/lib/query-keys';
import { skillView, type SkillAction, type SkillView } from '@/lib/skill-state';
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
          <SkillGroups skills={skills.data} states={adding.can ? adding.states : null} />
        </>
      )}
      <SkillSuggestions />
    </Module>
  );
}

/** The skills the agent has, then the ones it can get. With none added yet, or no gateway here, it is one plain list. */
function SkillGroups({ skills, states }: { skills: PublishedSkill[]; states: Map<string, SkillState> | null }) {
  const rows = skills.map((skill) => ({ skill, view: states ? skillView(states.get(skill.slug), skill.version) : null }));
  const added = rows.filter((row) => row.view?.added);
  const groups = added.length > 0 ? [{ title: 'Your agent has', rows: added }, { title: 'You can add', rows: rows.filter((row) => !row.view?.added) }] : [{ title: null, rows }];
  return groups
    .filter((group) => group.rows.length > 0)
    .map((group) => (
      <section key={group.title ?? 'all'} aria-label={group.title ?? undefined}>
        {group.title ? <h3 className="border-t border-line-soft bg-paper px-4 py-2 text-xs font-bold text-muted">{group.title}</h3> : null}
        <ul>
          {group.rows.map(({ skill, view }) => (
            <SkillRow key={skill.slug} skill={skill} view={view} />
          ))}
        </ul>
      </section>
    ));
}

/**
 * One skill: its name and one line, opening on what it does and whose work it builds on. Its one button is always at
 * the right, and a sentence shows under it only while the agent has to ask the owner or after something did not work.
 * `view` is null when this browser cannot add skills (no buttons then).
 */
function SkillRow({ skill, view }: { skill: PublishedSkill; view: SkillView | null }) {
  const client = useQueryClient();
  const send = useMutation({
    mutationFn: async (action: SkillAction) => (action === 'remove' ? browserGateway.removeSkill(skill.slug) : browserGateway.offerSkill(await fetchPackage(skill.slug))),
    onSuccess: (saved) => {
      client.setQueryData<SkillState[]>(gatewayKeys.skillStates(), (old) => [...(old ?? []).filter((item) => item.slug !== saved.slug), saved]);
    },
  });
  const action = view?.action ?? null;
  return (
    <li className="relative border-t border-line-soft">
      <details className="group">
        <summary
          className={cn(
            'cursor-pointer list-none px-4 py-3 text-[0.8125rem] transition-colors duration-200 ease-out hover:bg-paper focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden',
            view && 'pr-32',
          )}
        >
          <span className="flex items-center gap-1.5 font-bold">
            <span className="min-w-0 break-words">{skill.name}</span>
            <ChevronDown aria-hidden size={14} strokeWidth={1.75} className="shrink-0 text-muted group-open:rotate-180" />
          </span>
          <span className="block max-w-[70ch] text-pretty break-words text-muted">{skill.summary}</span>
        </summary>
        <div className="flex flex-col gap-3 px-4 pt-1 pb-4">
          <p className="max-w-[70ch] text-[0.8125rem] break-words whitespace-pre-line">{skill.whatItDoes}</p>
          <p className="num text-xs text-muted">
            Version {skill.version}
            {view?.olderVersion ? `. Your agent has version ${String(view.olderVersion)}.` : null}
          </p>
          {action === 'update' ? (
            <Button type="button" variant="text" size="text" className="self-start" disabled={send.isPending} onClick={() => send.mutate('remove')}>
              Remove from my agent
            </Button>
          ) : null}
          {skill.credit ? <SkillCredit {...skill.credit} /> : null}
        </div>
      </details>
      {action ? (
        <Button
          type="button"
          size="sm"
          className="absolute top-3 right-4 min-w-22"
          aria-label={`${view?.actionLabel ?? ''}: ${skill.name}`}
          disabled={send.isPending}
          aria-busy={send.isPending}
          onClick={() => send.mutate(action)}
        >
          {send.isPending ? 'Sending…' : view?.actionLabel}
        </Button>
      ) : null}
      <div role="status">{view?.line ? <p className="max-w-[calc(70ch+2rem)] px-4 pb-3 text-[0.8125rem] text-pretty break-words">{view.line}</p> : null}</div>
      {send.isError ? (
        <p role="alert" className="max-w-[calc(70ch+2rem)] px-4 pb-3 text-[0.8125rem] text-pretty text-red">
          {send.error instanceof Error ? send.error.message : 'That did not work. Try again.'}
        </p>
      ) : null}
    </li>
  );
}
