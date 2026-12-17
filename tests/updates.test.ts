import { describe, expect, it } from 'vitest';
import { checkForUpdates } from '../src/app/updates';

const fakeFetch = (body: unknown, ok = true, status = 200) =>
  (async () => ({ ok, status, json: async () => body })) as unknown as typeof fetch;

describe('checkForUpdates', () => {
  it('indica versão nova quando a publicada é maior', async () => {
    const r = await checkForUpdates(fakeFetch({ version: '0.0.2' }), '0.0.1');
    expect(r.status).toBe('available');
  });
  it('indica que está atualizada quando as versões são iguais', async () => {
    const r = await checkForUpdates(fakeFetch({ version: '0.0.1' }), '0.0.1');
    expect(r.status).toBe('up-to-date');
  });
  it('trata respostas inválidas e erros de rede', async () => {
    expect((await checkForUpdates(fakeFetch({}, true), '0.0.1')).status).toBe('error');
    expect((await checkForUpdates(fakeFetch(null, false, 404), '0.0.1')).status).toBe('error');
    const failing = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect((await checkForUpdates(failing, '0.0.1')).status).toBe('error');
  });
});
