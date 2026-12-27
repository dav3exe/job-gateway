'use client';

import { SkillArt } from '@/components/skill-art';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupCard, RadioGroupItem } from '@/components/ui/radio-group';
import { SKILL_CATEGORIES } from '@/lib/skill-categories';
import type { ComponentProps } from 'react';

/** The categories with their drawings, one to choose. `none` adds "None of these fit" under them. */
export function CategoryPicker({ none = false, ...props }: ComponentProps<typeof RadioGroup> & { none?: boolean }) {
  return (
    <RadioGroup {...props}>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {SKILL_CATEGORIES.map(({ id, name }) => (
          <RadioGroupCard key={id} value={id} className="skill-choice">
            <SkillArt category={id} />
            <span className="block border-t border-line-soft px-2.5 py-2 text-[0.8125rem] font-medium">{name}</span>
          </RadioGroupCard>
        ))}
      </div>
      {none ? (
        <Label htmlFor="category-none" className="mt-2 flex cursor-pointer items-center gap-2.5 border border-line p-3 font-medium transition-colors duration-200 ease-out hover:border-ink has-data-[state=checked]:border-ink">
          <RadioGroupItem id="category-none" value="none" />
          None of these fit
        </Label>
      ) : null}
    </RadioGroup>
  );
}
