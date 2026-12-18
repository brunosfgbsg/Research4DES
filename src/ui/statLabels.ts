/** Nomes legíveis das estatísticas do relatório (português e inglês). */
import { tr } from '../app/i18n';

const L: Record<string, [string, string]> = {
  TempoEmSistema: ['Tempo médio em sistema', 'Average time in system'],
  EmSistemaMedio: ['Nº médio em sistema', 'Average number in system'],
  Saidas: ['Entidades que saíram', 'Entities out'],
  Debito: ['Débito (por unidade de tempo)', 'Throughput (per time unit)'],
  Criadas: ['Entidades criadas', 'Entities created'],
  Utilizacao: ['Utilização', 'Utilization'],
  EmServicoMedio: ['Nº médio em serviço', 'Average number in service'],
  FilaMedia: ['Fila média', 'Average queue'],
  FilaMaxima: ['Fila máxima', 'Maximum queue'],
  TempoEspera: ['Tempo médio de espera', 'Average waiting time'],
  Processadas: ['Entidades processadas', 'Entities processed'],
  Destruidas: ['Entidades destruídas', 'Entities disposed'],
  NumeroMedio: ['Nº médio na fila', 'Average number in queue'],
  NumeroMaximo: ['Nº máximo na fila', 'Maximum number in queue'],
  TempoMedio: ['Tempo médio na fila', 'Average time in queue'],
  TempoMaximo: ['Tempo máximo na fila', 'Maximum time in queue'],
  Entradas: ['Entradas na fila', 'Queue entries'],
  OcupadosMedio: ['Nº médio ocupado', 'Average number busy'],
  OcupadosMaximo: ['Nº máximo ocupado', 'Maximum number busy'],
  Media: ['Média', 'Mean'],
  DesvioPadrao: ['Desvio-padrão', 'Standard deviation'],
  Minimo: ['Mínimo', 'Minimum'],
  Maximo: ['Máximo', 'Maximum'],
  Observacoes: ['Observações', 'Observations'],
  Contagem: ['Contagem', 'Count'],
  EmSistema: ['Em sistema', 'In system'],
};

export const statLabel = (stat: string): string => (L[stat] ? tr(L[stat][0], L[stat][1]) : stat);
export const COUNT_STATS = new Set(['Saidas', 'Criadas', 'FilaMaxima', 'Processadas', 'Destruidas', 'NumeroMaximo', 'Entradas', 'OcupadosMaximo', 'Observacoes', 'Contagem']);
