import pg from "pg";

export type QueryResultRow = pg.QueryResultRow;

export interface QueryExecutor {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: ReadonlyArray<unknown>,
  ): Promise<pg.QueryResult<R>>;
}

export const CONFIG_NOTIFY_CHANNEL = "agent_config_changed";
export const STEERING_NOTIFY_CHANNEL = "agent_steering";

export function createAgentPool(connectionString: string): pg.Pool {
  return new pg.Pool({
    connectionString,
    max: 12,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}

export async function withTransaction<T>(
  pool: pg.Pool,
  work: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function notifyConfigChanged(db: QueryExecutor, reason: string): Promise<void> {
  await db.query("SELECT pg_notify($1, $2)", [CONFIG_NOTIFY_CHANNEL, reason]);
}

export async function notifySteering(db: QueryExecutor, payload: string): Promise<void> {
  await db.query("SELECT pg_notify($1, $2)", [STEERING_NOTIFY_CHANNEL, payload]);
}

async function subscribePgChannel(
  connectionString: string,
  channel: string,
  onChange: (payload: string) => void,
): Promise<() => Promise<void>> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  client.on("notification", (msg) => {
    if (msg.channel === channel) onChange(msg.payload ?? "");
  });
  await client.query(`LISTEN ${channel}`);
  return async () => {
    await client.end();
  };
}

export function subscribeConfigChanged(
  connectionString: string,
  onChange: (payload: string) => void,
): Promise<() => Promise<void>> {
  return subscribePgChannel(connectionString, CONFIG_NOTIFY_CHANNEL, onChange);
}

export function subscribeSteering(
  connectionString: string,
  onChange: (payload: string) => void,
): Promise<() => Promise<void>> {
  return subscribePgChannel(connectionString, STEERING_NOTIFY_CHANNEL, onChange);
}
