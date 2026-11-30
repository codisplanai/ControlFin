interface DateInputProps {
  valueISO: string;
  onChangeISO: (iso: string) => void;
  id?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
}

export function DateInput({
  valueISO,
  onChangeISO,
  id,
  disabled,
  required,
  className = '',
}: DateInputProps) {
  return (
    <input
      id={id}
      type="date"
      value={valueISO}
      disabled={disabled}
      required={required}
      onChange={(e) => onChangeISO(e.target.value)}
      className={`w-full rounded-lg border border-ink/[0.14] bg-surface px-3 py-2 text-sm tabular-nums text-ink transition-colors duration-150 focus:border-accent-text focus:outline-none focus:ring-1 focus:ring-accent-text disabled:bg-raised ${className}`}
    />
  );
}
