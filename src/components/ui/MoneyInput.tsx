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

  useEffect(() => {
    if (!focused) {
      setText(valueCents > 0 ? formatCentsPlainBR(valueCents) : '');
    }
  }, [valueCents, focused]);

  const handleChange = (raw: string) => {
    setText(raw);
    const cleaned = raw.trim();
    if (!cleaned) {
      onChangeCents(0);
      return;
    }
    try {
      const cents = parseMoneyToCents(cleaned);
      if (cents >= 0) onChangeCents(cents);
    } catch {
      // Aguarda usuário concluir digitação
    }
  };

  const handleBlur = () => {
    setFocused(false);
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
        onFocus={() => setFocused(true)}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={handleBlur}
        className={`w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 py-2 text-right text-sm tabular-nums text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-100 ${className}`}
      />
    </div>
  );
}
