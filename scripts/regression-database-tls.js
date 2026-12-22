"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Client } = require("pg");
const { databasePoolConfig } = require("../database-connection");

test("database URLs require certificate and hostname verification", () => {
  for (const suffix of ["", "?sslmode=verify-full", "?ssl=true", "?ssl=1&sslmode=verify-full"]) {
    const config = databasePoolConfig(`postgresql://test:test@db.example.test/test${suffix}`);
    const client = new Client(config);
    assert.equal(client.connectionParameters.ssl.rejectUnauthorized, true);
    assert.equal(client.connectionParameters.ssl.checkServerIdentity, undefined);
  }
});

test("database URLs cannot override or weaken TLS verification", () => {
  for (const suffix of [
    "?sslmode=disable", "?sslmode=require", "?sslmode=verify-full&sslmode=disable",
    "?ssl=no-verify", "?ssl=0", "?sslmode=verify-full&uselibpqcompat=true",
    "?sslrootcert=ca.pem", "?sslcert=cert.pem", "?sslkey=key.pem"
  ]) {
    assert.throws(() => databasePoolConfig(`postgresql://test:test@db.example.test/test${suffix}`),
      /certificate and hostname verification/);
  }
});

test("invalid database URLs do not expose credentials in errors", () => {
  assert.throws(() => databasePoolConfig("not-a-url-with-test-password"),
    { message: "DATABASE_URL must be a valid PostgreSQL URL." });
  assert.deepEqual(databasePoolConfig(undefined), { connectionString: undefined, ssl: false });
});
