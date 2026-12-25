import { encodeBase64Url } from './base64url';
import {
  createInvite,
  inviteLink,
  isAllowedServer,
  parseInvite,
} from './invite';

const APP = 'https://app.example/';
const invite = createInvite('https://app.example/sync.php');

function linkOf(value: unknown): string {
  const json = new TextEncoder().encode(JSON.stringify(value));
  return `${APP}#join=${encodeBase64Url(Uint8Array.from(json))}`;
}

describe('invites', () => {
  it('go into a link and back, with text around it', () => {
    const link = inviteLink(APP, invite);
    expect(link.startsWith(`${APP}#join=`)).toBe(true);
    expect(parseInvite(link)).toEqual(invite);
    expect(parseInvite(`Here: ${link}.\n`)).toEqual(invite);
  });

  it('are refused when malformed', () => {
    const link = inviteLink(APP, invite);
    for (const text of [
      '',
      APP,
      `${APP}#join=`,
      `${APP}#join=abc`,
      link.slice(0, -5),
      linkOf(null),
      linkOf([]),
      linkOf({ ...invite, space: 'AAAA' }),
      linkOf({ ...invite, secret: invite.space }),
      linkOf({ ...invite, secret: undefined }),
      linkOf({ ...invite, server: 5 }),
      linkOf({ ...invite, server: 'http://app.example/sync.php' }),
    ]) {
      expect(parseInvite(text)).toBe(null);
    }
  });

  it('name only servers with https, or this computer', () => {
    expect(isAllowedServer('https://app.example/sync.php')).toBe(true);
    expect(isAllowedServer('http://localhost:8080/sync.php')).toBe(true);
    expect(isAllowedServer('http://127.0.0.1/sync.php')).toBe(true);
    for (const server of [
      'http://app.example/sync.php',
      'http://localhost.app.example/',
      'https://user:word@app.example/',
      'ftp://app.example/',
      'javascript:alert(1)',
      'app.example',
      '',
    ]) {
      expect(isAllowedServer(server)).toBe(false);
      expect(() => createInvite(server)).toThrow();
    }
  });
});
