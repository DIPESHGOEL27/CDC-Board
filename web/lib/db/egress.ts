// What the database sends back, measured where it arrives. Neon's free plan allows 5 GB of transfer a month; on
// 14 Nov 2026 the board ran out of it. Every result over LOG_OVER_BYTES is logged with its size and the start of its
// query; Vercel tags each log line with the page or route that made it, so an hour of logs shows where it goes.

const LOG_OVER_BYTES = 20_000;
const QUERY_PREVIEW = 90;

/** Rough wire size of a result: its rows as JSON (Postgres sends text values, so this is close). */
export function resultBytes(rows: unknown): number {
  if (!Array.isArray(rows) || !rows.length) return 0;
  try {
    return JSON.stringify(rows).length;
  } catch {
    return 0;
  }
}

export function logLargeResult(text: unknown, rows: unknown): void {
  const bytes = resultBytes(rows);
  if (bytes < LOG_OVER_BYTES) return;
  const query = typeof text === "string" ? text : ((text as { text?: string } | null)?.text ?? "");
  console.info(`[db-egress] ${Math.round(bytes / 1024)} KB, ${(rows as unknown[]).length} rows: ${query.replace(/\s+/g, " ").slice(0, QUERY_PREVIEW)}`);
}

type Queryable = { query: (...args: never[]) => Promise<{ rows: unknown }> };

/** Wraps a pool's query so large results are logged; the result passes through untouched. */
export function measureQueries<T extends Queryable>(pool: T): T {
  const query = pool.query.bind(pool) as (...args: unknown[]) => Promise<{ rows: unknown }>;
  (pool as unknown as { query: (...args: unknown[]) => Promise<{ rows: unknown }> }).query = async (...args: unknown[]) => {
    const result = await query(...args);
    logLargeResult(args[0], result?.rows);
    return result;
  };
  return pool;
}
