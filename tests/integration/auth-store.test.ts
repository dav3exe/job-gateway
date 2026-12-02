import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useDatabaseAuthState } from '../../src/whatsapp/baileys-auth-store.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

let db: TestDb;
const key = randomBytes(32);

beforeEach(() => {
  db = createTestDb();
});

afterEach(async () => {
  await db.cleanup();
});

describe('useDatabaseAuthState', () => {
  it('creates fresh credentials, saves them encrypted, and loads the same credentials back', async () => {
    const first = await useDatabaseAuthState(db.prisma, key, silentLogger);
    await first.saveCreds();

    const second = await useDatabaseAuthState(db.prisma, key, silentLogger);
    const row = await db.prisma.authState.findUniqueOrThrow({ where: { id: 'creds' } });

    expect(second.state.creds.registrationId).toBe(first.state.creds.registrationId);
    expect(Buffer.from(second.state.creds.noiseKey.private)).toEqual(Buffer.from(first.state.creds.noiseKey.private));
    expect(row.value).not.toContain('noiseKey');
  });

  it('round-trips signal keys with binary values and deletes a key set to null', async () => {
    const { state } = await useDatabaseAuthState(db.prisma, key, silentLogger);
    const session = new Uint8Array([1, 2, 3, 250]);

    await state.keys.set({ session: { 'abc.0': session } });
    const reloaded = await useDatabaseAuthState(db.prisma, key, silentLogger);
    const loaded = await reloaded.state.keys.get('session', ['abc.0', 'missing']);
    await reloaded.state.keys.set({ session: { 'abc.0': null } });

    expect(Buffer.from(loaded['abc.0'] ?? [])).toEqual(Buffer.from(session));
    expect(loaded.missing).toBeUndefined();
    expect(await db.prisma.authState.count({ where: { id: 'session-abc.0' } })).toBe(0);
  });

  it('refuses to load a session encrypted with a different key', async () => {
    const { saveCreds } = await useDatabaseAuthState(db.prisma, key, silentLogger);
    await saveCreds();

    await expect(useDatabaseAuthState(db.prisma, randomBytes(32), silentLogger)).rejects.toThrow();
  });
});
