export const BIOMETRIC_CREDENTIAL_STORAGE_KEY = 'x4sport_biometric_credential_v1';
export const BIOMETRIC_PROMPT_DISMISSED_KEY = 'x4sport_biometric_prompt_dismissed_v1';

export interface BiometricUserInput {
  id: string;
  name: string;
  username: string;
}

export interface RegisteredBiometricUser {
  credentialId: string;
  userId: string;
  userName: string;
  username: string;
  registeredAt: string;
}

export type BiometricResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string };

interface WebAuthnEnvironment {
  localStorage?: Storage;
  PublicKeyCredential?: typeof PublicKeyCredential;
  credentials?: CredentialsContainer;
}

function getWebAuthnEnvironment(): WebAuthnEnvironment {
  const win = typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : undefined;
  const nav =
    (win?.navigator as Navigator | undefined) ??
    (typeof navigator !== 'undefined' ? navigator : undefined);

  const pkc =
    (win?.PublicKeyCredential as typeof PublicKeyCredential | undefined) ??
    (typeof PublicKeyCredential !== 'undefined' ? PublicKeyCredential : undefined);

  let storage: Storage | undefined;
  try {
    storage = (win?.localStorage as Storage | undefined) ??
      (typeof localStorage !== 'undefined' ? localStorage : undefined);
  } catch {
    storage = undefined;
  }

  return {
    localStorage: storage,
    PublicKeyCredential: pkc,
    credentials: nav?.credentials,
  };
}

export function toBase64Url(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function fromBase64Url(b64url: string): Uint8Array {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + padding);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function createChallengeBytes(length = 32): ArrayBuffer {
  const buffer = new ArrayBuffer(length);
  const view = new Uint8Array(buffer);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(view);
  } else {
    for (let i = 0; i < length; i += 1) {
      view[i] = Math.floor(Math.random() * 256);
    }
  }
  return buffer;
}

function encodeTextToArrayBuffer(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text);
  const copy = new Uint8Array(encoded.length);
  copy.set(encoded);
  return copy.buffer;
}

function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return copy.buffer;
}

function mapBiometricError(err: unknown, fallbackMessage: string): { message: string; code: string } {
  const name = err instanceof Error ? err.name : typeof err === 'object' && err && 'name' in err ? String((err as { name?: unknown }).name || '') : '';
  const rawMessage = err instanceof Error ? err.message : '';

  if (name === 'NotAllowedError') {
    return {
      code: 'NotAllowedError',
      message: 'Verificación biométrica cancelada o tiempo agotado.',
    };
  }
  if (name === 'SecurityError') {
    return {
      code: 'SecurityError',
      message: 'La huella funciona directamente en la app instalada o bajo dominio seguro HTTPS (Cloudflare Workers).',
    };
  }
  if (name === 'InvalidStateError') {
    return {
      code: 'InvalidStateError',
      message: 'Este dispositivo ya tenía una credencial biométrica previa para este usuario.',
    };
  }
  if (name === 'NotSupportedError') {
    return {
      code: 'NotSupportedError',
      message: 'El navegador o dispositivo no soporta verificación biométrica WebAuthn.',
    };
  }

  return {
    code: name || 'UnknownError',
    message: rawMessage ? `${fallbackMessage} (${rawMessage})` : fallbackMessage,
  };
}

