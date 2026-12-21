import type { SkillStatus } from '@/services/skill.service';

/** The job badges' looks, by how much each asks for attention: ink is live, an outline waits, paper is over. */
const LOOK: Record<SkillStatus, { label: string; badge: string }> = {
  published: { label: 'Published', badge: 'badge-shortlisted' },
  draft: { label: 'Draft', badge: 'badge-applied' },
  retired: { label: 'Retired', badge: 'badge-skipped' },
};

export function SkillStatusBadge({ status }: { status: SkillStatus }) {
  return <span className={`badge ${LOOK[status].badge}`}>{LOOK[status].label}</span>;
}
