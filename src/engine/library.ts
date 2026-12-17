/**
 * Biblioteca de base. Estes tipos são dados no mesmo formato que os tipos do utilizador:
 * podem ser copiados ou derivados, e os seus processos podem ser substituídos.
 */
import type { ObjectTypeDef } from './model';

export const BASE_LIBRARY: ObjectTypeDef[] = [
  {
    name: 'Source',
    description: 'Cria entidades com um intervalo entre chegadas e envia-as pela ligação de saída.',
    properties: {
      InterarrivalTime: {
        default: { dist: 'exponential', mean: 1 },
        kind: 'distribution',
        description: 'Tempo entre chegadas.',
      },
      FirstArrival: { default: 0, kind: 'distribution', description: 'Instante da primeira chegada.' },
      EntitiesPerArrival: { default: 1, kind: 'integer', description: 'Entidades criadas em cada chegada.' },
      MaxArrivals: { default: null, kind: 'integer', description: 'Número máximo de chegadas (vazio = sem limite).' },
    },
    processes: {
      OnRunStart: [
        { step: 'delay', time: { prop: 'FirstArrival' } },
        {
          step: 'repeat',
          count: { prop: 'MaxArrivals' },
          steps: [
            { step: 'repeat', count: { prop: 'EntitiesPerArrival' }, steps: [{ step: 'create', steps: [{ step: 'transfer' }] }] },
            { step: 'delay', time: { prop: 'InterarrivalTime' } },
          ],
        },
      ],
    },
  },
  {
    name: 'Server',
    description: 'Posto com capacidade limitada: as entidades esperam em fila, são processadas e seguem.',
    properties: {
      Capacity: { default: 1, kind: 'integer', description: 'Número de unidades (ex.: operadores) em paralelo.' },
      ProcessingTime: {
        default: { dist: 'exponential', mean: 1 },
        kind: 'distribution',
        description: 'Tempo de processamento de cada entidade.',
      },
    },
    processes: {
      OnEntered: [
        { step: 'seize' },
        { step: 'delay', time: { prop: 'ProcessingTime' } },
        { step: 'release' },
        { step: 'transfer' },
      ],
    },
  },
  {
    name: 'Sink',
    description: 'Saída do sistema: regista o tempo em sistema e destrói as entidades.',
    processes: {
      OnEntered: [{ step: 'destroy' }],
    },
  },
];