export async function isBiometricAvailable(): Promise<boolean> {
  try {
    const env = getWebAuthnEnvironment();
    if (!env.PublicKeyCredential || !env.credentials || typeof env.credentials.create !== 'function' || typeof env.credentials.get !== 'function') {
      return false;
    }
    if (typeof env.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') {
      return false;
    }
    return await env.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function getRegisteredBiometricUser(): RegisteredBiometricUser | null {
  try {
    const { localStorage: storage } = getWebAuthnEnvironment();
    if (!storage) return null;
    const raw = storage.getItem(BIOMETRIC_CREDENTIAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RegisteredBiometricUser> | null;
    if (
      !parsed ||
      typeof parsed.credentialId !== 'string' ||
      !parsed.credentialId.trim() ||
      typeof parsed.userId !== 'string' ||
      typeof parsed.userName !== 'string' ||
      typeof parsed.username !== 'string'
    ) {
      return null;
    }
    return {
      credentialId: parsed.credentialId,
      userId: parsed.userId,
      userName: parsed.userName,
      username: parsed.username,
      registeredAt: typeof parsed.registeredAt === 'string' ? parsed.registeredAt : '',
    };
  } catch {
    return null;
  }
}

export function clearDeviceBiometric(): void {
  try {
    const { localStorage: storage } = getWebAuthnEnvironment();
    storage?.removeItem(BIOMETRIC_CREDENTIAL_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }
}

export function isBiometricBannerDismissed(): boolean {
  try {
    const { localStorage: storage } = getWebAuthnEnvironment();
    return storage?.getItem(BIOMETRIC_PROMPT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissBiometricBanner(): void {
  try {
    const { localStorage: storage } = getWebAuthnEnvironment();
    storage?.setItem(BIOMETRIC_PROMPT_DISMISSED_KEY, '1');
  } catch {
    // Ignore storage write errors
  }
}

export async function registerDeviceBiometric(
  user: BiometricUserInput
): Promise<BiometricResult<RegisteredBiometricUser>> {
  const available = await isBiometricAvailable();
  if (!available) {
    return {
      ok: false,
      code: 'Unavailable',
      error: 'Este dispositivo o navegador no tiene sensor biométrico disponible.',
    };
  }

  const env = getWebAuthnEnvironment();
  if (!env.credentials) {
    return {
      ok: false,
      code: 'Unavailable',
      error: 'Credenciales del navegador no disponibles.',
    };
  }

  try {
    const credential = (await env.credentials.create({
      publicKey: {
        challenge: createChallengeBytes(32),
        rp: {
          name: 'X4SPORT ERP',
        },
        user: {
          id: encodeTextToArrayBuffer(user.id),
          name: user.username,
          displayName: user.name,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!credential || !credential.rawId) {
      return {
        ok: false,
        code: 'EmptyCredential',
        error: 'No se pudo completar el registro biométrico en el dispositivo.',
      };
    }

    const record: RegisteredBiometricUser = {
      credentialId: toBase64Url(credential.rawId),
      userId: user.id,
      userName: user.name,
      username: user.username,
      registeredAt: new Date().toISOString(),
    };

    env.localStorage?.setItem(BIOMETRIC_CREDENTIAL_STORAGE_KEY, JSON.stringify(record));
    return { ok: true, data: record };
  } catch (err) {
    const mapped = mapBiometricError(err, 'No se pudo registrar la huella en este dispositivo.');
    return { ok: false, code: mapped.code, error: mapped.message };
  }
}

export async function authenticateWithDeviceBiometric(): Promise<BiometricResult<RegisteredBiometricUser>> {
  const stored = getRegisteredBiometricUser();
  if (!stored) {
    return {
      ok: false,
      code: 'NoRegisteredCredential',
      error: 'No hay ninguna huella vinculada en este dispositivo.',
    };
  }

  const available = await isBiometricAvailable();
  if (!available) {
    return {
      ok: false,
      code: 'Unavailable',
      error: 'Este dispositivo o navegador no tiene sensor biométrico disponible.',
    };
  }

  const env = getWebAuthnEnvironment();
  if (!env.credentials) {
    return {
      ok: false,
      code: 'Unavailable',
      error: 'Credenciales del navegador no disponibles.',
    };
  }

  try {
    const credentialIdBytes = fromBase64Url(stored.credentialId);
    const assertion = (await env.credentials.get({
      publicKey: {
        challenge: createChallengeBytes(32),
        allowCredentials: [
          {
            id: toExactArrayBuffer(credentialIdBytes),
            type: 'public-key',
            transports: ['internal'],
          },
        ],
        userVerification: 'required',
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion || !assertion.rawId) {
      return {
        ok: false,
        code: 'VerificationFailed',
        error: 'No se pudo verificar la huella dactilar en este dispositivo.',
      };
    }

    const returnedId = toBase64Url(assertion.rawId);
    if (returnedId !== stored.credentialId) {
      return {
        ok: false,
        code: 'CredentialMismatch',
        error: 'La credencial biométrica no coincide con la registrada en este dispositivo.',
      };
    }

    return { ok: true, data: stored };
  } catch (err) {
    const mapped = mapBiometricError(err, 'Error al verificar la huella dactilar.');
    return { ok: false, code: mapped.code, error: mapped.message };
  }
}
