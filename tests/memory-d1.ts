import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * D1 for tests: the real migrations on
 * Node's built-in SQLite (D1 is SQLite) through a minimal D1-shaped adapter.
 */
type Value = string | number | null;

class Statement {
  private readonly db: DatabaseSync;
  private readonly sql: string;
  private readonly params: Value[];
  constructor(db: DatabaseSync, sql: string, params: Value[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params: Value[]) {
    return new Statement(this.db, this.sql, params);
  }
  async all<Row>() {
    return { results: this.rows() as Row[] };
  }
  async first<Row>() {
    return (this.rows()[0] ?? null) as Row | null;
  }
  async run() {
    this.rows();
    return { success: true };
  }
  rows(): unknown[] {
    // D1 binds numbered "?N" positionally; node:sqlite treats them as names.
    const ordered: Value[] = [];
    const sql = this.sql.replace(/\?(\d+)/g, (_, index: string) => {
      ordered.push(this.params[Number(index) - 1] ?? null);
      return "?";
    });
    return this.db.prepare(sql).all(...(ordered.length ? ordered : this.params)).map((row) => ({ ...row }));
  }
}

export function memoryD1(): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const folder = path.join(import.meta.dirname, "..", "migrations");
  for (const file of readdirSync(folder).sort()) db.exec(readFileSync(path.join(folder, file), "utf8"));
  return {
    prepare: (sql: string) => new Statement(db, sql),
    batch: async (statements: Statement[]) => {
      db.exec("BEGIN");
      try {
        const results = statements.map((statement) => ({ results: statement.rows() }));
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as D1Database;
}
