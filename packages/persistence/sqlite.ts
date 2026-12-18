import { backup, DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { createTableRelationsHelpers, extractTablesRelationalConfig } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { BetterSQLiteSession } from 'drizzle-orm/better-sqlite3/session';
import { BaseSQLiteDatabase, SQLiteSyncDialect } from 'drizzle-orm/sqlite-core';

type Params = SQLInputValue[];

class Statement {
  private reader: StatementSync | undefined;
  private writer: StatementSync | undefined;
  private arrays: StatementSync | undefined;
  private bigInts = false;
  constructor(
    private readonly db: DatabaseSync,
    private readonly source: string,
  ) {}
  private rows() {
    if (!this.reader) {
      this.reader = this.db.prepare(this.source);
      this.reader.setReadBigInts(this.bigInts);
    }
    return this.reader;
  }
  // Node throws on a row id past 2^53 unless it reads bigints; better-sqlite3 returns a number.
  run(...params: Params) {
    if (!this.writer) {
      this.writer = this.db.prepare(this.source);
      this.writer.setReadBigInts(true);
    }
    const { changes, lastInsertRowid } = this.writer.run(...params);
    return {
      changes: Number(changes),
      lastInsertRowid: this.bigInts ? BigInt(lastInsertRowid) : Number(lastInsertRowid),
    };
  }
  get(...params: Params) {
    return this.rows().get(...params);
  }
  all(...params: Params) {
    return this.rows().all(...params);
  }
  safeIntegers() {
    this.bigInts = true;
    this.reader?.setReadBigInts(true);
    return this;
  }
  raw() {
    if (!this.arrays) {
      this.arrays = this.db.prepare(this.source);
      this.arrays.setReturnArrays(true);
    }
    return this.arrays;
  }
}

/** The part of better-sqlite3's API that Tandem and drizzle use, on Node's built-in SQLite. */
export class Sqlite {
  private readonly db: DatabaseSync;
  private depth = 0;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
  }
  prepare(source: string) {
    return new Statement(this.db, source);
  }
  exec(source: string) {
    this.db.exec(source);
  }
  pragma(source: string, options?: { simple?: boolean }) {
    const rows = this.db.prepare(`PRAGMA ${source}`).all();
    return options?.simple ? Object.values(rows[0] ?? {})[0] : rows;
  }
  /** Like better-sqlite3: the outermost call is a transaction, nested calls are savepoints. */
  transaction<A extends unknown[], T>(work: (...args: A) => T) {
    return (...args: A): T => {
      const savepoint = this.depth > 0 ? `tandem_${this.depth}` : null;
      this.db.exec(savepoint ? `SAVEPOINT ${savepoint}` : 'BEGIN');
      this.depth++;
      let result: T;
      try {
        result = work(...args);
      } catch (error) {
        this.depth--;
        this.db.exec(savepoint ? `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}` : 'ROLLBACK');
        throw error;
      }
      this.depth--;
      try {
        this.db.exec(savepoint ? `RELEASE ${savepoint}` : 'COMMIT');
      } catch (error) {
        if (!savepoint && this.db.isTransaction) this.db.exec('ROLLBACK');
        throw error;
      }
      return result;
    };
  }
  backup(path: string) {
    return backup(this.db, path);
  }
  close() {
    this.db.close();
  }
}

/** drizzle's better-sqlite3 driver, minus its import of better-sqlite3 itself. */
export function drizzleOn<S extends Record<string, unknown>>(client: Sqlite, schema: S) {
  const dialect = new SQLiteSyncDialect();
  const tables = extractTablesRelationalConfig(schema, createTableRelationsHelpers);
  const relational = {
    fullSchema: schema,
    schema: tables.tables,
    tableNamesMap: tables.tableNamesMap,
  };
  const session = new BetterSQLiteSession(
    client as unknown as ConstructorParameters<typeof BetterSQLiteSession>[0],
    dialect,
    relational,
  );
  return new BaseSQLiteDatabase('sync', dialect, session, relational) as BetterSQLite3Database<S>;
}
