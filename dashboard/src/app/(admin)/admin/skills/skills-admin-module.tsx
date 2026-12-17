import Link from 'next/link';
import { Module } from '@/components/module';
import { TimeAgo } from '@/components/time-ago';
import type { SkillListItem } from '@/services/skill.service';
import { SkillStatusBadge } from './skill-status';

const CELL = 'px-4 py-4 align-top @max-2xl:block @max-2xl:p-0';
const HEAD = 'px-4 py-2.5 font-medium';

/**
 * The admin page's Skills tool: one row and one status each. Version numbers stay inside the skill; a published skill
 * with a newer draft says so in words under its status. In a narrow box each row stacks.
 */
export function SkillsAdminModule({ skills }: { skills: SkillListItem[] }) {
  if (skills.length === 0) {
    return (
      <Module id="skills" title="Skills">
        <p className="max-w-[65ch] p-4 text-[0.8125rem] text-pretty">No skills yet. Add the first one, read it through, then publish it to the Agent page.</p>
      </Module>
    );
  }
  return (
    <Module id="skills" title="Skills" aside={`${String(skills.length)} ${skills.length === 1 ? 'skill' : 'skills'}`}>
      <div className="@container">
        <table className="w-full border-collapse text-[0.8125rem] @max-2xl:block">
          <thead className="@max-2xl:hidden">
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
          <tbody className="@max-2xl:block">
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
    <tr className="relative border-b border-line-soft transition-colors duration-200 ease-out last:border-b-0 hover:bg-paper @max-2xl:flex @max-2xl:flex-col @max-2xl:gap-3 @max-2xl:p-4">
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
        {live && newest.status === 'draft' ? <p className="mt-1 text-xs text-muted">New draft to check</p> : null}
      </td>
      <td className={`${CELL} num text-muted @max-2xl:text-xs`}>
        <span className="@2xl:hidden">Changed </span>
        <TimeAgo iso={newest.updatedAt} />
      </td>
    </tr>
  );
}
