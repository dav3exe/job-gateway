import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { toDraftInput } from '@/services/skill.service';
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
    <div className="page-shell grid grid-cols-1 items-start lg:grid-cols-12">
      <div className="lg:col-span-12">
        <PageHeader title={`Edit ${version.name}`} action={{ href: '/admin', label: 'All skills' }}>
          Version {version.version}, a draft. Agents know this skill as <span className="font-mono">{version.slug}</span>, so that name stays.
        </PageHeader>
      </div>
      <SkillForm draft={{ id: version.id, revision: version.revision, slug: version.slug, values: toDraftInput(version) }} />
    </div>
  );
}
