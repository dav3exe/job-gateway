import { PrismaNeon } from '@prisma/adapter-neon';
import { Prisma, PrismaClient } from '@/generated/prisma/client';

type Adapter = NonNullable<Prisma.PrismaClientOptions['adapter']>;

/** A client over any driver adapter: Neon in the app, plain Postgres in the tests. */
export function createDb(adapter: Adapter) {
  return new PrismaClient({ adapter });
}

export type Db = ReturnType<typeof createDb>;
/** The database, or a transaction in it. */
export type DbClient = Db | Prisma.TransactionClient;

/** All of it or none of it, also when the caller is in a transaction already. */
export function inTransaction<T>(db: DbClient, work: (tx: DbClient) => Promise<T>): Promise<T> {
  return '$connect' in db ? db.$transaction(work) : work(db);
}

/** Kept on globalThis so serverless warm starts and dev reloads reuse one client instead of opening more. */
const store = globalThis as typeof globalThis & { __jobGatewayDb?: Db };

/** The accounts database (Neon Postgres, AUTH_MODE=accounts), made on first use. */
export function db(connectionString: string): Db {
  store.__jobGatewayDb ??= createDb(new PrismaNeon({ connectionString }));
  return store.__jobGatewayDb;
}

/** A foreign key refused the write (P2003): the record it belongs to does not exist. */
export function isMissingOwner(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003';
}

/** A unique index refused the write (P2002): the record already exists. */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
