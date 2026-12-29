export const dataArchitecture = {
  primary: {
    provider: "turso",
    configured: () => Boolean(process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN),
  },
  cache: {
    provider: "upstash-redis",
    configured: () => Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
  },
  backup: { provider: "upstash-blob", configured: () => Boolean(process.env.UPSTASH_BLOB_TOKEN) },
} as const;
export function architectureStatus() {
  return Object.fromEntries(
    Object.entries(dataArchitecture).map(([k, v]) => [k, { provider: v.provider, configured: v.configured() }]),
  );
}
