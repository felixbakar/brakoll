import { fromBase64, toBase64 } from '../core/backup.ts';

/**
 * Face ID, Touch ID or the fingerprint reader instead of typing the code. The phone keeps the
 * key and does the checking. The app only hears yes or no, and nothing is sent anywhere.
 */
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export async function hasFace(): Promise<boolean> {
  try { return typeof PublicKeyCredential === 'function' && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; }
}

/** True while the phone shows its own sheet, which can look like leaving the app. */
let asking = false, calm = 0;
export const isAsking = () => asking;
export const justAsked = () => asking || Date.now() < calm;
async function ask<T>(fn: () => Promise<T>): Promise<T> { asking = true; try { return await fn(); } finally { asking = false; calm = Date.now() + 800; } }

/** Returns the id of the new key, or null when the user changed their mind. */
export const addFace = () => ask(async () => {
  try {
    const made = await navigator.credentials.create({ publicKey: {
      challenge: random(32), rp: { name: 'Bra koll' }, user: { id: random(16), name: 'Bra koll', displayName: 'Bra koll' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, attestation: 'none', timeout: 60_000,
    } }) as PublicKeyCredential | null;
    return made ? toBase64(new Uint8Array(made.rawId)) : null;
  } catch { return null; }
});

export const checkFace = (id: string) => ask(async () => {
  try {
    const challenge = random(32);
    const got = await navigator.credentials.get({ publicKey: { challenge, allowCredentials: [{ type: 'public-key', id: fromBase64(id), transports: ['internal'] }], userVerification: 'required', timeout: 60_000 } }) as PublicKeyCredential | null;
    if (!got) return false;
    const r = got.response as AuthenticatorAssertionResponse, flags = new Uint8Array(r.authenticatorData)[32];
    const said = (JSON.parse(new TextDecoder().decode(r.clientDataJSON)) as { challenge: string }).challenge, mine = toBase64(challenge).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    // Bit 1: someone was there. Bit 4: the phone knows that it was the owner.
    return (flags & 5) === 5 && said === mine;
  } catch { return false; }
});
