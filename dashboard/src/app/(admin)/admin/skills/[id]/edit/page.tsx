import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { toDraftInput } from '@/services/skill.service';
import { BackToSkills } from '../../back-to-skills';
import { loadVersion } from '../../load-version';
import { SkillForm } from '../../skill-form';

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const version = await loadVersion((await params).id);
  return { title: `Edit ${version.name} · Job gateway` };
}

export default async function EditSkillPage({ params }: Props) {
  const version = await loadVersion((await params).id);
  // Only drafts change; a published version is replaced by a new one.
  if (version.status !== 'draft') redirect(`/admin/skills/${version.id}`);
  return (
    <div className="page-shell is-narrow flex flex-col">
      <div>
        <BackToSkills />
        <PageHeader title={`Edit ${version.name}`}>
          Version {version.version}, a draft. Keep the name <span className="font-mono">{version.slug}</span> in SKILL.md: agents know the skill by it.
        </PageHeader>
      </div>
      <SkillForm draft={{ id: version.id, revision: version.revision, values: toDraftInput(version), live: version.versions.some((item) => item.status === 'published') }} />
    </div>
  );
}
