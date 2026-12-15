import React, { useId } from 'react';

const controlClass =
  'input-field w-full px-3 disabled:opacity-50 disabled:cursor-not-allowed';

/** Single-line controls — 44px phone / 28px desktop (matches Button md). */
const controlHeightClass = 'h-11 min-h-11 md:h-7 md:min-h-7';

export function FieldLabel({
  htmlFor,
  children,
  optional,
}: {
  htmlFor?: string;
  children: React.ReactNode;
  optional?: boolean;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="block text-[length:var(--type-label)] font-medium text-[var(--text-secondary)] mb-1.5"
    >
      {children}
      {optional ? (
        <span className="text-[var(--text-muted)] font-normal"> (opcional)</span>
      ) : null}
    </label>
  );
}

export function FieldHint({ children, error }: { children: React.ReactNode; error?: boolean }) {
  return (
    <p
      className={`mt-1.5 text-[length:var(--type-caption)] ${
        error ? 'text-[var(--status-danger-fg)]' : 'text-[var(--text-muted)]'
      }`}
    >
      {children}
    </p>
  );
}

export function Field({
  label,
  hint,
  error,
  optional,
  className = '',
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  className?: string;
  children: React.ReactElement<{ id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }>;
}) {
  const autoId = useId();
  const controlId = children.props.id ?? autoId;
  const hintId = `${controlId}-hint`;
  const describedBy = error || hint ? hintId : undefined;

  return (
    <div className={`min-w-0 ${className}`}>
      <FieldLabel htmlFor={controlId} optional={optional}>
        {label}
      </FieldLabel>
      {React.cloneElement(children, {
        id: controlId,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy,
      })}
      {(error || hint) && (
        <FieldHint error={Boolean(error)}>{error ?? hint}</FieldHint>
      )}
    </div>
  );
}

export function TextInput({
  className = '',
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${controlClass} ${controlHeightClass} ${className}`} {...rest} />;
}

export function TextTextarea({
  className = '',
  rows = 3,
  ...rest
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      rows={rows}
      className={`${controlClass} py-2 resize-y min-h-[5.5rem] ${className}`}
      {...rest}
    />
  );
}

/** @deprecated Prefer `SelectMenu`. Native OS select — keep only if an emergency requires it. */
export function Select({
  className = '',
  children,
  ...rest
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`${controlClass} ${controlHeightClass} appearance-none pr-9 ${className}`} {...rest}>
      {children}
    </select>
  );
}
