import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { GMAIL_SCOPES } from './utils/gmailService.ts';
import { DRIVE_SCOPES } from './utils/googleDriveService.ts';

export const BOOTSTRAP_ADMIN_EMAIL = 'yosiffathy2020@gmail.com';
export const SCOPES = Array.from(new Set([...GMAIL_SCOPES, ...DRIVE_SCOPES]));

const app = initializeApp(firebaseConfig);

// Bind explicitly to named Firestore database provisioned for this studio app
const configuredDbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const firestoreDatabaseId =
  configuredDbId || 'ai-studio-3drequests-7d53d256-959e-480a-80bb-0ef3726d620d';
export const db = getFirestore(app, firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
SCOPES.forEach((scope) => googleProvider.addScope(scope));
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Strict in-memory-only cache for Workspace OAuth access token (Gmail + Drive; never localStorage/sessionStorage)
let cachedGmailAccessToken: string | null = null;

export function setGmailAccessToken(token: string | null): void {
  cachedGmailAccessToken = token;
}

export function getGmailAccessToken(): string | null {
  return cachedGmailAccessToken;
}

export function clearGmailAccessToken(): void {
  cachedGmailAccessToken = null;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  code?: string;
  operationType: OperationType;
  path: string | null;
  dbId: string;
  online: boolean;
  userAgent: string;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function logMobileFirebaseError(
  context: string,
  error: unknown,
  extra?: Record<string, unknown>
): string {
  const errObj = error as { code?: string; message?: string; name?: string } | null;
  const code = errObj?.code || errObj?.name || 'unknown';
  const rawMessage = error instanceof Error ? error.message : String(error);
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : 'server';

  console.error(`[Firebase Mobile/Runtime Error] ${context}`, {
    code,
    message: rawMessage,
    dbId: firestoreDatabaseId,
    online,
    userAgent,
    authUid: auth.currentUser?.uid || null,
    authEmail: auth.currentUser?.email || null,
    ...extra,
  });

  if (!online) {
    return 'Your device appears to be offline. Please check your internet connection and retry.';
  }
  if (code === 'permission-denied') {
    return `Permission denied reading ${context}. Check Firestore security rules.`;
  }
  if (code === 'unavailable' || rawMessage.toLowerCase().includes('offline')) {
    return `Firestore is temporarily unreachable from this browser (${code}). Please retry.`;
  }
  return `${context} failed (${code}): ${rawMessage}`;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errObj = error as { code?: string; message?: string } | null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    code: errObj?.code,
    dbId: firestoreDatabaseId,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'server',
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    const errObj = error as { code?: string; message?: string } | null;
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline') || errObj?.code === 'unavailable') {
      logMobileFirebaseError('Firestore connectivity check', error, { path: 'test/connection' });
      return false;
    }
    // Permission-denied or not-found means connectivity to the Firestore server succeeded
    return true;
  }
}
