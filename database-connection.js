"use strict";

function databasePoolConfig(databaseUrl) {
  if (!databaseUrl) return { connectionString: databaseUrl, ssl: false };

  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL.");
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL.");
  }

  const sslModes = url.searchParams.getAll("sslmode");
  const sslValues = url.searchParams.getAll("ssl");
  if (sslModes.some((mode) => mode !== "verify-full") ||
      sslValues.some((value) => !["true", "1"].includes(value)) ||
      ["sslcert", "sslkey", "sslrootcert", "uselibpqcompat"].some((key) => url.searchParams.has(key))) {
    throw new Error("DATABASE_URL must use certificate and hostname verification without SSL override parameters.");
  }

  url.searchParams.delete("sslmode");
  url.searchParams.delete("ssl");
  return { connectionString: url.toString(), ssl: { rejectUnauthorized: true } };
}

module.exports = { databasePoolConfig };
