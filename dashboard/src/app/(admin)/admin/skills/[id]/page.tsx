import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Module } from '@/components/module';
import { PageHeader } from '@/components/page-header';
import { SkillCredit } from '@/components/skill-credit';
import { TabRow } from '@/components/tab-row';
import { TimeAgo } from '@/components/time-ago';
import { publishBlockers } from '@/lib/skill-rules';
import type { SkillVersionView } from '@/services/skill.service';
import { BackToSkills } from '../back-to-skills';
import { loadVersion } from '../load-version';
import { MoveSkill } from '../move-skill';
import { PublishPanel, VersionActions } from '../publish-panel';

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const version = await loadVersion((await params).id);
  return { title: `${version.name} · Job gateway` };
}

/** Where this version stands and what owners see instead, as one or two plain sentences. */
function standing({ version, status, versions }: SkillVersionView): string {
  const live = versions.find((item) => item.status === 'published');
  if (status === 'published') return `Published. Owners see this on their Agent page (version ${String(version)}).`;
  if (status === 'draft') return live ? 'These changes are not published yet. Owners still see the published version.' : 'This is a draft. Owners see it only after you publish it.';
  return `Version ${String(version)}, no longer used. ${live ? `Owners see version ${String(live.version)}.` : 'Owners do not see this skill.'}`;
}

/**
 * One version for vetting, in the order an admin works: what owners are told, then every file in full, with the
 * checks (or who vetted it) beside them and the source below.
 */
export default async function SkillPage({ params }: Props) {
  const version = await loadVersion((await params).id);
  const live = version.versions.find((item) => item.status === 'published');
  const draft = version.versions.find((item) => item.status === 'draft');
  const earlier = version.versions.filter((item) => item.status === 'retired' && item.id !== version.id);
  return (
    <div className="page-shell grid grid-cols-1 items-start lg:grid-cols-12">
      <div className="min-w-0 lg:col-span-12">
        <BackToSkills />
        <PageHeader title={version.name}>
          {standing(version)}
        </PageHeader>
        {live && draft ? (
          <TabRow
            fromServer
            label="Versions of this skill"
            className="mt-4"
            tabs={[
              { key: 'published', href: `/admin/skills/${live.id}`, label: 'Published', current: live.id === version.id },
              { key: 'draft', href: `/admin/skills/${draft.id}`, label: 'Changes not published yet', current: draft.id === version.id },
            ]}
          />
        ) : null}
      </div>

      <div className="grid min-w-0 items-start gap-4 sm:gap-6 lg:col-span-7">
        <Module title={version.status === 'draft' ? 'What owners will see' : version.status === 'retired' ? 'What owners saw' : 'What owners see'}>
          <div className="flex flex-col gap-3 p-4 text-[0.8125rem] break-words">
            <p className="font-bold text-pretty">{version.summary}</p>
            <p className="max-w-[70ch] whitespace-pre-line">{version.whatItDoes}</p>
            {version.sourceUrl && version.author ? <SkillCredit author={version.author} licence={version.licence} sourceUrl={version.sourceUrl} /> : null}
          </div>
        </Module>
        <Module title="What their agent gets" aside={`${String(version.files.length)} ${version.files.length === 1 ? 'file' : 'files'}`}>
          {version.files.map((file) => (
            <section key={file.path} aria-label={file.path} className="border-b border-line-soft last:border-b-0">
              <h3 className="border-b border-line-soft bg-paper px-4 py-2 font-mono text-xs font-bold break-all">{file.path}</h3>
              {/* Third-party text, so shown exactly as stored and never turned into HTML. */}
              <pre className="p-4 font-mono text-[0.8125rem] leading-relaxed break-words whitespace-pre-wrap">{file.text}</pre>
            </section>
          ))}
        </Module>
      </div>

      <div className="grid min-w-0 items-start gap-4 sm:gap-6 lg:col-span-5">
        {version.status === 'draft' ? (
          <PublishPanel
            key={version.revision}
            id={version.id}
            revision={version.revision}
            blockers={publishBlockers(version, version.files)}
            replaces={live?.version ?? null}
          />
        ) : (
          <Module title="Vetted">
            <Rows>
              <Row term="By">{version.vettedByEmail ?? 'An account that no longer exists'}</Row>
              <Row term="When">
                <TimeAgo iso={version.vettedAt?.toISOString() ?? null} />
              </Row>
              <Row term="Fingerprint">
                <span className="font-mono text-xs break-all">{version.contentHash}</span>
              </Row>
            </Rows>
            <VersionActions id={version.id} published={version.status === 'published'} draftId={draft?.id ?? null} />
          </Module>
        )}
        {version.status === 'published' ? <MoveSkill id={version.id} name={version.name} categories={version.categories} /> : null}
        <Source version={version} />
        {earlier.length > 0 ? (
          <Module title="Earlier versions">
            <ul className="text-[0.8125rem]">
              {earlier.map((item) => (
                <li key={item.id} className="border-b border-line-soft px-4 py-3 last:border-b-0">
                  <Link href={`/admin/skills/${item.id}`} prefetch={false} className="num text-ink underline underline-offset-2">
                    Version {item.version}
                  </Link>
                </li>
              ))}
            </ul>
          </Module>
        ) : null}
      </div>
    </div>
  );
}

/** Everything recorded about the original. Only admins see this much. */
function Source({ version }: { version: SkillVersionView }) {
  if (!version.sourceUrl) {
    return (
      <Module title="Where it came from">
        <p className="p-4 text-[0.8125rem]">Written by our team.</p>
      </Module>
    );
  }
  const missing = <span className="text-muted">Not recorded</span>;
  return (
    <Module title="Where it came from">
      <Rows>
        <Row term="Original">
          <a href={version.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-ink underline underline-offset-2">
            {version.sourceUrl}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </Row>
        <Row term="Version copied">{version.sourceRef ? <span className="font-mono break-all">{version.sourceRef}</span> : missing}</Row>
        <Row term="Author">{version.author ?? missing}</Row>
        <Row term="Licence">{version.licence ?? 'None found'}</Row>
        {version.permissionNote ? <Row term="Permission">{version.permissionNote}</Row> : null}
        <Row term="What we changed">{version.changes ?? missing}</Row>
      </Rows>
    </Module>
  );
}

const Rows = ({ children }: { children: ReactNode }) => <dl className="text-[0.8125rem]">{children}</dl>;

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="border-b border-line-soft px-4 py-3 last:border-b-0 sm:grid sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-x-4">
      <dt className="text-muted">{term}</dt>
      <dd className="break-words whitespace-pre-line">{children}</dd>
    </div>
  );
}
