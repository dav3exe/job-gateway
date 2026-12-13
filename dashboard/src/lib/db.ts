import { PrismaNeon } from '@prisma/adapter-neon';
import { Prisma, PrismaClient } from '@/generated/prisma/client';

/** Password hashes are left out of every query; sign-in asks for the hash by name. */
const OMIT = { user: { passwordHash: true } } satisfies Prisma.GlobalOmitConfig;

type Adapter = NonNullable<Prisma.PrismaClientOptions['adapter']>;

/** A client over any driver adapter: Neon in the app, plain Postgres in the tests. */
export function createDb(adapter: Adapter) {
  return new PrismaClient({ adapter, omit: OMIT });
}

export type Db = ReturnType<typeof createDb>;

/** Kept on globalThis so serverless warm starts and dev reloads reuse one client instead of opening more. */
const store = globalThis as typeof globalThis & { __jobGatewayDb?: Db };

/** The accounts database (Neon Postgres, AUTH_MODE=accounts), made on first use. */
export function db(connectionString: string): Db {
  store.__jobGatewayDb ??= createDb(new PrismaNeon({ connectionString }));
  return store.__jobGatewayDb;
}

/** A unique index refused the write (P2002): the record already exists. */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
