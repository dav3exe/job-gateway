'use client';

import { useQuery } from '@tanstack/react-query';
import { useDataSource, useJobsApi } from '@/components/data-source';
import { MoreWithApp } from '@/components/more-with-app';
import { NoticesModule } from '@/components/notices-module';
import { NotificationsModule } from '@/components/notifications-module';
import { PageHeader } from '@/components/page-header';
import { RouteSkeleton } from '@/components/page-skeletons';
import { ScrollToHash } from '@/components/scroll-to-hash';
import { SkillsModule } from '@/components/skills-module';
import { TabRow } from '@/components/tab-row';
import { agentPageHref, type AgentView as View } from '@/lib/agent-pages';
import type { Done } from '@/lib/done-notice';
import type { Paging } from '@/lib/paging';
import { DoneLine } from './done-line';
import { InstructionsPage } from './instructions-page';
import { ViewFromHash } from './view-from-hash';
import { waitingDrafts, WorkPage, type Filter } from './work-page';

const PAGES: Record<View, { label: string; intro: string }> = {
  work: { label: 'Its work', intro: 'Approve what your agent wrote, and check what it decided.' },
  instructions: { label: 'Instructions', intro: 'Tell your agent which jobs you want and how you like things done.' },
  skills: { label: 'Skills', intro: 'A skill teaches your agent to do one task well. We check each one before you can add it.' },
  notifications: { label: 'Notifications', intro: 'Choose how we tell you that something needs you.' },
};

interface AgentViewProps {
  view: View;
  status: Filter;
  done: Done | undefined;
  asked: string | undefined;
  /** Which page inside Skills is open. */
  skills: { category: string | undefined; mine: boolean };
  paging: Paging;
  accounts: boolean;
}

/**
 * The Agent page: four pages behind one switcher (Tolu, 23 Dec 2026), so each thing has its own room. Skills and
 * notifications come from our own server, so they are there only with accounts.
 */
export function AgentView({ view, status, done, asked, skills, paging, accounts }: AgentViewProps) {
  const api = useJobsApi();
  const source = useDataSource();
  const drafts = useQuery(waitingDrafts(api));
  const views: View[] = accounts ? ['work', 'instructions', 'skills', 'notifications'] : ['work', 'instructions'];
  const current = views.includes(view) ? view : 'work';

  return (
    <div className="page-shell flex flex-col">
      <PageHeader title="Your agent" wide>
        <p>{PAGES[current].intro}</p>
      </PageHeader>
      <TabRow
        label="Agent pages"
        size="page"
        tabs={views.map((key) => ({ key, href: agentPageHref(key), current: key === current, label: PAGES[key].label, alert: key === 'work' ? drafts.data?.items.length : undefined }))}
      />
      <DoneLine done={done} />
      <ViewFromHash view={current} views={views} />

      {current === 'work' ? <WorkPage status={status} paging={paging} /> : null}
      {current === 'instructions' ? <InstructionsPage asked={asked} /> : null}
      {current === 'skills' ? (
        <>
          <SkillsModule gateway={source === 'gateway'} {...skills} />
          <ScrollToHash />
        </>
      ) : null}
      {current === 'notifications' ? (
        <>
          <NotificationsModule />
          {source === 'gateway' ? <NoticesModule /> : null}
          <ScrollToHash />
        </>
      ) : null}

      {/* With one password there is no Notifications page, so the team's news waits here. */}
      {current === 'work' && !accounts && source === 'gateway' ? <NoticesModule /> : null}
      {current === 'work' && source === 'hosted' ? <MoreWithApp /> : null}
    </div>
  );
}

/** The Agent page's loading shape, for the gateway and for website-only accounts (RouteSkeleton picks it). */
export function AgentLoading() {
  return <RouteSkeleton />;
}
