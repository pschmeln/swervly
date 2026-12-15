import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

/**
 * Opens ADVISOR_SEED_DATABASE_URL after --confirm-host matches that URL's hostname.
 * Does not read DATABASE_URL, .env, or .env.local, and does not print the URL.
 */
export function confirmedSeedSql(): NeonQueryFunction<false, false> {
  const raw = process.env.ADVISOR_SEED_DATABASE_URL;
  if (!raw) {
    console.error("ADVISOR_SEED_DATABASE_URL is not set.");
    process.exit(1);
  }
  let hostname: string;
  try {
    hostname = new URL(raw).hostname;
  } catch {
    console.error("ADVISOR_SEED_DATABASE_URL is not a URL.");
    process.exit(1);
  }
  const index = process.argv.indexOf("--confirm-host");
  const given = index >= 0 ? process.argv[index + 1] : undefined;
  if (!given || given !== hostname) {
    console.error("Refusing to run: pass --confirm-host with the database host.");
    process.exit(1);
  }
  return neon(raw);
}

/** Drops connection strings before anything is printed. */
export function publicError(error: unknown): string {
  const message = error instanceof Error ? error.message : "The script failed.";
  if (/postgres(ql)?:\/\//i.test(message) || message.includes("@") || message.includes("ADVISOR_SEED")) {
    return "The script failed.";
  }
  return message;
}
