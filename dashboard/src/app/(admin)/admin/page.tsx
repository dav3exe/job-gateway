import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { PageHeader } from '@/components/page-header';
import { TabRow } from '@/components/tab-row';
import { Button } from '@/components/ui/button';
import { db } from '@/lib/db';
import { databaseUrl } from '@/lib/env';
import { maintenanceOn } from '@/lib/maintenance';
import { storedMaintenance } from '@/lib/maintenance-state';
import { requireAdmin } from '@/lib/session';
import { latestAnnouncement } from '@/services/announcements.service';
import { listNotices } from '@/services/notice.service';
import { listSkills } from '@/services/skill.service';
import { countSuggestions, listSuggestions } from '@/services/skill-suggestion.service';
import { MaintenanceModule } from './maintenance/maintenance-module';
import { NewsModule } from './news/news-module';
import { NoticesModule } from './notices/notices-module';
import { SkillsAdminModule } from './skills/skills-admin-module';
import { SuggestionsModule } from './suggestions/suggestions-module';

/** Made only for admins, so the title does not give the page away on the 404 everyone else gets. */
export async function generateMetadata(): Promise<Metadata> {
  await requireAdmin();
  return { title: 'Admin · Job gateway' };
}

/** How many waiting suggestions the tab shows; the rest are on their page. */
const NEWEST = 10;

const TABS = ['skills', 'suggestions', 'notices', 'news', 'maintenance'] as const;

const paramsSchema = z.object({ tab: z.enum(TABS).catch('skills') });

/**
 * The admin tools, one tab each, so only one is on screen (Chloe, 19 Dec 2026). The hidden ones stay in the page:
 * what an admin has typed in a form is still there when they come back to its tab.
 */
export default async function AdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const { tab } = paramsSchema.parse(await searchParams);
  const accounts = db(databaseUrl());
  const [skills, latest, suggestions, counts, notices, maintenance] = await Promise.all([
    listSkills(accounts),
    latestAnnouncement(accounts),
    listSuggestions(accounts, 'new', undefined, NEWEST),
    countSuggestions(accounts),
    listNotices(accounts),
    storedMaintenance(),
  ]);
  const forced = maintenanceOn();
  const underMaintenance = forced || maintenance.on;
  const tabs = [
    { key: 'skills', label: 'Skills', count: skills.length },
    { key: 'suggestions', label: 'Suggestions', count: counts.new },
    { key: 'notices', label: 'Notices', count: notices.live.length },
    { key: 'news', label: 'News email' },
    { key: 'maintenance', label: underMaintenance ? 'Maintenance: on' : 'Maintenance' },
  ] as const;
  return (
    <div className="page-shell is-narrow flex flex-col">
      <div>
        <div className="flex min-h-10 flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <PageHeader title="Admin" />
          {tab === 'skills' ? (
            <Button asChild variant="primary" className="mb-1">
              <Link href="/admin/skills/new">Add a skill</Link>
            </Button>
          ) : null}
        </div>
        {underMaintenance ? (
          <p role="status" className="mt-2 text-[0.8125rem] font-bold text-red">
            The site is under maintenance: only admins can use it.{' '}
            {tab === 'maintenance' ? null : (
              <Link href="/admin?tab=maintenance" className="underline underline-offset-4">
                Turn it off
              </Link>
            )}
          </p>
        ) : null}
        <TabRow
          fromServer
          label="Admin tools"
          className="mt-4"
          tabs={tabs.map((item) => ({ ...item, href: item.key === 'skills' ? '/admin' : `/admin?tab=${item.key}`, current: item.key === tab }))}
        />
      </div>
      <div hidden={tab !== 'skills'}>
        <SkillsAdminModule skills={skills} />
      </div>
      <div hidden={tab !== 'suggestions'}>
        <SuggestionsModule waiting={suggestions.items} />
      </div>
      <div hidden={tab !== 'notices'}>
        <NoticesModule live={notices.live} ended={notices.ended} />
      </div>
      <div hidden={tab !== 'news'}>
        <NewsModule latest={latest ? { ...latest, createdAt: latest.createdAt.toISOString() } : null} />
      </div>
      <div hidden={tab !== 'maintenance'}>
        <MaintenanceModule key={String(maintenance.on)} on={maintenance.on} forced={forced} changedAt={maintenance.changedAt} />
      </div>
    </div>
  );
}
