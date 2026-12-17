import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { db } from '@/lib/db';
import { databaseUrl } from '@/lib/env';
import { requireAdmin } from '@/lib/session';
import { listSkills } from '@/services/skill.service';
import { SkillsAdminModule } from './skills/skills-admin-module';

/** Made only for admins, so the title does not give the page away on the 404 everyone else gets. */
export async function generateMetadata(): Promise<Metadata> {
  await requireAdmin();
  return { title: 'Admin · Job gateway' };
}

/** The admin tools. Only what works is here: suggestions (S3) and notices (A2) each bring their own module. */
export default async function AdminPage() {
  await requireAdmin();
  const skills = await listSkills(db(databaseUrl()));
  return (
    <div className="page-shell is-narrow flex flex-col">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <PageHeader title="Admin">The skills owners can give their agent. They see a skill only after you publish it.</PageHeader>
        <Button asChild variant="primary" className="mb-1">
          <Link href="/admin/skills/new">Add a skill</Link>
        </Button>
      </div>
      <SkillsAdminModule skills={skills} />
      <p className="text-xs text-muted">Coming next: suggestions from owners, and notices to every agent.</p>
    </div>
  );
}
