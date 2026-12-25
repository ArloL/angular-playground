import { decodeBase64Url, encodeBase64Url, isBase64UrlOf } from './base64url';

describe('base64url', () => {
  it('goes there and back at every length', () => {
    for (let length = 0; length < 5; length++) {
      const bytes = new Uint8Array(length).fill(255);
      expect(decodeBase64Url(encodeBase64Url(bytes))).toEqual(bytes);
    }
  });

  it('refuses what is not base64url, and second spellings', () => {
    for (const text of ['a+b/', 'QQ==', 'A', 'QR', 'QUJD\n', null, 5]) {
      expect(decodeBase64Url(text)).toBe(null);
    }
    expect(isBase64UrlOf(1, 'QQ')).toBe(true);
    expect(isBase64UrlOf(2, 'QQ')).toBe(false);
  });
});
