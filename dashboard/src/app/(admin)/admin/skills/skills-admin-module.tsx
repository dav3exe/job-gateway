import Link from 'next/link';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import type { SkillListItem } from '@/services/skill.service';
import { SkillStatusBadge } from './skill-status';

const CELL = 'px-4 py-4 align-top @max-xl:block @max-xl:p-0';
const HEAD = 'px-4 py-2.5 font-medium';

/**
 * The admin page's Skills tool: one row and one status each. Version numbers stay inside the skill; a published skill
 * with unpublished changes says so under its status. In a narrow box each row stacks.
 */
export function SkillsAdminModule({ skills, className }: { skills: SkillListItem[]; className?: string }) {
  if (skills.length === 0) {
    return (
      <Module id="skills" title="Skills" className={className}>
        <p className="max-w-[65ch] p-4 text-[0.8125rem] text-pretty">No skills yet. Add the first one, read it through, then publish it to the Agent page.</p>
      </Module>
    );
  }
  return (
    <Module id="skills" title="Skills" className={className} aside={`${String(skills.length)} ${skills.length === 1 ? 'skill' : 'skills'}`}>
      <div className="@container">
        <table className="w-full border-collapse text-[0.8125rem] @max-xl:block">
          <thead className="@max-xl:hidden">
            <tr className="border-b border-line-soft text-left text-xs text-muted">
              <th scope="col" className={HEAD}>
                Name
              </th>
              <th scope="col" className={`${HEAD} w-52`}>
                Status
              </th>
              <th scope="col" className={`${HEAD} w-36`}>
                Last changed
              </th>
            </tr>
          </thead>
          <tbody className="@max-xl:block">
            {skills.map((skill) => (
              <SkillRow key={skill.slug} skill={skill} />
            ))}
          </tbody>
        </table>
      </div>
    </Module>
  );
}

function SkillRow({ skill }: { skill: SkillListItem }) {
  const newest = skill.versions[0];
  if (!newest) return null;
  // What owners see decides the status; a draft on top of it is the next thing to do, so the name opens that.
  const live = skill.versions.some((version) => version.status === 'published');
  return (
    <tr className="relative border-b border-line-soft transition-colors duration-200 ease-out last:border-b-0 hover:bg-paper @max-xl:flex @max-xl:flex-col @max-xl:gap-3 @max-xl:p-4">
      <td className={CELL}>
        {/* The link covers its whole row. */}
        <Link
          href={`/admin/skills/${newest.id}`}
          prefetch={false}
          className="font-bold break-words text-ink after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ink"
        >
          {newest.name}
        </Link>
        <p className="mt-0.5 max-w-[60ch] text-pretty break-words text-muted">{newest.summary}</p>
      </td>
      <td className={CELL}>
        <SkillStatusBadge status={live ? 'published' : newest.status} />
        {live && newest.status === 'draft' ? <p className="mt-1 text-xs text-muted">Changes not published yet</p> : null}
      </td>
      <td className={`${CELL} num text-muted @max-xl:text-xs`}>
        <span className="@xl:hidden">Changed </span>
        <TimeAgo iso={newest.updatedAt} />
      </td>
    </tr>
  );
}
