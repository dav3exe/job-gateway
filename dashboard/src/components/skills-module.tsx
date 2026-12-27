'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { Module } from '@/components/module';
import { RetryButton } from '@/components/retry-button';
import { SkillArt } from '@/components/skill-art';
import { SkillSuggestions } from '@/components/skill-suggestions';
import { SkillGrid, type SkillEntry } from '@/components/skill-tile';
import { skillPages, useSkillPages } from '@/hooks/use-skill-pages';
import { GatewayError } from '@/lib/gateway-core';
import { browserGateway, type SkillState } from '@/lib/gateway-browser';
import { gatewayKeys } from '@/lib/query-keys';
import { categoryOf, SKILL_CATEGORIES } from '@/lib/skill-categories';
import { skillView } from '@/lib/skill-state';
import { publishedSkillsSchema, type PublishedSkill } from '@/schemas/skill.schema';

/** The catalogue changes a few times a month, and every read wakes the free database. */
const STALE_MS = 10 * 60_000;

async function fetchSkills(): Promise<PublishedSkill[]> {
  const response = await fetch('/api/skills');
  if (!response.ok) throw new Error(`Reading the skills failed (${String(response.status)}).`);
  return publishedSkillsSchema.parse(await response.json()).data;
}

/** Can this browser add skills: only with the paired gateway answering, and one new enough to know about them. */
type Adding = { can: true; states: Map<string, SkillState> } | { can: false; why: string | null; retry?: () => Promise<unknown> };

interface SkillsModuleProps {
  gateway: boolean;
  /** The category the address opens, if it names one. */
  category: string | undefined;
  /** The address opens the skills the agent already has. */
  mine: boolean;
}

/**
 * The published skills, from our own server (accounts only), with or without a paired gateway: categories first, each
 * opening its own page of skills (Tolu, 27 Dec 2026).
 * With it (S2), each skill can be added to the owner's agent: the browser hands the skill to the gateway, and the
 * agent explains it and asks the owner in its own chat. Where each skill stands comes from the gateway.
 */
export function SkillsModule({ gateway, category, mine }: SkillsModuleProps) {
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
      <SkillPages skills={skills.data} states={adding.can ? adding.states : null} category={category} mine={mine} />
      <SkillSuggestions />
    </>
  );
}

const countOf = (count: number): string => `${String(count)} ${count === 1 ? 'skill' : 'skills'}`;
const HEAD_LINK = 'inline-flex min-h-8 items-center gap-1.5 text-sm font-medium text-ink';

function SkillPages({ skills, states, category, mine }: { skills: PublishedSkill[]; states: Map<string, SkillState> | null; category: string | undefined; mine: boolean }) {
  const entries: SkillEntry[] = skills.map((skill) => ({ skill, view: states ? skillView(states.get(skill.slug), skill.version) : null }));
  const owned = entries.filter((entry) => entry.view?.added);
  const inCategory = (id: string) => entries.filter((entry) => entry.skill.categories.includes(id));
  const opened = categoryOf(category);
  const openPage = useSkillPages(mine ? 'mine' : (opened?.id ?? 'all'));
  const back = (
    <Link href={skillPages.all} scroll={false} prefetch={false} onClick={(event) => openPage(event, opened?.id)} className={`${HEAD_LINK} group self-start no-underline hover:underline`}>
      <ArrowLeft aria-hidden className="size-4 transition-transform duration-300 ease-land group-hover:-translate-x-1" strokeWidth={1.75} />
      All categories
    </Link>
  );

  if (mine) {
    return (
      <>
        {back}
        <h2 className="text-lg font-bold">Skills your agent has</h2>
        {owned.length > 0 ? <SkillGrid entries={owned} /> : <p className="text-[0.8125rem] text-muted">{states ? 'Your agent has no skills yet.' : null}</p>}
      </>
    );
  }

  if (opened) {
    const inside = inCategory(opened.id);
    const has = inside.filter((entry) => entry.view?.added).length;
    return (
      <>
        {back}
        <section aria-labelledby="skill-category" className="module grid sm:grid-cols-[18.75rem_minmax(0,1fr)]">
          <SkillArt category={opened.id} playing className="max-sm:h-26 sm:h-37" />
          <div className="self-center px-4 py-4 sm:px-7">
            <h2 id="skill-category" className="text-2xl font-bold">
              {opened.name}
            </h2>
            <p className="mt-0.5 text-[0.9375rem] text-pretty text-muted">{opened.line}</p>
            <p className="num mt-2 text-[0.8125rem]">
              {countOf(inside.length)}.{has > 0 ? ` Your agent has ${String(has)}.` : null}
            </p>
          </div>
        </section>
        <SkillGrid entries={inside} />
      </>
    );
  }

  return (
    <>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
        <h2 id="skills" className="scroll-mt-2 text-lg font-bold">
          Choose a category
        </h2>
        {owned.length > 0 ? (
          <Link href={skillPages.mine} scroll={false} prefetch={false} onClick={openPage} className={`${HEAD_LINK} group num underline`}>
            See the {owned.length === 1 ? 'skill' : countOf(owned.length)} your agent has
            <ArrowRight aria-hidden className="size-4 transition-transform duration-300 ease-land group-hover:translate-x-1" strokeWidth={1.75} />
          </Link>
        ) : null}
      </div>
      <ul className="skill-grid">
        {/* A category with nothing in it would only be a dead end. */}
        {SKILL_CATEGORIES.filter(({ id }) => inCategory(id).length > 0).map(({ id, name, line }, index) => {
          const has = inCategory(id).filter((entry) => entry.view?.added).length;
          return (
            <li key={id} className="skill-tile is-category" style={{ '--i': index } as CSSProperties}>
              <SkillArt category={id} className="border-line-soft max-sm:border-r sm:border-b" />
              <div className="flex-1 px-5 pt-4 max-sm:px-3.5">
                <h3 className="text-base leading-snug font-bold">
                  <Link
                    href={skillPages.category(id)}
                    scroll={false}
                    prefetch={false}
                    onClick={(event) => openPage(event, id)}
                    className="text-ink no-underline after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ink"
                  >
                    {name}
                  </Link>
                </h3>
                <p className="mt-1 text-[0.8125rem] text-pretty text-muted">{line}</p>
              </div>
              <div className="num flex items-center justify-between gap-3 px-5 pt-4 pb-5 text-[0.8125rem] text-muted max-sm:px-3.5 max-sm:pt-2 max-sm:pb-3.5">
                <span>
                  {countOf(inCategory(id).length)}
                  {has > 0 ? `, your agent has ${String(has)}` : null}
                </span>
                <ArrowRight aria-hidden className="lean size-4.5 text-ink" strokeWidth={1.5} />
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
