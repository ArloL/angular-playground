const { writeFileSync } = require('fs');
const timestamp = new Date().toISOString();
writeFileSync(
  'src/environments/environment.production.ts',
  `export const environment = {
  buildTimestamp: '${timestamp}',
  /** Whether the site has sync.php beside the app. */
  sync: ${process.env.APEZZI_SYNC === 'true'},
};\n`
);
