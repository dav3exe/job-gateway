'use client';

import { X } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Module } from '@/components/module';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { categoryOf, type SkillCategory } from '@/lib/skill-categories';
import { moveSkillAction } from './actions';
import { CategoryPicker } from './category-picker';

/** Where owners find a published skill, and the way to move it. */
export function MoveSkill({ id, name, category }: { id: string; name: string; category: string | null }) {
  const now = categoryOf(category);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<SkillCategory | undefined>(now?.id);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const move = () => {
    if (!chosen) return;
    setProblem(null);
    startTransition(async () => {
      const result = await moveSkillAction(id, chosen);
      if (result.ok) setOpen(false);
      else setProblem(result.message);
    });
  };
  return (
    <Module title="On the Agent page">
      <div className="flex items-center gap-4 px-4 py-3 text-[0.8125rem]">
        <span className="w-32 shrink-0 text-muted">Category</span>
        <b className="min-w-0 flex-1">{now?.name ?? 'None yet'}</b>
        <Dialog
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            setChosen(now?.id);
            setProblem(null);
          }}
        >
          <DialogTrigger asChild>
            <Button type="button" variant="text" size="text" className="min-h-8" aria-label="Change the category">
              Change
            </Button>
          </DialogTrigger>
          <DialogContent aria-describedby="move-skill-about" className="w-[min(45rem,94vw)] overflow-auto">
            <div className="flex items-center justify-between gap-3 border-b border-line-soft py-3 pr-3 pl-5">
              <DialogTitle className="text-lg whitespace-normal">Change the category of {name}</DialogTitle>
              <DialogClose asChild>
                <Button type="button" variant="ghost" size="icon" aria-label="Close">
                  <X aria-hidden className="size-5" strokeWidth={1.5} />
                </Button>
              </DialogClose>
            </div>
            <div className="flex flex-col gap-3.5 p-5">
              <p id="move-skill-about" className="text-[0.8125rem] text-pretty text-muted">
                It moves at once. The skill itself does not change, so it needs no new version.
              </p>
              <CategoryPicker aria-label="Category" value={chosen ?? ''} onValueChange={(value) => setChosen(categoryOf(value)?.id)} />
              <p role="alert" className="text-[0.8125rem] text-red empty:hidden">
                {problem}
              </p>
              <Button type="button" variant="primary" className="self-end" disabled={pending || !chosen} aria-busy={pending} onClick={move}>
                {pending ? 'Moving…' : 'Move it'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </Module>
  );
}
