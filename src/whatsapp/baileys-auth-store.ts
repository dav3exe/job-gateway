import {
  BufferJSON,
  initAuthCreds,
  makeCacheableSignalKeyStore,
  proto,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataSet,
  type SignalDataTypeMap,
  type SignalKeyStore,
} from '@whiskeysockets/baileys';
import type { Logger } from 'pino';
import { decrypt, encrypt } from '../lib/crypto.js';
import type { PrismaClient } from '../lib/prisma.js';

const CREDS_ID = 'creds';

/**
 * Database-backed Baileys auth state, encrypted at rest. Mirrors useMultiFileAuthState's
 * serialisation (BufferJSON) so Buffers and app-state keys round-trip exactly.
 */
export async function useDatabaseAuthState(
  prisma: PrismaClient,
  key: Buffer,
  logger: Logger,
): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void>; clear: () => Promise<void> }> {
  const serialize = (value: unknown): string => encrypt(JSON.stringify(value, BufferJSON.replacer), key);

  const readValue = async (id: string): Promise<unknown> => {
    const row = await prisma.authState.findUnique({ where: { id } });
    if (!row) return null;
    return JSON.parse(decrypt(row.value, key), BufferJSON.reviver) as unknown;
  };

  // Deserialisation boundary (this cast and the one in get()): these values were written by this
  // module from the same Baileys types, and there is no runtime schema for Baileys' key material.
  const storedCreds = await readValue(CREDS_ID);
  const creds = storedCreds === null ? initAuthCreds() : (storedCreds as AuthenticationCreds);

  const store: SignalKeyStore = {
    async get<T extends keyof SignalDataTypeMap>(type: T, ids: string[]) {
      const result: Record<string, SignalDataTypeMap[T]> = {};
      const rows = await prisma.authState.findMany({ where: { id: { in: ids.map((id) => `${type}-${id}`) } } });
      const byId = new Map(rows.map((row) => [row.id, row.value]));
      for (const id of ids) {
        const encrypted = byId.get(`${type}-${id}`);
        if (encrypted === undefined) continue;
        let value: unknown = JSON.parse(decrypt(encrypted, key), BufferJSON.reviver);
        if (type === 'app-state-sync-key' && value !== null && typeof value === 'object') {
          value = proto.Message.AppStateSyncKeyData.fromObject(value);
        }
        result[id] = value as SignalDataTypeMap[T];
      }
      return result;
    },
    async set(data: SignalDataSet) {
      const writes = [];
      for (const [category, entries] of Object.entries(data)) {
        for (const [id, value] of Object.entries(entries)) {
          const rowId = `${category}-${id}`;
          writes.push(
            value === null || value === undefined
              ? prisma.authState.deleteMany({ where: { id: rowId } })
              : prisma.authState.upsert({
                  where: { id: rowId },
                  create: { id: rowId, value: serialize(value) },
                  update: { value: serialize(value) },
                }),
          );
        }
      }
      // One transaction per batch: Baileys expects a key update to land completely or not at all.
      if (writes.length > 0) await prisma.$transaction(writes);
    },
  };

  return {
    state: { creds, keys: makeCacheableSignalKeyStore(store, logger) },
    saveCreds: async () => {
      await prisma.authState.upsert({
        where: { id: CREDS_ID },
        create: { id: CREDS_ID, value: serialize(creds) },
        update: { value: serialize(creds) },
      });
    },
    clear: async () => {
      await prisma.authState.deleteMany();
    },
  };
}
