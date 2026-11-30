import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (nextPage: number) => void;
}

export function Pagination({ page, pageSize, total, onPageChange }: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#171717]/[0.08] bg-[#fafafa] px-4 py-3 text-xs text-[#525252]">
      <span className="tabular-nums">
        Página <span className="font-medium text-[#171717]">{page}</span> de{' '}
        <span className="font-medium text-[#171717]">{totalPages}</span> ({total.toLocaleString('pt-BR')} registros)
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-[#171717]/[0.12] bg-white px-3 py-1.5 font-medium text-[#171717] transition-colors duration-150 hover:bg-[#f4f4f5] disabled:opacity-40"
        >
          <ChevronLeft strokeWidth={1.5} className="h-4 w-4" />
          Anterior
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-[#171717]/[0.12] bg-white px-3 py-1.5 font-medium text-[#171717] transition-colors duration-150 hover:bg-[#f4f4f5] disabled:opacity-40"
        >
          Próxima
          <ChevronRight strokeWidth={1.5} className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
