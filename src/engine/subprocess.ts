/**
 * Subprocessos: um bloco "Subprocesso" contém um fluxo próprio (objetos e ligações) com um bloco
 * Entrada e um bloco Saída. Antes de validar e simular, o modelo é "achatado": os blocos de dentro
 * passam para o nível de cima com o nome `<subprocesso>_<bloco>` e as ligações que entram e saem do
 * subprocesso são ligadas diretamente à Entrada e à Saída. O motor nunca vê subprocessos.
 */
import type { Link, Model, ObjectInstance } from './model';

export const SUB_TYPE = 'Subprocesso';
export const SUB_ENTRY = 'EntradaSub';
export const SUB_EXIT = 'SaidaSub';
export const isSubBoundary = (type: string) => type === SUB_ENTRY || type === SUB_EXIT;

/** Fluxo inicial de um subprocesso novo: Entrada → Saída. */
export function newSubFlow(): NonNullable<ObjectInstance['sub']> {
  return {
    objects: [
      { id: 'Entrada', type: SUB_ENTRY, position: { x: -160, y: 0 } },
      { id: 'Saida', type: SUB_EXIT, position: { x: 160, y: 0 } },
    ],
    links: [{ from: 'Entrada', to: 'Saida' }],
  };
}

interface Level {
  objects: ObjectInstance[];
  links: Link[];
  /** Origem de cada bloco achatado: nome do bloco do nível mais alto que o contém. */
  origin: Map<string, string>;
}

function expand(objects: ObjectInstance[], links: Link[], prefix: string, top: string | null, origin: Map<string, string>): Level {
  const outObjs: ObjectInstance[] = [];
  const innerLinks: Link[] = [];
  const subs = new Map<string, { entry?: { to: string; toPort?: string }; exits: { from: string; fromPort?: string }[] }>();
  for (const o of objects) {
    const id = prefix + o.id;
    const root = top ?? o.id;
    if (!o.sub) {
      outObjs.push({ ...o, id });
      origin.set(id, root);
      continue;
    }
    const inner = expand(o.sub.objects, o.sub.links, `${id}_`, root, origin);
    const entry = inner.objects.find((x) => x.type === SUB_ENTRY);
    const exit = inner.objects.find((x) => x.type === SUB_EXIT);
    const info: { entry?: { to: string; toPort?: string }; exits: { from: string; fromPort?: string }[] } = { exits: [] };
    for (const l of inner.links) {
      if (entry && l.from === entry.id && !info.entry) info.entry = { to: l.to, toPort: l.toPort };
    }
    for (const x of inner.objects) if (!isSubBoundary(x.type)) outObjs.push(x);
    for (const l of inner.links) {
      if (exit && l.to === exit.id) info.exits.push({ from: l.from, fromPort: l.fromPort });
      else if (!(entry && l.from === entry.id)) innerLinks.push(l);
    }
    subs.set(id, info);
    origin.set(id, root);
  }
  const outLinks: Link[] = [];
  for (const l of links) {
    const from = prefix + l.from;
    const to = prefix + l.to;
    const heads = subs.has(from) ? subs.get(from)!.exits.map((e) => ({ from: e.from, fromPort: e.fromPort })) : [{ from, fromPort: l.fromPort }];
    for (const h of heads) {
      const dest = subs.get(to);
      if (subs.has(to) && !dest!.entry) continue;
      const nl: Link = { ...l, from: h.from, to: dest ? dest.entry!.to : to };
      if (h.fromPort !== undefined) nl.fromPort = h.fromPort;
      else delete nl.fromPort;
      if (dest) {
        if (dest.entry!.toPort !== undefined) nl.toPort = dest.entry!.toPort;
        else delete nl.toPort;
      }
      outLinks.push(nl);
    }
  }
  return { objects: outObjs, links: [...outLinks, ...innerLinks], origin };
}

/** Modelo sem subprocessos (devolve o próprio modelo se não houver nenhum). */
export function flattenModel(model: Model): Model {
  if (!model.objects.some((o) => o.sub)) return model;
  const { objects, links } = expand(model.objects, model.links, '', null, new Map());
  return { ...model, objects, links };
}

/** Bloco do nível mais alto a que pertence cada bloco do modelo achatado (para mostrar a simulação). */
export function flatOrigins(model: Model): Map<string, string> {
  const origin = new Map<string, string>();
  expand(model.objects, model.links, '', null, origin);
  return origin;
}

/** Problemas dos subprocessos (Entrada ou Saída sem ligação). */
export function subprocessErrors(model: Model): string[] {
  const out: string[] = [];
  const walk = (objects: ObjectInstance[], path: string) => {
    for (const o of objects) {
      if (!o.sub) continue;
      const name = path + o.id;
      const entry = o.sub.objects.find((x) => x.type === SUB_ENTRY);
      const exit = o.sub.objects.find((x) => x.type === SUB_EXIT);
      if (!entry || !o.sub.links.some((l) => l.from === entry.id)) out.push(`${name}: ligue a Entrada do subprocesso a um bloco (abra o subprocesso)`);
      if (!exit || !o.sub.links.some((l) => l.to === exit.id)) out.push(`${name}: ligue um bloco à Saída do subprocesso (abra o subprocesso)`);
      walk(o.sub.objects, `${name}_`);
    }
  };
  walk(model.objects, '');
  return out;
}
