import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

/**
 * Read-only Neon client for advisor tools (P7). It uses ADVISOR_READONLY_DATABASE_URL and never
 * DATABASE_URL. Statements that are not reads are refused before they are sent.
 */

export type AdvisorDb = NeonHttpDatabase<typeof schema>;

export class AdvisorReadonlyUnavailableError extends Error {
  readonly code = "unavailable" as const;

  constructor() {
    super("Advisor tools are unavailable.");
    this.name = "AdvisorReadonlyUnavailableError";
  }
}

export class AdvisorReadonlyWriteError extends Error {
  readonly code = "readonly_write" as const;

  constructor() {
    super("The advisor read-only database cannot be written.");
    this.name = "AdvisorReadonlyWriteError";
  }
}

const WRITE_STATEMENT = /^\s*(insert|update|delete|alter|drop|truncate|grant|revoke|create|comment|copy|vacuum|reindex|merge|call)\b/i;

/** Rejects a write before it reaches the read-only role. Selects pass. */
export function assertAdvisorReadQuery(query: string): void {
  if (WRITE_STATEMENT.test(query)) throw new AdvisorReadonlyWriteError();
}

type SqlClient = NeonQueryFunction<false, false>;

function guardClient(client: SqlClient): SqlClient {
  const guarded = ((strings: TemplateStringsArray, ...params: unknown[]) => {
    assertAdvisorReadQuery(strings.join(" "));
    return client(strings, ...(params as []));
  }) as SqlClient;
  guarded.query = ((query: string, params?: unknown[], ...rest: unknown[]) => {
    if (typeof query === "string") assertAdvisorReadQuery(query);
    return client.query(query, params, ...(rest as []));
  }) as SqlClient["query"];
  guarded.transaction = client.transaction.bind(client);
  guarded.unsafe = ((raw: string) => {
    assertAdvisorReadQuery(raw);
    return client.unsafe(raw);
  }) as SqlClient["unsafe"];
  return guarded;
}

let cached: { url: string; db: AdvisorDb } | undefined;

/** The read-only database, or an unavailable error when its URL is not set. Never reads DATABASE_URL. */
export function advisorReadonlyDb(): AdvisorDb {
  const url = process.env.ADVISOR_READONLY_DATABASE_URL;
  if (!url) throw new AdvisorReadonlyUnavailableError();
  if (cached?.url === url) return cached.db;
  const database = drizzle({ client: guardClient(neon(url)), schema });
  cached = { url, db: database };
  return database;
}
