import {
  decodeBase64Url,
  encodeBase64Url,
  isBase64UrlOf,
  randomBytes,
} from './base64url';

/** All a phone needs to join a space; whoever has it can read everything. */
export interface Invite {
  /** Address of sync.php. */
  readonly server: string;
  readonly space: string;
  readonly secret: string;
}

const MARKER = '#join=';

/** An invite to a new space, which its first push creates. */
export function createInvite(server: string): Invite {
  if (!isAllowedServer(server)) {
    throw new Error('the server must use https');
  }
  return {
    server,
    space: encodeBase64Url(randomBytes(16)),
    secret: encodeBase64Url(randomBytes(32)),
  };
}

/** `app` is the app's own address. What follows the # never reaches a server. */
export function inviteLink(
  app: string,
  { server, space, secret }: Invite,
): string {
  const json = JSON.stringify({ server, space, secret });
  const url = new URL(app);
  url.hash = MARKER + encodeBase64Url(new TextEncoder().encode(json));
  return url.href;
}

/** The invite in a link, or in pasted text around one; null if it is none. */
export function parseInvite(text: string): Invite | null {
  const code = /#join=([A-Za-z0-9_-]+)/.exec(text)?.[1];
  const bytes = decodeBase64Url(code);
  if (!bytes) {
    return null;
  }
  try {
    const { server, space, secret } = JSON.parse(
      new TextDecoder().decode(bytes),
    ) as Record<keyof Invite, unknown>;
    return isAllowedServer(server) &&
      isBase64UrlOf(16, space) &&
      isBase64UrlOf(32, secret)
      ? { server, space, secret }
      : null;
  } catch {
    return null;
  }
}

/** https only, except to this computer, for trying things out. */
export function isAllowedServer(server: unknown): server is string {
  if (typeof server !== 'string' || !URL.canParse(server)) {
    return false;
  }
  const { protocol, hostname, username, password } = new URL(server);
  const local = ['localhost', '127.0.0.1'].includes(hostname);
  return (
    // fetch refuses addresses with credentials.
    !username &&
    !password &&
    (protocol === 'https:' || (protocol === 'http:' && local))
  );
}
