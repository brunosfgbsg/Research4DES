import { describe, expect, it } from 'vitest';
import { entitiesAt, runFlowTrace } from '../src/app/flowTrace';
import { BANK_MODEL, EXAMPLE_MODELS } from '../src/engine';

describe('verificar fluxo: reprodução', () => {
  it('guarda filas e recursos em cada passo', () => {
    const t = runFlowTrace(BANK_MODEL, { maxEntities: 20 });
    expect(t.error).toBeUndefined();
    expect(t.truncated).toBe(true);
    expect(t.steps.length).toBeGreaterThan(40);
    const withQueue = t.steps.filter((s) => (s.queues.Atendimento ?? 0) > 0);
    expect(withQueue.length).toBeGreaterThan(0);
    expect(t.steps.some((s) => s.busy.Atendimento?.[0] === 2 && s.busy.Atendimento[1] === 2)).toBe(true);
    // 'queue' já conta a própria entidade
    for (const s of t.steps.filter((x) => x.kind === 'queue' && x.object === 'Atendimento')) expect(s.queues.Atendimento).toBeGreaterThan(0);
    const ents = entitiesAt(t.steps, t.steps.length);
    expect([...ents.values()].some((e) => e.status === 'gone')).toBe(true);
    const created = new Set(t.steps.filter((s) => s.kind === 'create').map((s) => s.entity));
    expect(created.size).toBe(20);
  });

  it('corre todos os exemplos sem erro', () => {
    for (const m of EXAMPLE_MODELS) expect(runFlowTrace(m, { maxEntities: 10 }).error, m.name).toBeUndefined();
  });
});
