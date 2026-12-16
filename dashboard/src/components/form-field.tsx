import type { ReactNode } from 'react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

interface ControlProps {
  id: string;
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
}

interface FormFieldProps {
  id: string;
  label: string;
  /** Shown under the label; linked to the control so screen readers read it too. May hold a link. */
  hint?: ReactNode;
  error?: string | undefined;
  /** Keep the label for screen readers only, where the surroundings already say what the field is. */
  labelHidden?: boolean;
  /** For layout from outside, for example placing the field on a parent's subgrid so controls line up. */
  className?: string;
  /** Receives the props that tie the control to its label, hint and error. */
  children: (control: ControlProps) => ReactNode;
}

/** One labelled form control with its hint and field-level error. */
export function FormField({ id, label, hint, error, labelHidden = false, className, children }: FormFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <Label htmlFor={id} className={labelHidden ? 'sr-only' : undefined}>
        {label}
      </Label>
      {hint ? (
        <p id={hintId} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {error ? (
        <p id={errorId} className="text-xs text-red">
          {error}
        </p>
      ) : null}
    </div>
  );
}
