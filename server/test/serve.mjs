// sync.php on 127.0.0.1:58999, where proxy.conf.mjs looks for it, until it is stopped: npm run sync-server.
import { start } from "./sync-server.mjs";

const server = await start({ port: 58999 });
console.log(server.url);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => { server.stop(); process.exit(); });
}
setInterval(() => undefined, 60_000);
