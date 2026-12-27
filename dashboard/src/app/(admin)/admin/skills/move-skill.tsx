'use client';

import { X } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Module } from '@/components/module';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { categoriesOf } from '@/lib/skill-categories';
import { moveSkillAction } from './actions';
import { CategoryPicker } from './category-picker';

/** Where owners find a published skill, and the way to move it. */
export function MoveSkill({ id, name, categories }: { id: string; name: string; categories: readonly string[] }) {
  const now = categoriesOf(categories);
  const nowIds = now.map((category) => category.id);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState(nowIds);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const move = () => {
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
        <span className="w-32 shrink-0 text-muted">{now.length > 1 ? 'Categories' : 'Category'}</span>
        <b className="min-w-0 flex-1">{now.map((category) => category.name).join(', ')}</b>
        <Dialog
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            setChosen(nowIds);
            setProblem(null);
          }}
        >
          <DialogTrigger asChild>
            <Button type="button" variant="text" size="text" className="min-h-8" aria-label="Change the categories">
              Change
            </Button>
          </DialogTrigger>
          <DialogContent aria-describedby="move-skill-about" className="w-[min(45rem,94vw)] overflow-auto">
            <div className="flex items-center justify-between gap-3 border-b border-line-soft py-3 pr-3 pl-5">
              <DialogTitle className="text-lg whitespace-normal">Change the categories of {name}</DialogTitle>
              <DialogClose asChild>
                <Button type="button" variant="ghost" size="icon" aria-label="Close">
                  <X aria-hidden className="size-5" strokeWidth={1.5} />
                </Button>
              </DialogClose>
            </div>
            <div className="flex flex-col gap-3.5 p-5">
              <p id="move-skill-about" className="text-[0.8125rem] text-pretty text-muted">
                Choose up to three. It changes at once, and the skill needs no new version.
              </p>
              <CategoryPicker chosen={chosen} onChange={(next) => setChosen(categoriesOf(next).map((category) => category.id))} />
              <p role="alert" className="text-[0.8125rem] text-red empty:hidden">
                {problem}
              </p>
              <Button type="button" variant="primary" className="self-end" disabled={pending || chosen.length === 0} aria-busy={pending} onClick={move}>
                {pending ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </Module>
  );
}
