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
      className={`w-full rounded-lg border border-[#171717]/[0.14] bg-white px-3 py-2 text-sm tabular-nums text-[#171717] transition-colors duration-150 focus:border-[#0f5c4d] focus:outline-none focus:ring-1 focus:ring-[#0f5c4d] disabled:bg-[#f4f4f5] ${className}`}
    />
  );
}
