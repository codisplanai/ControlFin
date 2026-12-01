export type TipoMovimento = 'PAGAR' | 'RECEBER';
export type StatusTitulo = 'ATIVO' | 'CANCELADO';
export type StatusParcela = 'ABERTA' | 'PARCIAL' | 'QUITADA' | 'CANCELADA';
export type TipoOperacaoBaixa = 'BAIXA' | 'ESTORNO' | 'AJUSTE';
export type OrigemTerceiro = 'PDF' | 'MANUAL' | 'EXCEL';
export type OrigemBanco = 'PROSOFT' | 'MANUAL';
export type OrigemTitulo = 'MANUAL' | 'EXCEL';
export type NivelLog = 'INFO' | 'WARN' | 'ERROR';

export interface Empresa {
  id: string;
  codigo: string;
  razaoSocial: string;
  cnpj?: string;
  ativo: 0 | 1;
  criadoEm: string;
  atualizadoEm: string;
}

export interface Terceiro {
  codigo: string;
  documentoOriginal: string;
  documentoLimpo: string;
  razaoSocial: string;
  nomeNormalizado: string;
  tokens: string[];
  telefone?: string;
  observacoes?: string;
  origem: OrigemTerceiro;
  criadoEm: string;
  atualizadoEm: string;
}

export interface Banco {
  acesso: string;
  nomeConta: string;
  nomeNormalizado: string;
  tokens: string[];
  ativo: 0 | 1;
  observacoes?: string;
  origem: OrigemBanco;
  criadoEm: string;
  atualizadoEm: string;
}

export interface Titulo {
  id: string;
  empresaId: string;
  tipo: TipoMovimento;
  terceiroCodigo: string;
  terceiroNomeSnapshot: string;
  terceiroDocSnapshot: string;
  dataEmissao: string;
  numeroNf: string;
  valorTotalCentavos: number;
  qtdParcelas: number;
  observacoes?: string;
  status: StatusTitulo;
  origem: OrigemTitulo;
  canceladoEm?: string;
  canceladoMotivo?: string;
  criadoEm: string;
  atualizadoEm: string;
}

export interface Parcela {
  id: string;
  tituloId: string;
  empresaId: string;
  tipo: TipoMovimento;
  terceiroCodigo: string;
  numeroFatura: string;
  ordem: number;
  vencimento: string;
  valorCentavos: number;
  valorBaixadoCentavos: number;
  saldoCentavos: number;
  status: StatusParcela;
  criadoEm: string;
  atualizadoEm: string;
}

export interface Baixa {
  id: string;
  parcelaId: string;
  tituloId: string;
  empresaId: string;
  tipo: TipoMovimento;
  dataOperacao: string;
  valorCentavos: number;
  tipoOperacao: TipoOperacaoBaixa;
  referenciaBaixaId?: string;
  estornada: 0 | 1;
  bancoAcesso?: string;
  bancoNomeSnapshot?: string;
  observacao?: string;
  criadoEm: string;
}

export interface LogSistema {
  id?: number;
  nivel: NivelLog;
  modulo: string;
  mensagem: string;
  detalhes?: string;
  criadoEm: string;
}

export interface MetaEntry {
  chave: string;
  valor: unknown;
}

