import Link from 'next/link';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import { Button } from '@/components/ui/button';
import type { SkillListItem } from '@/services/skill.service';
import { SkillStatusBadge } from './skill-status';

/** The admin page's Skills tool: every skill with how it stands, newest version first. */
export function SkillsAdminModule({ skills, className }: { skills: SkillListItem[]; className?: string }) {
  const live = skills.filter((skill) => skill.versions.some((version) => version.status === 'published')).length;
  return (
    <Module id="skills" title="Skills" aside={skills.length > 0 ? `${String(live)} of ${String(skills.length)} published` : undefined} className={className}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4">
        <p className="max-w-[58ch] min-w-0 flex-1 basis-64 text-[0.8125rem] text-pretty">
          {skills.length === 0
            ? 'No skills yet. Add the first one, read it through, then publish it to the Agent page.'
            : 'Owners see the published version of each skill on their Agent page. Drafts and retired skills are only here.'}
        </p>
        <Button asChild variant="primary">
          <Link href="/admin/skills/new">Add a skill</Link>
        </Button>
      </div>
      {skills.length > 0 ? (
        <ul>
          {skills.map((skill) => (
            <SkillRow key={skill.slug} skill={skill} />
          ))}
        </ul>
      ) : null}
    </Module>
  );
}

function SkillRow({ skill }: { skill: SkillListItem }) {
  const newest = skill.versions[0];
  if (!newest) return null;
  // A draft on top of a published version: both matter. Otherwise the newest version says it all.
  const live = skill.versions.find((version) => version.status === 'published' && version.id !== newest.id);
  const shown = live ? [newest, live] : [newest];
  return (
    <li className="border-t border-line-soft">
      <Link
        href={`/admin/skills/${newest.id}`}
        prefetch={false}
        className="grid gap-x-4 gap-y-1.5 px-4 py-3 text-[0.8125rem] text-ink transition-colors duration-200 ease-out hover:bg-paper focus-visible:-outline-offset-2 sm:grid-cols-[minmax(0,1fr)_auto]"
      >
        <span className="min-w-0">
          <span className="block font-bold break-words">{newest.name}</span>
          <span className="block text-pretty break-words text-muted">{newest.summary}</span>
        </span>
        <span className="flex flex-col gap-1 max-sm:flex-row max-sm:flex-wrap max-sm:gap-x-4 sm:items-end">
          {shown.map((version) => (
            <span key={version.id} className="flex items-center gap-2">
              <span className="num text-xs text-muted">Version {version.version}</span>
              <SkillStatusBadge status={version.status} />
            </span>
          ))}
          <span className="num text-xs text-muted">
            <TimeAgo iso={newest.updatedAt} />
          </span>
        </span>
      </Link>
    </li>
  );
}
