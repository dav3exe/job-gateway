import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { requireAdmin } from '@/lib/session';
import { BackToSkills } from '../back-to-skills';
import { SkillForm } from '../skill-form';

export async function generateMetadata(): Promise<Metadata> {
  await requireAdmin();
  return { title: 'Add a skill · Job gateway' };
}

export default async function NewSkillPage() {
  await requireAdmin();
  return (
    <div className="page-shell is-narrow flex flex-col">
      <div>
        <BackToSkills />
        <PageHeader title="Add a skill">
          Three short steps. It is saved as a draft, and no one else sees it until you publish it.
        </PageHeader>
      </div>
      <SkillForm />
    </div>
  );
}
