// sync.php on PHP's built-in server with a MySQL database of its own, for the tests; server/with-mysql.sh names the MySQL.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const { APEZZI_TEST_DSN: dsn, APEZZI_TEST_USER: user = "", APEZZI_TEST_PASSWORD: password = "" } = process.env;

export const SCHEMA = readFileSync(join(root, "schema.sql"), "utf8");
export const b64 = (bytes) => Buffer.from(bytes).toString("base64url");
export const rand = (n) => b64(randomBytes(n));

const freePort = () => new Promise((resolve) => {
  const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

/** Runs `sql`, its statements split at ";", and returns the last one's rows. */
function run(dsn, sql) {
  const out = execFileSync("php", ["-r", `
    $in = json_decode(stream_get_contents(STDIN), true);
    $db = new PDO($in["dsn"], $in["user"], $in["password"], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    foreach (array_filter(array_map("trim", explode(";", $in["sql"]))) as $q) $st = $db->query($q);
    echo json_encode($st->columnCount() ? $st->fetchAll(PDO::FETCH_NUM) : []);`], { encoding: "utf8", input: JSON.stringify({ dsn, user, password, sql }) });
  return JSON.parse(out);
}

/** Starts the server on a fresh database with the tables `schema` makes; `config` adds to config.php. */
export async function start({ schema = SCHEMA, config = {}, port = undefined } = {}) {
  if (!dsn) throw new Error("run by server/with-mysql.sh");
  const name = `apezzi_test_${randomBytes(6).toString("hex")}`, own = `${dsn};dbname=${name};charset=utf8mb4`;
  run(dsn, `CREATE DATABASE ${name}`);
  if (schema) run(own, schema);
  const dir = mkdtempSync(join(tmpdir(), "apezzi-server-")), file = join(dir, "config.php");
  port ??= await freePort();
  const details = Buffer.from(JSON.stringify({ dsn: own, user, password, ...config })).toString("base64");
  writeFileSync(file, `<?php return json_decode(base64_decode('${details}'), true);`);
  let log = "";
  // several workers, as the web server runs requests side by side; a low memory limit, so that what inflates unchecked fails
  const php = spawn("php", ["-d", "memory_limit=64M", "-S", `127.0.0.1:${port}`, "-t", root],
    { env: { ...process.env, APEZZI_CONFIG: file, PHP_CLI_SERVER_WORKERS: "4" }, stdio: ["ignore", "ignore", "pipe"], detached: true });
  php.stderr.on("data", (d) => { log += d; });
  const url = `http://127.0.0.1:${port}/sync.php`;
  for (let i = 0; !(await fetch(url).then(() => true, () => false)); i++) {
    if (i > 100 || php.exitCode !== null) throw new Error(`php did not start:\n${log}`);
    await new Promise((r) => setTimeout(r, 50));
  }
  return {
    url,
    sql: (sql) => run(own, sql),
    /** What PHP logged. */
    log: () => log,
    stop() {
      // the workers too
      process.kill(-php.pid);
      rmSync(dir, { recursive: true, force: true });
      run(dsn, `DROP DATABASE ${name}`);
    },
  };
}
