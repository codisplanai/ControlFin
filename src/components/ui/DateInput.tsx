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
      className={`w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-100 ${className}`}
    />
  );
}

