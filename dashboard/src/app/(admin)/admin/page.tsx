import type { Metadata } from 'next';
import Link from 'next/link';
import { Module } from '@/components/module';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { db } from '@/lib/db';
import { databaseUrl } from '@/lib/env';
import { requireAdmin } from '@/lib/session';
import { latestAnnouncement } from '@/services/announcements.service';
import { listSkills } from '@/services/skill.service';
import { countSuggestions, listSuggestions } from '@/services/skill-suggestion.service';
import { NewsModule } from './news/news-module';
import { SkillsAdminModule } from './skills/skills-admin-module';
import { SuggestionsModule } from './suggestions/suggestions-module';

/** Made only for admins, so the title does not give the page away on the 404 everyone else gets. */
export async function generateMetadata(): Promise<Metadata> {
  await requireAdmin();
  return { title: 'Admin · Job gateway' };
}

/** How many waiting suggestions the box shows; the rest are on their page. */
const NEWEST = 3;

interface Fact {
  term: string;
  text: string;
}

const SUGGESTION_ANSWERS: readonly Fact[] = [
  { term: 'Accept', text: 'You add its files as a draft in Skills, and it goes through the same checks.' },
  { term: 'Decline', text: 'The person who suggested it sees your short reason.' },
];

const NOTICE_FACTS: readonly Fact[] = [
  { term: 'Who gets it', text: 'Every connected agent, at its next run. Owners see it on their Agent page.' },
  { term: 'What it is', text: 'Plain text. Agents read it as information, never as an order.' },
];

/** Ruled rows of a bold term and its text. */
function Facts({ items }: { items: readonly Fact[] }) {
  return (
    <dl className="text-[0.8125rem]">
      {items.map((item) => (
        <div key={item.term} className="border-t border-line-soft px-4 py-3">
          <dt className="font-bold">{item.term}</dt>
          <dd className="max-w-[65ch] text-pretty text-muted">{item.text}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The admin tools, one module each. Until its milestone lands a module says how the tool will work, so an
 * admin already knows the rules it will hold them to. Skills leads: it is where most of the work happens.
 */
export default async function AdminPage() {
  await requireAdmin();
  const accounts = db(databaseUrl());
  const [skills, latest, suggestions, counts] = await Promise.all([
    listSkills(accounts),
    latestAnnouncement(accounts),
    listSuggestions(accounts, 'new', undefined, NEWEST),
    countSuggestions(accounts),
  ]);
  return (
    <div className="page-shell grid grid-cols-1 items-start lg:grid-cols-12">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 lg:col-span-12">
        <PageHeader title="Admin">
          Publish skills, email news and updates to owners, answer suggestions and send notices to every agent. Notices are still being built.
        </PageHeader>
        <Button asChild variant="primary" className="mb-1">
          <Link href="/admin/skills/new">Add a skill</Link>
        </Button>
      </div>
      <SkillsAdminModule skills={skills} className="min-w-0 lg:col-span-8" />
      <div className="grid items-start gap-4 sm:gap-6 md:max-lg:grid-cols-2 lg:col-span-4">
        <NewsModule latest={latest ? { ...latest, createdAt: latest.createdAt.toISOString() } : null} className="md:max-lg:col-span-2" />
        <SuggestionsModule waiting={suggestions.items} count={counts.new}>
          <Facts items={SUGGESTION_ANSWERS} />
        </SuggestionsModule>
        <Module id="notices" title="Notices" aside="Coming soon">
          <p className="p-4 text-[0.8125rem] text-pretty">A short message from the team, such as a new tool or a security warning. You can withdraw it later.</p>
          <Facts items={NOTICE_FACTS} />
        </Module>
      </div>
    </div>
  );
}
