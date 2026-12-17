'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Module } from '@/components/module';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { SKILL_CHECKS } from '@/lib/skill-rules';
import { deleteDraftAction, newVersionAction, publishAction, retireAction, type SkillActionResult } from './actions';

/** Runs one action at a time and keeps what went wrong, in words. */
function useSkillAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const run = (action: () => Promise<SkillActionResult>, goTo?: (id: string | undefined) => string) => {
    setProblem(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) setProblem(result.message);
      else if (goTo) router.push(goTo(result.id));
    });
  };
  return { pending, problem, run };
}

/**
 * The vetting checklist of one draft. Give it a key that changes with the draft, so ticks made for an older text
 * never count for a newer one; the server refuses those too.
 */
export function PublishPanel({ id, revision, blockers, replaces }: { id: string; revision: string; blockers: string[]; replaces: number | null }) {
  const { pending, problem, run } = useSkillAction();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const left = SKILL_CHECKS.length - ticked.size;
  const ready = left === 0 && blockers.length === 0;

  return (
    <Module title="Checks before publishing" aside={`${String(ticked.size)} of ${String(SKILL_CHECKS.length)} ticked`}>
      {blockers.length > 0 ? (
        <div className="border-b border-line-soft p-4 text-[0.8125rem]">
          <p className="font-bold">This cannot be published yet</p>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
            {blockers.map((blocker) => (
              <li key={blocker} className="text-pretty">
                {blocker}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <ul>
        {SKILL_CHECKS.map((check) => (
          <li key={check.key} className="border-b border-line-soft">
            <label htmlFor={`check-${check.key}`} className="flex cursor-pointer gap-3 px-4 py-3 text-[0.8125rem] transition-colors duration-200 ease-out hover:bg-paper">
              <Checkbox
                id={`check-${check.key}`}
                checked={ticked.has(check.key)}
                disabled={pending}
                onCheckedChange={(on) => {
                  setTicked((current) => {
                    const next = new Set(current);
                    if (on === true) next.add(check.key);
                    else next.delete(check.key);
                    return next;
                  });
                }}
                className="mt-1"
              />
              <span className="min-w-0">
                <span className="block font-bold">{check.term}</span>
                <span className="block text-pretty text-muted">{check.text}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-3 p-4 text-[0.8125rem]">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="primary"
            disabled={!ready || pending}
            aria-busy={pending}
            aria-describedby="publish-note"
            className="disabled:cursor-not-allowed"
            onClick={() => run(() => publishAction(id, revision, Object.fromEntries(SKILL_CHECKS.map((check) => [check.key, ticked.has(check.key)]))))}
          >
            Publish
          </Button>
          <Button asChild>
            <Link href={`/admin/skills/${id}/edit`}>Edit</Link>
          </Button>
          <Button type="button" variant="ghost" disabled={pending} onClick={() => setDeleting(true)}>
            Delete draft…
          </Button>
        </div>
        <p id="publish-note" className="text-pretty text-muted">
          {left > 0
            ? `Tick ${left === SKILL_CHECKS.length ? 'every check' : left === 1 ? 'the last check' : `the other ${String(left)}`} to publish.`
            : blockers.length > 0
              ? 'Fix what is listed above to publish.'
              : 'Every signed-in owner will see it on their Agent page.'}
          {ready && replaces !== null ? ` It replaces version ${String(replaces)}.` : null}
        </p>
        {deleting ? (
          <Confirm
            text="This draft is deleted for good. Published and retired versions stay."
            label="Delete the draft"
            pending={pending}
            onCancel={() => setDeleting(false)}
            onConfirm={() => run(() => deleteDraftAction(id, revision), () => '/admin')}
          />
        ) : null}
        <Problem text={problem} />
      </div>
    </Module>
  );
}

/** What an admin can do with a version that was vetted: start the next one, or take it off the Agent page. */
export function VersionActions({ id, published, draftId }: { id: string; published: boolean; draftId: string | null }) {
  const { pending, problem, run } = useSkillAction();
  const [retiring, setRetiring] = useState(false);
  return (
    <div className="flex flex-col gap-3 border-t border-line-soft p-4 text-[0.8125rem]">
      <div className="flex flex-wrap items-center gap-2">
        {draftId ? (
          <Button asChild>
            <Link href={`/admin/skills/${draftId}`}>Open the draft</Link>
          </Button>
        ) : (
          <Button type="button" disabled={pending} aria-busy={pending} onClick={() => run(() => newVersionAction(id), (next) => `/admin/skills/${next ?? id}/edit`)}>
            Make a new version
          </Button>
        )}
        {published ? (
          <Button type="button" variant="ghost" disabled={pending} onClick={() => setRetiring(true)}>
            Retire…
          </Button>
        ) : null}
      </div>
      {retiring ? (
        <Confirm
          text="It leaves the Agent page at once. To bring it back, make a new version and vet it again."
          label="Retire it"
          pending={pending}
          onCancel={() => setRetiring(false)}
          onConfirm={() => run(() => retireAction(id))}
        />
      ) : null}
      <Problem text={problem} />
    </div>
  );
}

function Confirm({ text, label, pending, onConfirm, onCancel }: { text: string; label: string; pending: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="w-full text-pretty">{text}</p>
      <Button type="button" disabled={pending} aria-busy={pending} onClick={onConfirm} autoFocus>
        {label}
      </Button>
      <Button type="button" variant="ghost" disabled={pending} onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}

function Problem({ text }: { text: string | null }) {
  return (
    <p role="alert" className="text-pretty text-red empty:hidden">
      {text}
    </p>
  );
}
