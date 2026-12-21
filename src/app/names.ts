/**
 * Nomes que a app dá sozinha ao que se acrescenta ao modelo (blocos, recursos, ramos…).
 * Com a interface em inglês, os nomes novos ficam em inglês; os já existentes não mudam.
 */
import { getLang } from './i18n';

const EN: Record<string, string> = {
  Criar: 'Create',
  Processo: 'Process',
  Decidir: 'Decide',
  Reter: 'Hold',
  Sinal: 'Signal',
  Sincronizar: 'Match',
  Juntar: 'Batch',
  Separar: 'Separate',
  Atribuir: 'Assign',
  Ocupar: 'Seize',
  Libertar: 'Release',
  Esperar: 'Delay',
  Registar: 'Record',
  Subprocesso: 'Subprocess',
  Eliminar: 'Dispose',
  Recurso: 'Resource',
  Recurso_: 'Resource_',
  Variavel: 'Variable',
  Atributo: 'Attribute',
  Parametro: 'Parameter',
  Ramo: 'Branch',
  Cliente: 'Customer',
  Estatistica: 'Statistic',
};

/** Base de um nome novo, na língua da interface (ex.: Criar → Create em inglês). */
export function nameBase(pt: string): string {
  return getLang() === 'en' ? EN[pt] ?? pt : pt;
}
