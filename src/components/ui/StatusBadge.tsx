import type { StatusParcela, TipoMovimento } from '../../types/domain';
import { todayISO } from '../../utils/dates';

interface StatusBadgeProps {
  tipo: TipoMovimento;
  status: StatusParcela;
  vencimento?: string;
}

export function StatusBadge({ tipo, status, vencimento }: StatusBadgeProps) {
  const hoje = todayISO();
  const isVencida =
    Boolean(vencimento) &&
    vencimento! < hoje &&
    (status === 'ABERTA' || status === 'PARCIAL');

  let label = '';
  let classes = 'bg-slate-100 text-slate-700 border-slate-200';

  if (status === 'CANCELADA') {
    label = 'Cancelada';
    classes = 'bg-slate-100 text-slate-500 border-slate-200 line-through';
  } else if (status === 'QUITADA') {
    label = tipo === 'PAGAR' ? 'Quitada' : 'Recebida / Quitada';
    classes = 'bg-emerald-50 text-emerald-700 border-emerald-200';
  } else if (status === 'PARCIAL') {
    label = tipo === 'PAGAR' ? 'Parcialmente paga' : 'Parcialmente recebida';
    classes = isVencida
      ? 'bg-rose-50 text-rose-700 border-rose-200'
      : 'bg-amber-50 text-amber-800 border-amber-200';
  } else if (isVencida) {
    label = 'Vencida';
    classes = 'bg-rose-50 text-rose-700 border-rose-200';
  } else {
    label = 'Aberta';
    classes = 'bg-sky-50 text-sky-700 border-sky-200';
  }

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${classes}`}
    >
      {label}
    </span>
  );
}

