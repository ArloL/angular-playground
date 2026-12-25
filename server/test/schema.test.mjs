import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { b64, rand, SCHEMA, start } from "./sync-server.mjs";

test("only the deploy's token creates the missing tables, and doing so again changes nothing", { timeout: 30_000 }, async (t) => {
  const deployToken = randomBytes(32);
  const server = await start({ schema: "", config: { schema: { hash: createHash("sha256").update(deployToken).digest("hex"), sql: SCHEMA } } });
  t.after(() => server.stop());
  const call = (token, init = {}, space = rand(16)) => fetch(`${server.url}?space=${space}`, { ...init, headers: { Authorization: `Bearer ${b64(token)}` } });
  const names = () => server.sql(`SELECT CONCAT(table_name, ".", index_name) FROM information_schema.statistics
    WHERE table_schema = DATABASE() GROUP BY table_name, index_name ORDER BY 1`).flat();

  const refused = await call(randomBytes(32));
  assert.equal(refused.status, 500);
  // no details of the database
  assert.deepEqual(await refused.json(), { error: "server" });
  assert.deepEqual(names(), []);

  assert.equal((await call(deployToken)).status, 200);
  assert.deepEqual(names(), ["records.PRIMARY", "records.records_by_version", "spaces.PRIMARY"]);

  const token = randomBytes(32), space = rand(16);
  await call(token, { method: "POST", body: JSON.stringify({ writes: [{ id: rand(16), base: 0, blob: rand(40) }] }) }, space);
  assert.equal((await call(deployToken)).status, 200);
  assert.equal((await (await call(token, {}, space)).json()).records.length, 1);
});
