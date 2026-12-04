import dns from "node:dns";
import postgres from "postgres";

// Ensure Neon hostnames can resolve reliably even if local ISP DNS refuses or blocks neon.tech subdomains
if (typeof process !== "undefined" && typeof dns !== "undefined" && typeof dns.lookup === "function") {
  const resolver = new dns.Resolver();
  resolver.setServers(["8.8.8.8", "1.1.1.1"]);
  const origLookup = dns.lookup.bind(dns);

  // @ts-ignore
  dns.lookup = (hostname: string, opts: any, cb: any) => {
    if (typeof opts === "function") {
      cb = opts;
      opts = {};
    }
    origLookup(hostname, opts, (err: any, address: any, family: any) => {
      if (err && typeof hostname === "string" && hostname.includes("neon.tech")) {
        resolver.resolve4(hostname, (resErr, addrs) => {
          if (!resErr && addrs && addrs.length > 0) {
            if (opts && opts.all) {
              cb(null, addrs.map((a) => ({ address: a, family: 4 })));
            } else {
              cb(null, addrs[0], 4);
            }
          } else {
            cb(err, address, family);
          }
        });
      } else {
        cb(err, address, family);
      }
    });
  };
}

let _sql: postgres.Sql | undefined;

/**
 * Returns the singleton PostgreSQL client instance connected to Neon.
 * Connection pooling is configured with automatic SSL enforcement.
 */
export function getPostgresClient(): postgres.Sql {
  if (_sql) return _sql;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "Missing DATABASE_URL environment variable for Neon PostgreSQL driver. " +
        "Please set DATABASE_URL in your environment or set DATA_REPOSITORY_DRIVER=supabase.",
    );
  }

  _sql = postgres(connectionString, {
    ssl: connectionString.includes("localhost") ? false : "require",
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });

  return _sql;
}

export type DbClient = postgres.Sql | postgres.TransactionSql;

export const getDb = getPostgresClient;

/**
 * Executes a callback within an isolated PostgreSQL transaction.
 */
export async function withTransaction<T>(callback: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = getPostgresClient();
  return (sql.begin as unknown as (cb: (tx: postgres.Sql) => Promise<T>) => Promise<T>)(callback);
}

