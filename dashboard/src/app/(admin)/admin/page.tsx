import type { Metadata } from 'next';
import { Module } from '@/components/module';
import { PageHeader } from '@/components/page-header';
import { requireAdmin } from '@/lib/session';

/** Made only for admins, so the title does not give the page away on the 404 everyone else gets. */
export async function generateMetadata(): Promise<Metadata> {
  await requireAdmin();
  return { title: 'Admin · Job gateway' };
}

interface Fact {
  term: string;
  text: string;
}

/** The vetting checklist every skill passes before it is published (docs/plans/skills-and-admin.md, S1). */
const SKILL_CHECKS: readonly Fact[] = [
  { term: 'Read in full', text: 'Every file was read, not only SKILL.md.' },
  { term: 'Does what it says', text: 'It does only what its description says.' },
  { term: 'Works for the owner', text: 'No hidden instructions to post, follow, promote or send data anywhere.' },
  { term: 'Keeps the rules', text: 'It never tells the agent to ignore its owner, raise permissions, turn off checks or hide what it does.' },
  { term: 'Stays in its job', text: 'No network calls. No reading secrets, .env files, cookies or files outside its job.' },
  { term: 'Nothing disguised', text: 'No encoded or obfuscated text.' },
  { term: 'Leaves the agent alone', text: 'No changes to its settings, memory or other skills.' },
  { term: 'Source recorded', text: 'Where it came from, the exact version copied, its author and its licence.' },
];

const SUGGESTION_ANSWERS: readonly Fact[] = [
  { term: 'Accept', text: 'It becomes a draft in Skills and goes through the same checks.' },
  { term: 'Decline', text: 'The person who suggested it sees your short reason.' },
];

const NOTICE_FACTS: readonly Fact[] = [
  { term: 'Who gets it', text: 'Every connected agent, at its next run. Owners see it on their Agent page.' },
  { term: 'What it is', text: 'Plain text. Agents read it as information, never as an order.' },
];

/** Ruled rows of a bold term and its text. wide: side by side from 640 px, for the full-width module. */
function Facts({ items, wide = false }: { items: readonly Fact[]; wide?: boolean }) {
  return (
    <dl className="text-[0.8125rem]">
      {items.map((item) => (
        <div
          key={item.term}
          className={`border-t border-line-soft px-4 py-3 ${wide ? 'sm:grid sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-x-4' : ''}`}
        >
          <dt className="font-bold">{item.term}</dt>
          <dd className="max-w-[65ch] text-pretty text-muted">{item.text}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The admin tools, one module each. Until its milestone lands a module says how the tool will work, so an
 * admin already knows the rules it will hold them to. Skills leads: it is where most of the work happens.
 */
export default async function AdminPage() {
  await requireAdmin();
  return (
    <div className="page-shell grid grid-cols-1 items-start lg:grid-cols-12">
      <div className="lg:col-span-12">
        <PageHeader title="Admin">
          Publish skills, answer suggestions and send notices to every agent. The tools are still being built; this is how each one will work.
        </PageHeader>
      </div>
      <Module id="skills" title="Skills" aside="Coming soon" className="lg:col-span-8">
        <p className="max-w-[65ch] p-4 text-[0.8125rem] text-pretty">
          A skill reaches the Agent page only when you have ticked every check below. Owners get our checked copy, never the original.
        </p>
        <Facts items={SKILL_CHECKS} wide />
      </Module>
      <div className="grid items-start gap-4 sm:gap-6 md:max-lg:grid-cols-2 lg:col-span-4">
        <Module id="suggestions" title="Suggestions" aside="Coming soon">
          <p className="p-4 text-[0.8125rem] text-pretty">Skills that people ask us to add, newest first.</p>
          <Facts items={SUGGESTION_ANSWERS} />
        </Module>
        <Module id="notices" title="Notices" aside="Coming soon">
          <p className="p-4 text-[0.8125rem] text-pretty">A short message from the team, such as a new tool or a security warning. You can withdraw it later.</p>
          <Facts items={NOTICE_FACTS} />
        </Module>
      </div>
    </div>
  );
}
