// In development sync.php seems to lie beside the app, as on the site.
const target = new URL(
  process.env.APEZZI_SYNC_SERVER ?? 'http://127.0.0.1:58999/sync.php',
);

export default {
  '/angular-playground/sync.php': {
    target: target.origin,
    rewrite: (path) =>
      path.replace('/angular-playground/sync.php', target.pathname),
  },
};
