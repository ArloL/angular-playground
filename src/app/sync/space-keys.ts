import {
  Bytes,
  decodeBase64Url,
  encodeBase64Url,
  randomBytes,
} from './base64url';

const NONCE_LENGTH = 12;

/** Encrypts the records of one space, and proves membership to the server. */
export class SpaceKeys {
  private constructor(
    private readonly space: Bytes,
    private readonly key: CryptoKey,
    /** What the server is shown, as base64url; it opens no record. */
    public readonly token: string,
  ) {}

  /** `space` and `secret` as an invite has them, in base64url. */
  public static async derive(
    space: string,
    secret: string,
  ): Promise<SpaceKeys> {
    const material = await crypto.subtle.importKey(
      'raw',
      bytesOf(secret),
      'HKDF',
      false,
      ['deriveKey', 'deriveBits'],
    );
    const hkdf = (info: string) => ({
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(),
      info: utf8(info),
    });
    const key = await crypto.subtle.deriveKey(
      hkdf('apezzi key'),
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
    const token = await crypto.subtle.deriveBits(
      hkdf('apezzi token'),
      material,
      256,
    );
    return new SpaceKeys(
      bytesOf(space),
      key,
      encodeBase64Url(new Uint8Array(token)),
    );
  }

  /** Nonce, ciphertext and tag. Only tests pass a nonce: reuse breaks GCM. */
  public async seal(
    id: string,
    text: string,
    nonce = randomBytes(NONCE_LENGTH),
  ): Promise<Bytes> {
    const sealed = await crypto.subtle.encrypt(
      this.algorithm(id, nonce),
      this.key,
      utf8(text),
    );
    return concat(nonce, new Uint8Array(sealed));
  }

  /** Rejects a blob that is damaged or belongs to another record or space. */
  public async open(id: string, blob: Bytes): Promise<string> {
    const text = await crypto.subtle.decrypt(
      this.algorithm(id, blob.slice(0, NONCE_LENGTH)),
      this.key,
      blob.slice(NONCE_LENGTH),
    );
    return new TextDecoder().decode(text);
  }

  private algorithm(id: string, iv: Bytes): AesGcmParams {
    return {
      name: 'AES-GCM',
      iv,
      additionalData: concat(this.space, bytesOf(id)),
    };
  }
}

function utf8(text: string): Bytes {
  return Uint8Array.from(new TextEncoder().encode(text));
}

function concat(a: Bytes, b: Bytes): Bytes {
  return Uint8Array.from([...a, ...b]);
}

function bytesOf(text: string): Bytes {
  const bytes = decodeBase64Url(text);
  if (!bytes) {
    throw new Error('not base64url');
  }
  return bytes;
}
