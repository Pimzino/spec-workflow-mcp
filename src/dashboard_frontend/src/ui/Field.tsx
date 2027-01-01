import type { ComponentProps, ReactNode } from 'react';
import { useId } from 'react';
import { ChevronDownIcon, MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import { cn } from '../lib/cn';

const control =
  'w-full rounded-control border border-edge bg-raised text-ink placeholder:text-ink-3 disabled:opacity-45 aria-invalid:border-bad';

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  hideLabel?: boolean;
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode;
}

export function Field({ label, hint, error, hideLabel, children }: FieldProps) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div>
      <label htmlFor={id} className={cn('mb-1.5 block font-medium', hideLabel && 'sr-only')}>
        {label}
      </label>
      {children({ id, 'aria-describedby': note ? `${id}n` : undefined, 'aria-invalid': error ? true : undefined })}
      {note && (
        <p id={`${id}n`} role={error ? 'alert' : undefined} className={cn('mt-1.5 text-sm', error ? 'text-bad' : 'text-ink-3')}>
          {note}
        </p>
      )}
    </div>
  );
}

export function Input({ className, ...rest }: ComponentProps<'input'>) {
  return <input {...rest} className={cn(control, 'touch h-8 px-2.5', className)} />;
}

export function SearchInput({ className, ...rest }: Omit<ComponentProps<'input'>, 'type'>) {
  return (
    <div className={cn('relative', className)}>
      <MagnifyingGlassIcon className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
      <Input type="search" data-search {...rest} className="ps-8" />
    </div>
  );
}

export function Textarea({ className, ...rest }: ComponentProps<'textarea'>) {
  return <textarea rows={4} {...rest} className={cn(control, 'block resize-y px-3 py-2 leading-relaxed', className)} />;
}

export function Select({ className, children, ...rest }: ComponentProps<'select'>) {
  return (
    <span className={cn('relative inline-flex', className)}>
      <select {...rest} className={cn(control, 'touch h-8 field-sizing-content appearance-none text-ellipsis ps-2.5 pe-8')}>
        {children}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute end-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-2" />
    </span>
  );
}

export function Checkbox({
  indeterminate,
  className,
  ...rest
}: Omit<ComponentProps<'input'>, 'type'> & { indeterminate?: boolean }) {
  return (
    <input
      type="checkbox"
      ref={(el) => {
        if (el) el.indeterminate = Boolean(indeterminate);
      }}
      {...rest}
      className={cn('size-4 accent-ink', className)}
    />
  );
}

export function Switch({ className, ...rest }: Omit<ComponentProps<'input'>, 'type' | 'role'>) {
  return (
    <input
      type="checkbox"
      role="switch"
      {...rest}
      className={cn(
        'relative h-5 w-9 shrink-0 appearance-none rounded-full border border-edge bg-canvas transition-colors duration-150 disabled:opacity-45',
        'before:absolute before:start-[3px] before:top-[3px] before:size-3 before:rounded-full before:bg-ink-3 before:transition-all before:duration-150',
        'checked:border-ink checked:bg-ink checked:before:start-[19px] checked:before:bg-on-ink',
        className,
      )}
    />
  );
}
