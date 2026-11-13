import { Pool } from "@neondatabase/serverless";
import { attachDatabasePool } from "@vercel/functions";
import { drizzle } from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { measureQueries } from "./egress";
import * as schema from "./schema";

/** Works for both the Neon pool (production) and PGlite (tests). */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

let db: Db | null = null;

/** Lazy so that `next build` doesn't need DATABASE_URL. */
export function getDb(): Db {
  if (db) return db;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const pool = measureQueries(new Pool({ connectionString: url }));
  attachDatabasePool(pool);
  db = drizzle({ client: pool, schema }) as unknown as Db;
  return db;
}

/** Test hook: route getDb() to a PGlite database. */
export function setDbForTests(testDb: Db | null): void {
  db = testDb;
}
