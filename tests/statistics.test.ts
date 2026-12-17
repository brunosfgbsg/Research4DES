import { describe, expect, it } from 'vitest';
import { EventCalendar } from '../src/engine/calendar';
import { studentTQuantile, summarize, Tally, TimeWeighted } from '../src/engine/statistics';

describe('estatísticas', () => {
  it('quantis da t de Student', () => {
    expect(studentTQuantile(0.975, 9)).toBeCloseTo(2.262157, 5);
    expect(studentTQuantile(0.975, 1)).toBeCloseTo(12.706205, 4);
    expect(studentTQuantile(0.95, 30)).toBeCloseTo(1.697261, 5);
  });
  it('Tally calcula média e variância', () => {
    const t = new Tally();
    [2, 4, 4, 4, 5, 5, 7, 9].forEach((x) => t.record(x));
    expect(t.mean).toBe(5);
    expect(t.variance).toBeCloseTo(32 / 7, 10);
  });
  it('TimeWeighted calcula a média no tempo', () => {
    const w = new TimeWeighted(0, 0);
    w.update(2, 1); // 0 em [0,1)
    w.update(1, 3); // 2 em [1,3)
    expect(w.average(5)).toBeCloseTo((0 + 4 + 2) / 5, 12);
  });
  it('intervalo de confiança', () => {
    const s = summarize([1, 2, 3, 4, 5]);
    expect(s.mean).toBe(3);
    expect(s.halfWidth).toBeCloseTo(2.776445 * Math.sqrt(2.5) / Math.sqrt(5), 5);
  });
  it('lista de eventos ordena por tempo, prioridade e ordem de marcação', () => {
    const c = new EventCalendar();
    const out: string[] = [];
    c.schedule(2, () => out.push('b'));
    c.schedule(1, () => out.push('a'));
    c.schedule(2, () => out.push('c'));
    c.schedule(2, () => out.push('z'), -1);
    while (c.size) c.pop()!.action();
    expect(out).toEqual(['a', 'z', 'b', 'c']);
  });
});
