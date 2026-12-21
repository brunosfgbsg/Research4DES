/** Indicação curta dos parâmetros de um bloco, para mostrar dentro dele na tela. */
import { instanceProps, PICTURE_ATTRIBUTE, pictureFor, type ObjectInstance, type PropValue, type ResolvedType } from '../../engine';
import { isSubBoundary } from '../../engine';
import { tr } from '../../app/i18n';

const MAX = 24;

const show = (v: PropValue | undefined): string => {
  if (v === null || v === undefined || v === '') return '–';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(+v.toFixed(3));
  if (typeof v === 'string') return v.replace(/\s+/g, ' ');
  if (typeof v === 'object' && !Array.isArray(v) && 'param' in v) return String((v as { param: string }).param);
  return '…';
};
const cut = (s: string) => (s.length > MAX ? `${s.slice(0, MAX - 1)}…` : s);
const times = (q: PropValue | undefined) => (q === 1 || q === undefined ? '' : `×${show(q)}`);

/** Texto curto (uma linha) ou '' quando o bloco não tem nada a mostrar. */
export function blockSummary(type: ResolvedType, obj: ObjectInstance): string {
  const base = type.lineage[0];
  if (obj.sub) {
    const n = obj.sub.objects.filter((o) => !isSubBoundary(o.type)).length;
    return n ? `${n} blocos` : 'vazio';
  }
  let p: Record<string, PropValue>;
  try {
    p = instanceProps(type, obj);
  } catch {
    return '';
  }
  switch (base) {
    case 'Criar':
      return cut(`cada ${show(p.Intervalo)}${p.Lote !== 1 ? ` ×${show(p.Lote)}` : ''}${p.PrimeiraChegada ? ` · 1.ª ${show(p.PrimeiraChegada)}` : ''}${p.MaximoChegadas ? ` · máx ${show(p.MaximoChegadas)}` : ''}`);
    case 'Processo': {
      const a = p.Acao as string;
      if (a === 'SoEsperar') return cut(`espera ${show(p.Duracao)}`);
      const r = `${show(p.Recurso)}${times(p.Quantidade)}`;
      return cut(a === 'Ocupar' ? `ocupa ${r}` : a === 'Libertar' ? `liberta ${r}` : `${r} · ${show(p.Duracao)}`);
    }
    case 'Ocupar':
    case 'Libertar':
      return cut(`${show(p.Recurso)}${times(p.Quantidade)}`);
    case 'Esperar':
      return cut(show(p.Duracao));
    case 'Decidir': {
      const br = (Array.isArray(p.Ramos) ? p.Ramos : []) as { name: string; value: PropValue }[];
      if (!br.length) return '';
      if (p.Modo === 'Condicao') return cut(`${br.length} condição(ões) + Senão`);
      return cut(br.map((b) => `${typeof b.value === 'number' ? +(b.value * 100).toFixed(1) : show(b.value)}%`).join(' · '));
    }
    case 'Reter':
      return cut(p.Modo === 'Condicao' ? `até ${show(p.Condicao)}` : p.Modo === 'Sinal' ? `sinal ${show(p.CodigoSinal)}` : `máx ${show(p.TempoMaximo)}`);
    case 'Sinal':
      return cut(`sinal ${show(p.CodigoSinal)}`);
    case 'Sincronizar':
      return cut(`${show(p.Entradas)} entradas · ${p.Modo === 'Atributo' ? `= ${show(p.Atributo)}` : tr('quaisquer', 'any')}`);
    case 'Juntar':
      return cut(`lote de ${show(p.Tamanho)}${p.Modo === 'Atributo' ? ` · = ${show(p.Atributo)}` : ''}`);
    case 'Separar':
      return cut(p.Acao === 'Duplicar' ? `${show(p.Copias)} cópias` : 'desfaz o lote');
    case 'Atribuir': {
      const l = (Array.isArray(p.Atribuicoes) ? p.Atribuicoes : []) as { target: string; value: PropValue }[];
      if (!l.length) return '';
      const v = l[0].target === PICTURE_ATTRIBUTE && typeof l[0].value === 'number' ? pictureFor(l[0].value).name : show(l[0].value);
      return cut(`${l[0].target} = ${v}${l.length > 1 ? ` +${l.length - 1}` : ''}`);
    }
    case 'Registar':
      return cut(`${show(p.Nome)}`);
    default:
      return '';
  }
}
