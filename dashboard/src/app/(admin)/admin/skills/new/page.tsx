import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { requireAdmin } from '@/lib/session';
import { SkillForm } from '../skill-form';

export async function generateMetadata(): Promise<Metadata> {
  await requireAdmin();
  return { title: 'Add a skill · Job gateway' };
}

export default async function NewSkillPage() {
  await requireAdmin();
  return (
    <div className="page-shell grid grid-cols-1 items-start lg:grid-cols-12">
      <div className="lg:col-span-12">
        <PageHeader title="Add a skill" action={{ href: '/admin', label: 'All skills' }}>
          It is saved as a draft. You read it through and tick the checks before anyone else sees it.
        </PageHeader>
      </div>
      <SkillForm />
    </div>
  );
}
