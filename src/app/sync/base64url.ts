export type Bytes = Uint8Array<ArrayBuffer>;

/** Unpadded base64url, as ids, keys and blobs travel. */
export function encodeBase64Url(bytes: Bytes): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

/**
 * Null for anything `encodeBase64Url` would not have written: an id with a
 * second spelling would come back from the server as another record.
 */
export function decodeBase64Url(text: unknown): Bytes | null {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) {
    return null;
  }
  try {
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return encodeBase64Url(bytes) === text ? bytes : null;
  } catch {
    return null;
  }
}

export function isBase64UrlOf(length: number, text: unknown): text is string {
  return decodeBase64Url(text)?.length === length;
}

export function randomBytes(length: number): Bytes {
  return crypto.getRandomValues(new Uint8Array(length));
}
