'use client';

import type { Ref } from 'react';
import { SkillArt } from '@/components/skill-art';
import { CheckboxCard } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { categoriesOf, MAX_CATEGORIES, SKILL_CATEGORIES, toggleCategory, type CategoryChoice } from '@/lib/skill-categories';

interface CategoryPickerProps {
  chosen: readonly CategoryChoice[];
  onChange: (chosen: CategoryChoice[]) => void;
  onBlur?: () => void;
  /** Adds "None of these fit" under them. */
  none?: boolean;
  id?: string;
  'aria-describedby'?: string | undefined;
  ref?: Ref<HTMLDivElement>;
}

/** The categories with their drawings, up to three to choose; at three, the others wait until one is unpicked. */
export function CategoryPicker({ chosen, onChange, none = false, ...props }: CategoryPickerProps) {
  const count = categoriesOf(chosen).length;
  const full = count >= MAX_CATEGORIES;
  return (
    <div {...props} role="group" aria-label="Categories" tabIndex={-1} className="outline-none">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {SKILL_CATEGORIES.map(({ id, name }) => {
          const picked = chosen.includes(id);
          return (
            <CheckboxCard key={id} checked={picked} disabled={full && !picked} onCheckedChange={() => onChange(toggleCategory(chosen, id))} className="skill-choice">
              <SkillArt category={id} />
              <span className="block border-t border-line-soft px-2.5 py-2 text-[0.8125rem] font-medium">{name}</span>
            </CheckboxCard>
          );
        })}
      </div>
      <p role="status" className="num mt-2 text-[0.8125rem] empty:hidden">
        {full ? `${String(count)} chosen. To pick another, unpick one first.` : count > 0 ? `${String(count)} chosen.` : null}
      </p>
      {none ? (
        <RadioGroup aria-label="No category" value={chosen.includes('none') ? 'none' : ''} onValueChange={() => onChange(toggleCategory(chosen, 'none'))}>
          <Label htmlFor="category-none" className="mt-2 flex cursor-pointer items-center gap-2.5 border border-line p-3 font-medium transition-colors duration-200 ease-out hover:border-ink has-data-[state=checked]:border-ink">
            <RadioGroupItem id="category-none" value="none" />
            None of these fit
          </Label>
        </RadioGroup>
      ) : null}
    </div>
  );
}
