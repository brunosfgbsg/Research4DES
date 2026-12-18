import { describe, expect, it } from 'vitest';
import { EditorStore, selectedIds } from '../src/app/editorStore';
import { mergeLibraries, libraryFromFile, libraryToFile } from '../src/app/modelLibrary';
import { addLink, addObject, alignObjects, autoLink, freeOutput, newModel } from '../src/app/modelOps';
import { BANK_MODEL } from '../src/engine';

describe('alinhar e ligação automática', () => {
  it('alinha e distribui', () => {
    const m = newModel();
    const a = addObject(m, 'Processo', 0, 0);
    const b = addObject(m, 'Processo', 100, 50);
    const c = addObject(m, 'Processo', 400, 20);
    alignObjects(m, [a, b, c], 'top');
    expect(m.objects.map((o) => o.position!.y)).toEqual([0, 0, 0]);
    alignObjects(m, [a, b, c], 'hdist');
    expect(m.objects.map((o) => o.position!.x)).toEqual([0, 200, 400]);
    alignObjects(m, [a, c], 'hcenter');
    expect(m.objects.find((o) => o.id === a)!.position!.x).toBe(200);
  });

  it('liga o bloco novo à saída livre do selecionado, senão do último', () => {
    const m = newModel();
    const cr = addObject(m, 'Criar', 0, 0);
    const p = addObject(m, 'Processo', 200, 0);
    expect(autoLink(m, p, [cr])).toBe(cr);
    expect(m.links).toEqual([{ from: cr, to: p, fromPort: 'out' }].map((l) => expect.objectContaining({ from: l.from, to: l.to })));
    // Criar já tem a saída ligada: passa ao candidato seguinte
    const e = addObject(m, 'Eliminar', 400, 0);
    expect(autoLink(m, e, [cr, p])).toBe(p);
    expect(freeOutput(m, p)).toBeNull();
    // um Criar não tem entrada: nunca é ligado
    const cr2 = addObject(m, 'Criar', 0, 100);
    expect(autoLink(m, cr2, [p])).toBeNull();
    // sem candidatos com saída livre
    const e2 = addObject(m, 'Eliminar', 400, 100);
    expect(autoLink(m, e2, [cr, p, e])).toBeNull();
    expect(addLink(m, cr2, e2)).toBeNull();
  });
});

describe('seleção múltipla', () => {
  it('seleciona vários e limpa os que desaparecem', () => {
    const s = new EditorStore(null);
    s.load(BANK_MODEL);
    const ids = s.model.objects.map((o) => o.id);
    s.select({ kind: 'objects', ids });
    expect(selectedIds(s.selection)).toEqual(ids);
    s.edit((m) => void (m.objects = m.objects.filter((o) => o.id !== ids[0] && o.id !== ids[1])));
    expect(selectedIds(s.selection)).toEqual(ids.slice(2));
    s.select({ kind: 'objects', ids: [ids[2]] });
    expect(s.selection).toEqual({ kind: 'object', id: ids[2] });
  });
});

describe('modelos no iCloud', () => {
  it('junta sem apagar e fica com o mais recente', () => {
    const m = JSON.parse(JSON.stringify(BANK_MODEL));
    const mine = { A: { savedAt: '2026-12-01T00:00:00Z', model: m }, B: { savedAt: '2026-12-10T00:00:00Z', model: m } };
    const other = { A: { savedAt: '2026-12-05T00:00:00Z', model: m }, B: { savedAt: '2026-12-02T00:00:00Z', model: m }, C: { savedAt: '2026-12-03T00:00:00Z', model: m } };
    const r = mergeLibraries(mine, libraryFromFile(libraryToFile(other)));
    expect(Object.keys(r.merged).sort()).toEqual(['A', 'B', 'C']);
    expect(r.merged.A.savedAt).toBe('2026-12-05T00:00:00Z');
    expect(r.merged.B.savedAt).toBe('2026-12-10T00:00:00Z');
    expect([r.added, r.updated]).toEqual([1, 1]);
    // um modelo isolado também se pode abrir
    expect(Object.keys(libraryFromFile(JSON.stringify(m)))).toEqual([m.name]);
  });
});

describe('ligação automática da saída', () => {
  it('liga a saída do bloco novo à entrada livre mais próxima', async () => {
    const m = newModel();
    const cr = addObject(m, 'Criar', 0, 0);
    const el = addObject(m, 'Eliminar', 400, 0);
    const longe = addObject(m, 'Eliminar', 2000, 0);
    const p = addObject(m, 'Processo', 200, 0);
    expect(autoLink(m, p, [cr])).toBe(cr);
    const { autoLinkOut } = await import('../src/app/modelOps');
    expect(autoLinkOut(m, p, [cr])).toBe(el);
    expect(m.links.some((l) => l.from === p && l.to === el)).toBe(true);
    // a entrada de el já está ligada; o outro está longe demais
    const p2 = addObject(m, 'Processo', 300, 100);
    expect(autoLinkOut(m, p2)).toBeNull();
    void longe;
  });
});
