/** The parts of better-sqlite3 (13.2.0) the desktop app uses to apply migrations and import a gateway. */
declare module 'better-sqlite3' {
  interface Statement {
    run(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
  }
  interface Options {
    /** Throw instead of creating an empty database when the file is missing. */
    fileMustExist?: boolean;
  }
  class Database {
    constructor(path: string, options?: Options);
    exec(sql: string): this;
    prepare(sql: string): Statement;
    /** Runs PRAGMA <source>: its rows, or with simple the first value of the first row. */
    pragma(source: string, options?: { simple?: boolean }): unknown;
    transaction<T extends (...args: never[]) => void>(fn: T): T;
    close(): void;
  }
  export = Database;
}
