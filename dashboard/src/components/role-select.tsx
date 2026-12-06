'use client';

import { useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const ALL = 'all';

const OPTIONS = [
  { value: ALL, label: 'Everything' },
  { value: 'job_source', label: 'Job groups and channels' },
  { value: 'self', label: 'Your forwards and notes' },
];

/**
 * The "In" picker on the Search page. Radix Select cannot hold an empty item value, so "Everything"
 * is a sentinel inside the picker and the form still sends `role=` (empty) for it, as the native select did.
 */
export function RoleSelect({ id, name, defaultValue }: { id: string; name: string; defaultValue: string }) {
  const [value, setValue] = useState(defaultValue === '' ? ALL : defaultValue);
  return (
    <>
      <Select value={value} onValueChange={setValue}>
        <SelectTrigger id={id} className="mt-1 min-w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <input type="hidden" name={name} value={value === ALL ? '' : value} />
    </>
  );
}
