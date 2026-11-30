import { useEffect, useState } from 'react';
import { formatCentsPlainBR, parseMoneyToCents } from '../../utils/money';

interface MoneyInputProps {
  valueCents: number;
  onChangeCents: (cents: number) => void;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}

export function MoneyInput({
  valueCents,
  onChangeCents,
  id,
  disabled,
  placeholder = '0,00',
  className = '',
}: MoneyInputProps) {
  const [text, setText] = useState(() =>
    valueCents > 0 ? formatCentsPlainBR(valueCents) : '',
  );
  const [focused, setFocused] = useState(false);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(valueCents > 0 ? formatCentsPlainBR(valueCents) : '');
      setInvalid(false);
    }
  }, [valueCents, focused]);

  const handleChange = (raw: string) => {
    setText(raw);
    const cleaned = raw.trim();
    if (!cleaned) {
      setInvalid(false);
      onChangeCents(0);
      return;
    }
    try {
      const cents = parseMoneyToCents(cleaned);
      if (cents >= 0) {
        setInvalid(false);
        onChangeCents(cents);
      } else {
        setInvalid(true);
      }
    } catch {
      setInvalid(true);
    }
  };

  const handleBlur = () => {
    setFocused(false);
    setInvalid(false);
    setText(valueCents > 0 ? formatCentsPlainBR(valueCents) : '');
  };

  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-500">
        R$
      </span>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        disabled={disabled}
        placeholder={placeholder}
        value={text}
        aria-invalid={invalid}
        onFocus={() => setFocused(true)}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={handleBlur}
        className={`w-full rounded-md border bg-white pl-9 pr-3 py-2 text-right text-sm tabular-nums text-slate-900 focus:outline-none focus:ring-1 disabled:bg-slate-100 ${
          invalid
            ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500'
            : 'border-slate-300 focus:border-emerald-600 focus:ring-emerald-600'
        } ${className}`}
      />
    </div>
  );
}

