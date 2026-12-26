import { HttpTransport } from './http-transport';
import { createInvite } from './invite';

describe('HttpTransport', () => {
  it('asks past the service worker, which would put off storing the app', async () => {
    const urls: URL[] = [];
    const transport = new HttpTransport(
      createInvite('https://app.example/sync.php'),
      'token',
      new AbortController().signal,
      async (input) => {
        urls.push(new URL(String(input)));
        return Response.json({
          records: [],
          accepted: [],
          refused: [],
          cursor: 0,
          epoch: null,
        });
      },
    );
    await transport.pull(0);
    await transport.push([], null);
    expect(urls.map((url) => url.searchParams.has('ngsw-bypass'))).toEqual([
      true,
      true,
    ]);
  });
});
