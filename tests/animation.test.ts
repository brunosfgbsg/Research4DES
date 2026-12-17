import { describe, expect, it } from 'vitest';
import { MMC_MODEL, runReplication, Simulation, type Model, type TraceEvent } from '../src/engine';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe('avanço passo a passo (animação)', () => {
  it('avançar aos poucos dá o mesmo resultado que correr de uma vez', () => {
    const full = runReplication(MMC_MODEL, { length: 2000, warmup: 100, seed: 9 });
    const sim = new Simulation(MMC_MODEL, { seed: 9 });
    sim.start(100);
    for (let t = 0.37; t < 2000; t += 0.37) sim.advanceTo(t);
    sim.advanceTo(2000);
    expect(sim.results()).toEqual(full);
  });

  it('o rasto indica fila e serviço de forma coerente com o estado', () => {
    const events: TraceEvent[] = [];
    const sim = new Simulation(MMC_MODEL, { seed: 2, trace: (e) => events.push(e) });
    sim.advanceTo(50);
    const st = sim.objectState('Posto')!;
    const inQueue = new Set<number>();
    for (const e of events.filter((x) => x.object === 'Posto')) {
      if (e.kind === 'queue') inQueue.add(e.entity!);
      if (e.kind === 'seize') inQueue.delete(e.entity!);
    }
    expect([...inQueue].sort()).toEqual([...st.queue].sort());
  });
});

describe('tempo de deslocação nas ligações', () => {
  it('soma o tempo de deslocação ao tempo em sistema', () => {
    const m: Model = clone(MMC_MODEL);
    const base = runReplication(m, { length: 5000, seed: 4 })['Sistema.TempoEmSistema'];
    m.links[1].travelTime = 2;
    const events: TraceEvent[] = [];
    const sim = new Simulation(m, { seed: 4, trace: (e) => events.push(e) });
    const withTravel = sim.run(5000);
    expect(withTravel['Sistema.TempoEmSistema']).toBeCloseTo(base + 2, 1);
    const leave = events.find((e) => e.kind === 'leave' && e.object === 'Posto')!;
    expect(leave.to).toBe('Saida');
    expect(leave.arrive! - leave.time).toBeCloseTo(2, 9);
  });
});
