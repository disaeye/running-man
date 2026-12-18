import { decryptSecret } from "./crypto.js";
import { PROVIDER_SECRET_SQL } from "./models-sql.js";
import type { QueryExecutor } from "./pg.js";
import { StoreNotFoundError, type ModelCapability, type ProviderProtocol } from "./types.js";
import type { ProviderModelEntry } from "./model-types.js";

interface ProviderSecretRow {
  id: string;
  name: string;
  protocol: ProviderProtocol;
  base_url: string;
  encrypted_api_key: string;
  capabilities: ReadonlyArray<ModelCapability>;
  models: ReadonlyArray<ProviderModelEntry>;
}

export async function getProviderWithSecret(
  db: QueryExecutor,
  secretsKey: string,
  providerId: string,
): Promise<{
  readonly id: string;
  readonly name: string;
  readonly protocol: ProviderProtocol;
  readonly base_url: string;
  readonly api_key: string;
  readonly capabilities: ReadonlyArray<ModelCapability>;
  readonly models: ReadonlyArray<ProviderModelEntry>;
}> {
  const res = await db.query<ProviderSecretRow>(PROVIDER_SECRET_SQL, [providerId]);
  const row = res.rows[0];
  if (!row) {
    throw new StoreNotFoundError(`Provider ${providerId} not found`);
  }
  return {
    id: row.id, name: row.name, protocol: row.protocol, base_url: row.base_url,
    api_key: decryptSecret(row.encrypted_api_key, secretsKey), capabilities: row.capabilities, models: row.models,
  };
}
