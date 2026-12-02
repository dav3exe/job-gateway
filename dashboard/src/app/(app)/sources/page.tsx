import type { Metadata } from 'next';
import { Module } from '@/components/module';
import { formatAgo, formatFull } from '@/lib/format';
import { gateway } from '@/lib/gateway';
import { safeHref } from '@/lib/job-view';
import { JobSiteControls } from './job-site-controls';
import { JobSiteForm } from './job-site-form';

export const metadata: Metadata = { title: 'Sources · Job gateway' };

const ROLE_LABELS: Record<string, string> = { job_source: 'Job posts', self: 'Forwards and notes' };

export default async function SourcesPage() {
  const [sites, chats] = await Promise.all([gateway.jobSites(), gateway.watchedChats()]);

  return (
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
      <h1 className="sr-only">Sources</h1>

      <Module title="Add a job site" className="lg:col-span-4 lg:self-start">
        <JobSiteForm />
        <p className="border-t border-line-soft p-3 text-xs text-muted">
          Your agent searches each site that is on and reports the jobs it finds here. It does not create accounts or get past
          CAPTCHAs: if a site needs you to sign in, it says so under Last searched.
        </p>
      </Module>

      <Module title="Job sites" className="lg:col-span-8">
        {sites.items.length === 0 ? (
          <p className="p-3 text-[0.8125rem] text-muted">No job sites yet. Paste one and your agent searches it the next time it looks for jobs.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse text-[0.8125rem]">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th scope="col" className="px-3 py-1.5 font-bold">Site</th>
                  <th scope="col" className="px-3 py-1.5 font-bold">Looking for</th>
                  <th scope="col" className="px-3 py-1.5 font-bold">Last searched</th>
                  <th scope="col" className="px-3 py-1.5 text-right font-bold">Jobs</th>
                  <th scope="col" className="px-3 py-1.5 font-bold">Agent</th>
                </tr>
              </thead>
              <tbody>
                {sites.items.map((site) => {
                  const href = safeHref(site.url);
                  return (
                    <tr key={site.id} className={`border-b border-line-soft align-top last:border-b-0 ${site.enabled ? '' : 'text-muted'}`}>
                      <th scope="row" className="px-3 py-2 text-left font-normal">
                        <span className="block font-bold">{site.name}</span>
                        {href ? (
                          <a href={href} target="_blank" rel="noreferrer noopener" className="block max-w-[16rem] truncate text-xs text-muted underline" title={site.url}>
                            {site.url}
                          </a>
                        ) : null}
                        {site.createdBy === 'agent' ? <span className="block text-xs text-muted">Added by agent</span> : null}
                      </th>
                      <td className="px-3 py-2">{site.searchFor ?? <span className="text-muted">Anything that fits you</span>}</td>
                      <td className="px-3 py-2">
                        {site.lastCheckedAt ? (
                          <>
                            <span className="num block" title={formatFull(site.lastCheckedAt)}>
                              {formatAgo(site.lastCheckedAt)}
                            </span>
                            {site.lastCheckNote ? <span className="block text-xs text-muted">{site.lastCheckNote}</span> : null}
                          </>
                        ) : (
                          <span className="text-muted">Not yet</span>
                        )}
                      </td>
                      <td className="num px-3 py-2 text-right">{site.jobCount}</td>
                      <td className="px-3 py-2">
                        <JobSiteControls id={site.id} name={site.name} enabled={site.enabled} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Module>

      <Module title="Chats being watched" className="lg:col-span-12">
        {chats.items.length === 0 ? (
          <p className="p-3 text-[0.8125rem] text-muted">No chats are being watched.</p>
        ) : (
          <ul>
            {chats.items.map((chat) => (
              <li key={chat.id} className="flex flex-wrap items-baseline gap-x-2 border-b border-line-soft px-3 py-2 text-[0.8125rem] last:border-b-0">
                <span className="font-bold">{chat.role === 'self' ? 'Your second number' : (chat.name ?? 'Unnamed group')}</span>
                <span className="text-xs text-muted">WhatsApp · {chat.role ? (ROLE_LABELS[chat.role] ?? chat.role) : 'Watched'}</span>
                <span className="num ml-auto text-xs text-muted">{chat.messageCount} messages</span>
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-line-soft p-3 text-xs text-muted">Which WhatsApp chats are watched is set in the gateway for now.</p>
      </Module>
    </div>
  );
}
