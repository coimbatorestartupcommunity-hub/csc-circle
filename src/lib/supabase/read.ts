/**
 * Database reads that cannot hide a failure. Supabase answers a failed read with empty data and an error next to it. Whoever
 * looks at the data only sees "there is nothing", and then an active member is asked to claim a membership, or an event
 * disappears from the website. These helpers throw instead, so the page can say "please try again".
 */
type Answer = { data: unknown; error: { message: string } | null };
type DataOf<A> = A extends { error: null; data: infer D } ? D : never;

export class DatabaseReadError extends Error {
  constructor(message: string) {
    super(`The database could not be read: ${message}`);
    this.name = "DatabaseReadError";
  }
}

/** The data of an answer. Throws when the read failed. */
export async function read<A extends Answer>(query: PromiseLike<A>): Promise<DataOf<A>> {
  const { data, error } = await query;
  if (error) throw new DatabaseReadError(error.message);
  return data as DataOf<A>;
}

/** The number of rows, for a query with `{ count: "exact", head: true }`. */
export async function readCount(query: PromiseLike<{ count: number | null; error: { message: string } | null }>): Promise<number> {
  const { count, error } = await query;
  if (error || count === null) throw new DatabaseReadError(error?.message ?? "no count");
  return count;
}

/** Supabase returns at most this many rows for one read, whatever limit is asked for. */
const PAGE = 1000;

/** Every row of a list, read page by page. The query needs a fixed order, so that no row is missed between two pages. */
export async function readAll<Row>(page: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }>): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + PAGE - 1);
    if (error || !data) throw new DatabaseReadError(error?.message ?? "no rows");
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}
