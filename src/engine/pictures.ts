/**
 * Figuras das entidades: todas as entidades têm o atributo Figura, com o número da figura com
 * que aparecem na animação. Por agora as figuras são a forma de base da entidade em 8 cores.
 */

/** Nome do atributo que todas as entidades têm (igual em português e em inglês). */
export const PICTURE_ATTRIBUTE = 'Figura';

/** Figura com que as entidades nascem quando o modelo não diz outra. */
export const DEFAULT_PICTURE = 1;

export interface EntityPicture {
  /** Número interno, usado no atributo Figura (1, 2, …). */
  id: number;
  name: string;
  nameEn: string;
  /** Cor em hexadecimal (#rrggbb). */
  color: string;
}

export const ENTITY_PICTURES: readonly EntityPicture[] = [
  { id: 1, name: 'Laranja', nameEn: 'Orange', color: '#f2a33a' },
  { id: 2, name: 'Azul', nameEn: 'Blue', color: '#3b82f6' },
  { id: 3, name: 'Verde', nameEn: 'Green', color: '#22c55e' },
  { id: 4, name: 'Vermelho', nameEn: 'Red', color: '#ef4444' },
  { id: 5, name: 'Roxo', nameEn: 'Purple', color: '#a855f7' },
  { id: 6, name: 'Amarelo', nameEn: 'Yellow', color: '#facc15' },
  { id: 7, name: 'Ciano', nameEn: 'Cyan', color: '#06b6d4' },
  { id: 8, name: 'Rosa', nameEn: 'Pink', color: '#ec4899' },
];

/**
 * Figura que corresponde a um valor do atributo. Arredonda e dá a volta à lista, para que um
 * contador (1, 2, …, 9, 10, …) percorra as cores: 9 volta a ser 1, 0 é 8.
 */
export function pictureFor(value: unknown): EntityPicture {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return ENTITY_PICTURES[DEFAULT_PICTURE - 1];
  const k = ENTITY_PICTURES.length;
  return ENTITY_PICTURES[(((n - 1) % k) + k) % k];
}
