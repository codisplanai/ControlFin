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
  let dotColor = 'bg-ink-3';
  let textColor = 'text-ink-2 border-ink/[0.1] bg-raised';

  if (status === 'CANCELADA') {
    label = 'Cancelada';
    dotColor = 'bg-ink-3';
    textColor = 'text-ink-3 border-ink/[0.08] bg-raised line-through';
  } else if (status === 'QUITADA') {
    label = tipo === 'PAGAR' ? 'Quitada' : 'Recebida / Quitada';
    dotColor = 'bg-success';
    textColor = 'text-success-text border-success/20 bg-success-soft';
  } else if (status === 'PARCIAL') {
    label = tipo === 'PAGAR' ? 'Parcialmente paga' : 'Parcialmente recebida';
    dotColor = isVencida ? 'bg-danger' : 'bg-warn';
    textColor = isVencida
      ? 'text-danger-text border-danger/20 bg-danger-soft'
      : 'text-warn-text border-warn/20 bg-warn-soft';
  } else if (isVencida) {
    label = 'Vencida';
    dotColor = 'bg-danger';
    textColor = 'text-danger-text border-danger/20 bg-danger-soft';
  } else {
    label = 'Aberta';
    dotColor = 'bg-accent-text';
    textColor = 'text-accent-text border-accent-text/20 bg-accent-soft';
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[6px] border px-2 py-0.5 text-xs font-medium ${textColor}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
      {label}
    </span>
  );
}
