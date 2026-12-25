import { decodeBase64Url, encodeBase64Url } from './base64url';
import { SpaceKeys } from './space-keys';
import { newId } from './testing/fake-device';

// Made with node:crypto's hkdfSync and createCipheriv, not with WebCrypto.
const vector = {
  space: 'AAECAwQFBgcICQoLDA0ODw',
  secret: 'QEFCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFlaW1xdXl8',
  token: 'NCLmXw6pIvBk6JVTAYfsJ3wpVogmjYIy9NrJiSqoxIk',
  id: 'EBESExQVFhcYGRobHB0eHw',
  nonce: 'ICEiIyQlJicoKSor',
  text: '{"kind":"expense","format":1,"amount":1000,"note":"Käse"}',
  blob:
    'ICEiIyQlJicoKSordEPOBGVgzHV0hofjUgaDgV7r587oQnROGSP62cystucDusH0pB8l' +
    'Kfqkp1T5KZwIOH7sRT8j3tCA_II73E3341p9eJMdgUCaR-E',
};

async function rejects(promise: Promise<unknown>): Promise<boolean> {
  return promise.then(
    () => false,
    () => true,
  );
}

describe('SpaceKeys', () => {
  it('matches the fixed vector', async () => {
    const keys = await SpaceKeys.derive(vector.space, vector.secret);
    const nonce = decodeBase64Url(vector.nonce)!;
    expect(keys.token).toBe(vector.token);
    const blob = await keys.seal(vector.id, vector.text, nonce);
    expect(encodeBase64Url(blob)).toBe(vector.blob);
    expect(await keys.open(vector.id, blob)).toBe(vector.text);
  });

  it('uses a new nonce each time', async () => {
    const keys = await SpaceKeys.derive(vector.space, vector.secret);
    const first = await keys.seal(vector.id, vector.text);
    expect(await keys.seal(vector.id, vector.text)).not.toEqual(first);
  });

  it('opens a blob only as the record and space it was sealed for', async () => {
    const keys = await SpaceKeys.derive(vector.space, vector.secret);
    const other = await SpaceKeys.derive(newId(), vector.secret);
    const blob = decodeBase64Url(vector.blob)!;
    const damaged = blob.map((byte, index) => (index === 20 ? byte ^ 1 : byte));
    expect(await rejects(keys.open(newId(), blob))).toBe(true);
    expect(await rejects(other.open(vector.id, blob))).toBe(true);
    expect(await rejects(keys.open(vector.id, damaged))).toBe(true);
  });
});
