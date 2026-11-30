import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Terceiro } from '../../types/domain';
import { buscarTerceirosIndexado } from '../../services/terceirosService';

interface TerceiroComboboxProps {
  value: Terceiro | null;
  onSelect: (terceiro: Terceiro | null) => void;
  disabled?: boolean;
  placeholder?: string;
}

export function TerceiroCombobox({
  value,
  onSelect,
  disabled,
  placeholder = 'Buscar por código, nome ou CNPJ/CPF',
}: TerceiroComboboxProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Terceiro[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (value) {
      setQuery(`${value.codigo} — ${value.razaoSocial || '(Sem razão social)'}`);
    } else {
      setQuery('');
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const searchText =
        value && query === `${value.codigo} — ${value.razaoSocial || '(Sem razão social)'}`
          ? ''
          : query;
      const found = await buscarTerceirosIndexado(searchText, 25);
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
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const pick = (item: Terceiro) => {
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
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <Search
          strokeWidth={1.5}
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#737373]"
        />
        <input
          type="text"
          disabled={disabled}
          value={query}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            if (value) onSelect(null);
          }}
          onKeyDown={handleKeyDown}
          className="w-full rounded-lg border border-[#171717]/[0.14] bg-white pl-9 pr-8 py-2 text-sm text-[#171717] placeholder:text-[#737373] transition-colors duration-150 focus:border-[#0f5c4d] focus:outline-none focus:ring-1 focus:ring-[#0f5c4d] disabled:bg-[#f4f4f5]"
        />
        {(query || value) && !disabled && (
          <button
            type="button"
            title="Limpar seleção"
            onClick={() => {
              setQuery('');
              onSelect(null);
              setOpen(true);
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-[#737373] hover:text-[#171717]"
          >
            <X strokeWidth={1.5} className="h-4 w-4" />
          </button>
        )}
      </div>

      {open && (
        <div
          role="listbox"
          className="absolute z-40 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-[#171717]/[0.1] bg-white shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
        >
          {results.length === 0 ? (
            <div className="px-3 py-2 text-xs text-[#737373]">
              Nenhum fornecedor encontrado para &ldquo;{query}&rdquo;
            </div>
          ) : (
            results.map((item, idx) => (
              <button
                key={item.codigo}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => pick(item)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors duration-150 ${
                  idx === activeIndex
                    ? 'bg-[#eef5f3] text-[#0f5c4d]'
                    : 'text-[#525252] hover:bg-[#f4f4f5]'
                }`}
              >
                <div className="min-w-0 truncate">
                  <span className="font-mono font-medium text-[#171717]">{item.codigo}</span>
                  <span className="mx-1.5 text-[#737373]">—</span>
                  <span className="font-medium text-[#171717]">
                    {item.razaoSocial || '(Sem razão social)'}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-xs text-[#737373]">
                  {item.documentoOriginal}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
