/**
 * A small stand-in for the Supabase client: tables are plain arrays, and the usual filters work on them. It is used where
 * a test is about our own logic. Database rules are tested on a real engine (see database.ts).
 */
export type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;
type Result = { data: unknown; error: { code?: string; message: string } | null; count?: number };

interface Options {
  /** Unique columns per table. A second row with the same value is refused like in Postgres. */
  unique?: Record<string, string>;
  rpc?: Record<string, (args: Record<string, unknown>) => unknown>;
  /** What the database fills in by itself in a new row. */
  defaults?: Record<string, () => Row>;
  /** Tables that answer with an error, to test what happens then. */
  failing?: Set<string>;
}

const text = (value: unknown) => (value === null || value === undefined ? null : String(value));
const list = (value: string) => value.replace(/^\(|\)$/g, "").split(",").map((item) => item.trim().replace(/^"|"$/g, ""));

class Query implements PromiseLike<Result> {
  private filters: ((row: Row) => boolean)[] = [];
  private mode: "select" | "insert" | "update" | "delete" = "select";
  private payload: Row | Row[] = {};
  private one: "single" | "maybe" | null = null;
  private max = Infinity;
  private first = 0;
  private sorting: { column: string; ascending: boolean } | null = null;
  private counting = false;
  private returning = false;

  constructor(private tables: Tables, private table: string, private options: Options) {}

  select(_columns?: string, options?: { count?: string; head?: boolean }) { this.counting = Boolean(options?.count); this.returning = true; return this; }
  insert(payload: Row | Row[]) { this.mode = "insert"; this.payload = payload; return this; }
  /** Changes the row with the same key, or adds it. */
  upsert(payload: Row, options: { onConflict: string }) {
    const known = (this.tables[this.table] ??= []).find((row) => row[options.onConflict] === payload[options.onConflict]);
    return known ? this.update(payload).eq(options.onConflict, payload[options.onConflict]) : this.insert(payload);
  }
  update(payload: Row) { this.mode = "update"; this.payload = payload; return this; }
  delete() { this.mode = "delete"; return this; }
  private where(test: (row: Row) => boolean) { this.filters.push(test); return this; }
  eq(column: string, value: unknown) { return this.where((row) => text(row[column]) === text(value)); }
  neq(column: string, value: unknown) { return this.where((row) => text(row[column]) !== text(value)); }
  is(column: string, value: null) { return this.where((row) => (row[column] ?? null) === value); }
  in(column: string, values: readonly unknown[]) { return this.where((row) => values.map(text).includes(text(row[column]))); }
  gt(column: string, value: string) { return this.where((row) => String(row[column]) > value); }
  gte(column: string, value: string) { return this.where((row) => String(row[column]) >= value); }
  lte(column: string, value: string) { return this.where((row) => row[column] != null && String(row[column]) <= value); }
  lt(column: string, value: string) { return this.where((row) => String(row[column]) < value); }
  ilike(column: string, pattern: string) { const part = pattern.replace(/^%|%$/g, "").toLowerCase(); return this.where((row) => String(row[column] ?? "").toLowerCase().includes(part)); }
  contains(column: string, values: readonly unknown[]) { return this.where((row) => values.every((value) => (row[column] as unknown[] | null)?.includes(value))); }
  not(column: string, operator: string, value: unknown) {
    if (operator === "in") return this.where((row) => !list(String(value)).includes(String(row[column])));
    if (operator === "is") return this.where((row) => (row[column] ?? null) !== value);
    throw new Error(`fake database: not ${operator}`);
  }
  /** "user_id.eq.1,source_email.eq."a@b.c",paid_registration_id.in.(1,2)" */
  or(expression: string) {
    const parts = expression.match(/[a-z_]+\.(?:eq|in|is)\.(?:"[^"]*"|\([^)]*\)|[^,]+)/g) ?? [];
    const tests = parts.map((part) => {
      const [, column, operator, value] = part.match(/^([a-z_]+)\.(eq|in|is)\.(.*)$/)!;
      return (row: Row) => (operator === "in" ? list(value).includes(String(row[column])) : text(row[column]) === (value === "null" ? null : value.replace(/^"|"$/g, "")));
    });
    return this.where((row) => tests.some((test) => test(row)));
  }
  order(column: string, options?: { ascending?: boolean }) { this.sorting ??= { column, ascending: options?.ascending !== false }; return this; }
  limit(count: number) { this.max = count; return this; }
  range(from: number, to: number) { this.first = from; this.max = to - from + 1; return this; }
  single() { this.one = "single"; return this; }
  maybeSingle() { this.one = "maybe"; return this; }

  private run(): Result {
    if (this.options.failing?.has(this.table)) return { data: null, error: { message: `${this.table} is out of reach` } };
    const rows = (this.tables[this.table] ??= []);
    if (this.mode === "insert") {
      const added: Row[] = [];
      for (const payload of Array.isArray(this.payload) ? this.payload : [this.payload]) {
        const unique = this.options.unique?.[this.table];
        if (unique && rows.some((row) => row[unique] === payload[unique])) return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
        const row = { id: `${this.table}-${rows.length + 1}`, created_at: new Date().toISOString(), ...this.options.defaults?.[this.table]?.(), ...payload };
        rows.push(row);
        added.push(row);
      }
      return { data: this.one ? added[0] : this.returning ? added : null, error: null };
    }
    let found = rows.filter((row) => this.filters.every((test) => test(row)));
    if (this.mode === "delete") {
      this.tables[this.table] = rows.filter((row) => !found.includes(row));
      return { data: !this.returning ? null : this.one ? (found[0] ?? null) : found, error: null };
    }
    if (this.mode === "update") {
      for (const row of found) Object.assign(row, this.payload);
      return { data: this.one ? (found[0] ?? null) : found, error: null };
    }
    const count = found.length;
    if (this.sorting) {
      const { column, ascending } = this.sorting;
      found = [...found].sort((a, b) => String(a[column] ?? "").localeCompare(String(b[column] ?? "")) * (ascending ? 1 : -1));
    }
    found = found.slice(this.first, this.first + this.max).map((row) => ({ ...row }));
    if (!this.one) return { data: this.counting ? null : found, error: null, count: this.counting ? count : undefined };
    if (found.length > 1) return { data: null, error: { code: "PGRST116", message: "more than one row" } };
    if (!found.length && this.one === "single") return { data: null, error: { code: "PGRST116", message: "no row" } };
    return { data: found[0] ?? null, error: null };
  }
  then<A = Result, B = never>(done?: ((value: Result) => A | PromiseLike<A>) | null, failed?: ((reason: unknown) => B | PromiseLike<B>) | null): Promise<A | B> {
    return Promise.resolve().then(() => this.run()).then(done, failed);
  }
}

 
export function fakeAdmin(tables: Tables, options: Options = {}): any {
  return {
    from: (table: string) => new Query(tables, table, options),
    rpc: async (name: string, args: Record<string, unknown>) => {
      const handler = options.rpc?.[name];
      if (!handler) return { data: null, error: { message: `fake database: no function ${name}` } };
      try {
        return { data: await handler(args), error: null };
      } catch (error) {
        return { data: null, error: { message: error instanceof Error ? error.message : String(error) } };
      }
    },
  };
}
