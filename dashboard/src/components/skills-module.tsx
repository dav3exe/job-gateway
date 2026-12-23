'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  if (skills.isPending || skills.isError || count === 0) {
    return (
      <>
        <Module id="skills" title="Skills" className="scroll-mt-2">
          {skills.isPending ? (
            <p className="px-5 py-4 text-[0.8125rem] text-muted">Loading…</p>
          ) : skills.isError ? (
            <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-4 text-[0.8125rem] text-muted">
              <p>The skills could not be loaded.</p>
              <RetryButton onRetry={() => skills.refetch()} />
            </div>
          ) : (
            <p className="max-w-[70ch] px-5 py-4 text-[0.8125rem] text-pretty text-muted">No skills yet. When our team has checked one, it shows here.</p>
          )}
        </Module>
        <SkillSuggestions />
      </>
    );
  }
  return (
    <>
      {!adding.can && adding.why ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[0.8125rem] text-muted" role={adding.retry ? 'alert' : undefined}>
          <p className="max-w-[70ch] text-pretty">{adding.why}</p>
          {adding.retry ? <RetryButton onRetry={adding.retry} /> : null}
        </div>
      ) : null}
      <SkillGroups skills={skills.data} states={adding.can ? adding.states : null} />
      <SkillSuggestions />
    </>
  );
}

/** What the agent can get, then what it has. With no gateway here, nothing can be added, so it is one plain list. */
function SkillGroups({ skills, states }: { skills: PublishedSkill[]; states: Map<string, SkillState> | null }) {
  const rows = skills.map((skill) => ({ skill, view: states ? skillView(states.get(skill.slug), skill.version) : null }));
  const groups = states
    ? [
        { title: 'You can add', rows: rows.filter((row) => !row.view?.added) },
        { title: 'Your agent has', rows: rows.filter((row) => row.view?.added) },
      ]
    : [{ title: 'Skills', rows }];
  return groups
    .filter((group) => group.rows.length > 0)
    .map((group, index) => (
      <Module key={group.title} id={index === 0 ? 'skills' : undefined} title={group.title} aside={`${String(group.rows.length)} ${group.rows.length === 1 ? 'skill' : 'skills'}`} className="scroll-mt-2">
        <ul>
          {group.rows.map(({ skill, view }) => (
            <SkillRow key={skill.slug} skill={skill} view={view} />
          ))}
        </ul>
      </Module>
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
    <li className="relative border-b border-line-soft last:border-b-0">
      <details className="group">
        <summary
          className={cn(
            'cursor-pointer list-none px-5 py-4 text-[0.8125rem] transition-colors duration-200 ease-out hover:bg-paper focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden',
            view && 'pr-32',
          )}
        >
          <span className="block font-bold break-words">{skill.name}</span>
          <span className="block max-w-[70ch] text-pretty break-words text-muted">{skill.summary}</span>
          <span className="mt-1 block font-medium underline decoration-edge underline-offset-4 group-open:hidden">See what it does</span>
          <span className="mt-1 hidden font-medium underline decoration-edge underline-offset-4 group-open:block">Show less</span>
        </summary>
        <div className="flex flex-col gap-3 px-5 pt-1 pb-4">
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
          variant={action === 'remove' ? 'ghost' : 'default'}
          className="absolute top-4 right-5 min-w-20"
          aria-label={`${view?.actionLabel ?? ''}: ${skill.name}`}
          disabled={send.isPending}
          aria-busy={send.isPending}
          onClick={() => send.mutate(action)}
        >
          {send.isPending ? 'Sending…' : view?.actionLabel}
        </Button>
      ) : null}
      <div role="status">{view?.line ? <p className="max-w-[calc(70ch+2rem)] px-5 pb-3 text-[0.8125rem] text-pretty break-words">{view.line}</p> : null}</div>
      {send.isError ? (
        <p role="alert" className="max-w-[calc(70ch+2rem)] px-5 pb-3 text-[0.8125rem] text-pretty text-red">
          {send.error instanceof Error ? send.error.message : 'That did not work. Try again.'}
        </p>
      ) : null}
    </li>
  );
}
