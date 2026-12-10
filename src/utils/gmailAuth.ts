import { getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GMAIL_SCOPES = ['https://www.googleapis.com/auth/gmail.send'];

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
GMAIL_SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({ prompt: 'select_account' });

let isSigningIn = false;
// Strictly in-memory token cache (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export function initGmailAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function signInWithGmail(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Gagal mendapatkan token akses Gmail daripada akaun Google.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGmailAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearGmailAccessToken(): void {
  cachedAccessToken = null;
}

export async function signOutGmail(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return uint8ToBase64(bytes);
}

function wrapBase64Lines(b64: string, lineLen = 76): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += lineLen) {
    lines.push(b64.slice(i, i + lineLen));
  }
  return lines.join('\r\n');
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  return uint8ToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export interface SendPdfEmailParams {
  accessToken: string;
  to: string;
  subject: string;
  bodyText: string;
  pdfBytes: Uint8Array;
  filename: string;
}

export interface SendPdfEmailResult {
  ok: boolean;
  messageId?: string;
  authExpired?: boolean;
  error?: string;
}

export async function sendEmailWithPdfAttachment(
  params: SendPdfEmailParams
): Promise<SendPdfEmailResult> {
  const boundary = `ss_homestay_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const safeFilename = params.filename.replace(/["\r\n]/g, '');
  const encodedSubject = `=?UTF-8?B?${utf8ToBase64(params.subject)}?=`;
  const bodyBase64 = wrapBase64Lines(utf8ToBase64(params.bodyText));
  const pdfBase64 = wrapBase64Lines(uint8ToBase64(params.pdfBytes));

  const mimeMessage = [
    `To: ${params.to.trim()}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    bodyBase64,
    '',
    `--${boundary}`,
    `Content-Type: application/pdf; name="${safeFilename}"`,
    `Content-Disposition: attachment; filename="${safeFilename}"`,
    'Content-Transfer-Encoding: base64',
    '',
    pdfBase64,
    '',
    `--${boundary}--`,
  ].join('\r\n');

  const raw = toBase64Url(mimeMessage);

  try {
    const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });

    if (response.status === 401 || response.status === 403) {
      cachedAccessToken = null;
      return {
        ok: false,
        authExpired: true,
        error: 'Sesi Gmail telah tamat atau tidak dibenarkan. Sila log masuk Google semula.',
      };
    }

    const json = (await response.json().catch(() => null)) as {
      id?: string;
      error?: { message?: string };
    } | null;

    if (!response.ok) {
      return {
        ok: false,
        error: json?.error?.message || 'Gagal menghantar e-mel melalui Gmail.',
      };
    }

    return {
      ok: true,
      messageId: json?.id,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Ralat rangkaian semasa menghantar e-mel melalui Gmail.',
    };
  }
}
