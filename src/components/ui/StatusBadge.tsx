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
  let dotColor = 'bg-[#737373]';
  let textColor = 'text-[#525252] border-[#171717]/[0.1] bg-[#f4f4f5]';

  if (status === 'CANCELADA') {
    label = 'Cancelada';
    dotColor = 'bg-[#737373]';
    textColor = 'text-[#737373] border-[#171717]/[0.08] bg-[#f4f4f5] line-through';
  } else if (status === 'QUITADA') {
    label = tipo === 'PAGAR' ? 'Quitada' : 'Recebida / Quitada';
    dotColor = 'bg-[#16a34a]';
    textColor = 'text-[#15803d] border-[#16a34a]/20 bg-[#f0fdf4]';
  } else if (status === 'PARCIAL') {
    label = tipo === 'PAGAR' ? 'Parcialmente paga' : 'Parcialmente recebida';
    dotColor = isVencida ? 'bg-[#dc2626]' : 'bg-[#b45309]';
    textColor = isVencida
      ? 'text-[#dc2626] border-[#dc2626]/20 bg-[#fef2f2]'
      : 'text-[#b45309] border-[#b45309]/20 bg-[#fffbeb]';
  } else if (isVencida) {
    label = 'Vencida';
    dotColor = 'bg-[#dc2626]';
    textColor = 'text-[#dc2626] border-[#dc2626]/20 bg-[#fef2f2]';
  } else {
    label = 'Aberta';
    dotColor = 'bg-[#0f5c4d]';
    textColor = 'text-[#0f5c4d] border-[#0f5c4d]/20 bg-[#eef5f3]';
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
