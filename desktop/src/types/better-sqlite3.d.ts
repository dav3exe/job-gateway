/** The parts of better-sqlite3 (13.2.0) the desktop app uses to apply migrations. */
declare module 'better-sqlite3' {
  interface Statement {
    run(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
  }
  class Database {
    constructor(path: string);
    exec(sql: string): this;
    prepare(sql: string): Statement;
    transaction<T extends (...args: never[]) => void>(fn: T): T;
    close(): void;
  }
  export = Database;
}
