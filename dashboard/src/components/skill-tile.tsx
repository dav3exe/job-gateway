'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, X } from 'lucide-react';
import { useId, useRef, useState, type CSSProperties } from 'react';
import { SkillCredit } from '@/components/skill-credit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { browserGateway, type SkillState } from '@/lib/gateway-browser';
import { gatewayKeys } from '@/lib/query-keys';
import type { SkillAction, SkillView } from '@/lib/skill-state';
import { skillPackageSchema, type PublishedSkill, type SkillPackage } from '@/schemas/skill.schema';

export interface SkillEntry {
  skill: PublishedSkill;
  /** Null when this browser cannot add skills: no buttons then. */
  view: SkillView | null;
}

/** One skill with its files, from our own server, for the browser to hand to the owner's gateway. */
async function fetchPackage(slug: string): Promise<SkillPackage> {
  const response = await fetch(`/api/skills/${encodeURIComponent(slug)}`);
  if (response.status === 404) throw new Error('This skill was taken down. Reload the page.');
  if (!response.ok) throw new Error(`Reading the skill failed (${String(response.status)}). Try again.`);
  return skillPackageSchema.parse(await response.json()).data;
}

/** Skills as tiles. One ink bar slides along their tops to the tile pointed at or focused. */
export function SkillGrid({ entries }: { entries: SkillEntry[] }) {
  const grid = useRef<HTMLUListElement>(null);
  const moveBar = (target: EventTarget) => {
    const tile = target instanceof Element ? target.closest<HTMLElement>('.skill-tile') : null;
    if (!grid.current || !tile) return;
    grid.current.style.setProperty('--bar-x', `${String(tile.offsetLeft)}px`);
    grid.current.style.setProperty('--bar-y', `${String(tile.offsetTop)}px`);
    grid.current.style.setProperty('--bar-w', `${String(tile.offsetWidth)}px`);
    // It appears in place, then slides.
    grid.current.dataset.bar = grid.current.dataset.bar ? 'moving' : 'still';
  };
  const hideBar = () => {
    delete grid.current?.dataset.bar;
  };
  return (
    <ul ref={grid} className="skill-grid has-bar" onPointerOver={(event) => moveBar(event.target)} onFocus={(event) => moveBar(event.target)} onPointerLeave={hideBar} onBlur={hideBar}>
      {entries.map((entry, index) => (
        <SkillTile key={entry.skill.slug} {...entry} index={index} />
      ))}
    </ul>
  );
}

const WHOLE_LABEL: Record<SkillAction, string> = { add: 'Add to my agent', update: 'Update', remove: 'Remove from my agent' };

/** One skill. The whole tile opens what it does; its one button adds or updates it, and removing is in the details. */
function SkillTile({ skill, view, index }: SkillEntry & { index: number }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const aboutId = useId();
  const send = useMutation({
    mutationFn: async (action: SkillAction) => (action === 'remove' ? browserGateway.removeSkill(skill.slug) : browserGateway.offerSkill(await fetchPackage(skill.slug))),
    onSuccess: (saved) => {
      client.setQueryData<SkillState[]>(gatewayKeys.skillStates(), (old) => [...(old ?? []).filter((item) => item.slug !== saved.slug), saved]);
      setOpen(false);
    },
  });
  const action = view?.action ?? null;
  const problem = send.isError ? (send.error instanceof Error ? send.error.message : 'That did not work. Try again.') : null;
  const button = (kind: SkillAction, label: string, name?: string) => (
    <Button type="button" className="relative min-w-20" aria-label={name} disabled={send.isPending} aria-busy={send.isPending && send.variables === kind} onClick={() => send.mutate(kind)}>
      {send.isPending && send.variables === kind ? 'Sending…' : label}
    </Button>
  );
  return (
    <li className="skill-tile" style={{ '--i': index } as CSSProperties}>
      <Dialog open={open} onOpenChange={setOpen}>
        <div className="flex-1 px-5 pt-5.5">
          <h3 className="text-[1.0625rem] leading-snug font-bold break-words">
            <DialogTrigger asChild>
              <button type="button" className="cursor-pointer text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ink">
                {skill.name}
              </button>
            </DialogTrigger>
          </h3>
          <p className="mt-1.5 line-clamp-3 text-sm text-pretty break-words text-muted">{skill.summary}</p>
        </div>
        <div className="px-5 pt-5 pb-4 text-[0.8125rem]">
          <div role="status">{view?.line ? <p className="mb-2 text-pretty break-words last:mb-0">{view.line}</p> : null}</div>
          {problem && !open ? (
            <p role="alert" className="mb-2 text-pretty text-red">
              {problem}
            </p>
          ) : null}
          {view?.added && !view.line ? (
            <div className="flex min-h-10 items-center justify-between gap-3">
              <p className="flex items-center gap-1.5 font-medium">
                <Check aria-hidden className="size-4" strokeWidth={1.75} />
                Your agent has this
              </p>
              {action === 'update' ? button('update', 'Update', `Update: ${skill.name}`) : null}
            </div>
          ) : action || !view ? (
            <div className="flex min-h-10 items-center justify-between gap-3">
              <span aria-hidden className="font-medium">
                <span className="underline decoration-edge underline-offset-4">See what it does</span>
                <ArrowRight className="lean ml-1.5 inline size-4" strokeWidth={1.75} />
              </span>
              {action ? button(action, view?.actionLabel ?? '', `${view?.actionLabel ?? ''}: ${skill.name}`) : null}
            </div>
          ) : null}
        </div>
        <DialogContent aria-describedby={aboutId} className="w-[min(35rem,94vw)] overflow-auto">
          <div className="flex items-center justify-between gap-3 border-b border-line-soft py-3 pr-3 pl-6">
            <DialogTitle className="text-lg whitespace-normal">{skill.name}</DialogTitle>
            <DialogClose asChild>
              <Button type="button" variant="ghost" size="icon" aria-label="Close">
                <X aria-hidden className="size-5" strokeWidth={1.5} />
              </Button>
            </DialogClose>
          </div>
          <div className="flex flex-col gap-3.5 px-6 py-5">
            <p id={aboutId} className="text-[0.9375rem] break-words whitespace-pre-line">
              {skill.whatItDoes}
            </p>
            <p className="num text-xs text-muted">
              Version {skill.version}
              {view?.olderVersion ? `. Your agent has version ${String(view.olderVersion)}.` : null}
            </p>
            {skill.credit ? <SkillCredit {...skill.credit} /> : null}
            {view?.line ? <p className="text-[0.8125rem] text-pretty">{view.line}</p> : null}
            <p role="alert" className="text-[0.8125rem] text-red empty:hidden">
              {problem}
            </p>
            {action ? (
              <div className="flex flex-wrap justify-end gap-2">
                {action === 'update' ? button('remove', WHOLE_LABEL.remove) : null}
                {button(action, WHOLE_LABEL[action])}
              </div>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </li>
  );
}
