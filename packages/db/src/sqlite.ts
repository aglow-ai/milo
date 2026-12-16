import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export class SqliteClient {
  public readonly raw: DatabaseSync;
  private savepointDepth = 0;

  constructor(public readonly dbPath: string) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.raw = new DatabaseSync(dbPath);
    if (dbPath !== ':memory:') {
      this.raw.exec('PRAGMA journal_mode = WAL;');
    }
    this.raw.exec('PRAGMA foreign_keys = ON;');
    this.raw.exec('PRAGMA busy_timeout = 5000;');
  }

  exec(sql: string): void {
    this.raw.exec(sql);
  }

  prepare(sql: string) {
    return this.raw.prepare(sql);
  }

  transaction<T>(fn: () => T): T {
    const depth = this.savepointDepth;
    this.savepointDepth++;
    if (depth === 0) {
      this.raw.exec('BEGIN IMMEDIATE');
    } else {
      this.raw.exec(`SAVEPOINT sp_${depth}`);
    }
    try {
      const result = fn();
      if (depth === 0) {
        this.raw.exec('COMMIT');
      } else {
        this.raw.exec(`RELEASE SAVEPOINT sp_${depth}`);
      }
      return result;
    } catch (err) {
      if (depth === 0) {
        this.raw.exec('ROLLBACK');
      } else {
        this.raw.exec(`ROLLBACK TO SAVEPOINT sp_${depth}`);
        this.raw.exec(`RELEASE SAVEPOINT sp_${depth}`);
      }
      throw err;
    } finally {
      this.savepointDepth--;
    }
  }

  close(): void {
    this.raw.close();
  }
}
