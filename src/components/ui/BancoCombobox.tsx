import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Banco } from '../../types/domain';
import { buscarBancosIndexado } from '../../services/bancosService';

interface BancoComboboxProps {
  value: Banco | null;
  onSelect: (banco: Banco | null) => void;
  disabled?: boolean;
  placeholder?: string;
}

export function BancoCombobox({
  value,
  onSelect,
  disabled,
  placeholder = 'Buscar por acesso ou nome do banco',
}: BancoComboboxProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Banco[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const userEditingRef = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    if (value) {
      userEditingRef.current = false;
      setQuery(`${value.acesso} — ${value.nomeConta}`);
    } else if (!userEditingRef.current) {
      setQuery('');
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const searchText =
        value && query === `${value.acesso} — ${value.nomeConta}` ? '' : query;
      const found = await buscarBancosIndexado(searchText, 25, true);
      if (!cancelled) {
        setResults(found);
        setActiveIndex(0);
      }
    }, 90);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open, value]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        if (!valueRef.current) {
          userEditingRef.current = false;
          setQuery('');
        }
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const pick = (item: Banco) => {
    userEditingRef.current = false;
    onSelect(item);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      if (e.key === 'Enter') e.preventDefault();
      setOpen(true);
      return;
    }
    if (!open) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(prev + 1, Math.max(0, results.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (results[activeIndex]) pick(results[activeIndex]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      if (!value) {
        userEditingRef.current = false;
        setQuery('');
      }
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <Search
          strokeWidth={1.5}
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
        />
        <input
          type="text"
          disabled={disabled}
          value={query}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            userEditingRef.current = true;
            setQuery(e.target.value);
            setOpen(true);
            if (value) onSelect(null);
          }}
          onKeyDown={handleKeyDown}
          className="w-full rounded-lg border border-ink/[0.14] bg-surface pl-9 pr-8 py-2 text-sm text-ink placeholder:text-ink-3 transition-colors duration-150 focus:border-accent-text focus:outline-none focus:ring-1 focus:ring-accent-text disabled:bg-raised"
        />
        {(query || value) && !disabled && (
          <button
            type="button"
            title="Limpar banco"
            onClick={() => {
              setQuery('');
              onSelect(null);
              setOpen(true);
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-3 hover:text-ink"
          >
            <X strokeWidth={1.5} className="h-4 w-4" />
          </button>
        )}
      </div>

      {open && (
        <div
          role="listbox"
          className="absolute z-40 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-ink/[0.1] bg-surface shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
        >
          {results.length === 0 ? (
            <div className="px-3 py-2 text-xs text-ink-3">
              {query.trim()
                ? `Nenhum banco ativo encontrado para "${query}"`
                : 'Nenhum banco cadastrado — importe a planilha Prosoft em Cadastro de bancos'}
            </div>
          ) : (
            results.map((item, idx) => (
              <button
                key={item.acesso}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => pick(item)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors duration-150 ${
                  idx === activeIndex
                    ? 'bg-accent-soft text-accent-text'
                    : 'text-ink-2 hover:bg-raised'
                }`}
              >
                <div className="min-w-0 truncate">
                  <span className="font-mono font-medium text-ink">{item.acesso}</span>
                  <span className="mx-1.5 text-ink-3">—</span>
                  <span className="font-medium text-ink">{item.nomeConta}</span>
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

