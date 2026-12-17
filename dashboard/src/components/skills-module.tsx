'use client';

import { useQuery } from '@tanstack/react-query';
import { Minus, Plus } from 'lucide-react';
import { Module } from '@/components/module';
import { RetryButton } from '@/components/retry-button';
import { SkillCredit } from '@/components/skill-credit';
import { publishedSkillsSchema, type PublishedSkill } from '@/schemas/skill.schema';

/** The catalogue changes a few times a month, and every read wakes the free database. */
const STALE_MS = 10 * 60_000;

async function fetchSkills(): Promise<PublishedSkill[]> {
  const response = await fetch('/api/skills');
  if (!response.ok) throw new Error(`Reading the skills failed (${String(response.status)}).`);
  return publishedSkillsSchema.parse(await response.json()).data;
}

/** The Agent page's list of published skills, from our own server (accounts only), with or without a paired gateway. */
export function SkillsModule({ className }: { className?: string }) {
  const skills = useQuery({ queryKey: ['account', 'skills'], queryFn: fetchSkills, staleTime: STALE_MS });
  const count = skills.data?.length ?? 0;
  return (
    <Module id="skills" title="Skills for your agent" aside={count > 0 ? `${String(count)} ${count === 1 ? 'skill' : 'skills'}` : undefined} className={`scroll-mt-2 ${className ?? ''}`}>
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
          <p className="max-w-[70ch] px-4 py-3 text-[0.8125rem] text-pretty">
            A skill teaches your agent to do one task well. Our team reads every line of a skill before it shows here. You will be able to add them to your agent soon.
          </p>
          <ul>
            {skills.data.map((skill) => (
              <SkillRow key={skill.slug} skill={skill} />
            ))}
          </ul>
        </>
      )}
    </Module>
  );
}

/** One skill: its name and one line, opening on what it does and whose work it builds on. */
function SkillRow({ skill }: { skill: PublishedSkill }) {
  return (
    <li className="border-t border-line-soft">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 transition-colors duration-200 ease-out hover:bg-paper focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1 text-[0.8125rem]">
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-bold break-words">{skill.name}</span>
              <span className="num text-xs text-muted">Version {skill.version}</span>
            </span>
            <span className="block max-w-[70ch] text-pretty break-words text-muted">{skill.summary}</span>
          </span>
          <Plus aria-hidden size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 group-open:hidden" />
          <Minus aria-hidden size={16} strokeWidth={1.5} className="mt-0.5 hidden shrink-0 group-open:block" />
        </summary>
        <div className="flex flex-col gap-3 px-4 pt-1 pb-4">
          <p className="max-w-[70ch] text-[0.8125rem] break-words whitespace-pre-line">{skill.whatItDoes}</p>
          {skill.credit ? <SkillCredit {...skill.credit} /> : null}
        </div>
      </details>
    </li>
  );
}
