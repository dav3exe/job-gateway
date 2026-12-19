import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { db } from '@/lib/db';
import { databaseUrl } from '@/lib/env';
import { requireAdmin } from '@/lib/session';
import { latestAnnouncement } from '@/services/announcements.service';
import { listNotices } from '@/services/notice.service';
import { listSkills } from '@/services/skill.service';
import { countSuggestions, listSuggestions } from '@/services/skill-suggestion.service';
import { NewsModule } from './news/news-module';
import { NoticesModule } from './notices/notices-module';
import { SkillsAdminModule } from './skills/skills-admin-module';
import { SuggestionsModule } from './suggestions/suggestions-module';

/** Made only for admins, so the title does not give the page away on the 404 everyone else gets. */
export async function generateMetadata(): Promise<Metadata> {
  await requireAdmin();
  return { title: 'Admin · Job gateway' };
}

/** How many waiting suggestions the box shows; the rest are on their page. */
const NEWEST = 3;

/**
 * The admin tools, one module each. Skills leads, with what waits for an answer and what is out right under it.
 */
export default async function AdminPage() {
  await requireAdmin();
  const accounts = db(databaseUrl());
  const [skills, latest, suggestions, counts, notices] = await Promise.all([
    listSkills(accounts),
    latestAnnouncement(accounts),
    listSuggestions(accounts, 'new', undefined, NEWEST),
    countSuggestions(accounts),
    listNotices(accounts),
  ]);
  return (
    <div className="page-shell grid grid-cols-1 items-start lg:grid-cols-12">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 lg:col-span-12">
        <PageHeader title="Admin" />
        <Button asChild variant="primary" className="mb-1">
          <Link href="/admin/skills/new">Add a skill</Link>
        </Button>
      </div>
      <div className="grid min-w-0 items-start gap-4 sm:gap-6 md:grid-cols-2 lg:col-span-8">
        <SkillsAdminModule skills={skills} className="min-w-0 md:col-span-2" />
        <SuggestionsModule waiting={suggestions.items} count={counts.new} />
        <NoticesModule live={notices.live} ended={notices.ended} />
      </div>
      <NewsModule latest={latest ? { ...latest, createdAt: latest.createdAt.toISOString() } : null} className="min-w-0 lg:col-span-4" />
    </div>
  );
}
