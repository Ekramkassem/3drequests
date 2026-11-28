import React, { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  clearGmailAccessToken,
  db,
  getGmailAccessToken,
  googleProvider,
  handleFirestoreError,
  OperationType,
  setGmailAccessToken,
  testConnection,
} from '../firebase.ts';
import { MASTER_STUDIO_PROJECTS } from '../data/masterProjects.ts';
import type {
  ClientRequestRecord,
  ClientRequestSource,
  ClientRequestStatus,
  PortfolioSectorItem,
  ProjectItem,
} from '../types.ts';
import {
  DEFAULT_PORTFOLIO_SECTORS,
  mergeProjectsWithOverrides,
  mergeSectorsWithOverrides,
  sanitizeProjectPayload,
  sanitizeSectorPayload,
  type RemoteProjectRecord,
  type RemoteSectorRecord,
} from '../utils/portfolioCmsMath.ts';
import {
  buildClientRequestId,
  CLIENT_REQUEST_LIMITS,
  DEFAULT_REQUEST_RECIPIENT_EMAIL,
  fetchConnectedGmailProfile,
  formatClientRequestEmail,
  sanitizeClientRequestForFirestore,
  sendGmailMessage,
} from '../utils/gmailService.ts';

export interface SubmitClientRequestInput {
  referenceCode: string;
  source: ClientRequestSource;
  sectorId: string;
  sectorLabel: string;
  projectType: string;
  executionTier?: string;
  addons?: string[];
  budgetRange: string;
  desiredTimeline: string;
  projectDescription: string;
  fileAttachmentName?: string;
  fileAttachmentDataUrl?: string;
  requiresNda: boolean;
  name: string;
  email: string;
  company?: string;
  preferredChannel?: string;
  recipientEmail?: string;
}

interface PortfolioCmsContextValue {
  // Live merged data for public portfolio (published only)
  publishedSectors: PortfolioSectorItem[];
  publishedProjects: ProjectItem[];
  // Full admin view (includes drafts)
  allSectors: PortfolioSectorItem[];
  allProjects: ProjectItem[];
  // Incoming client requests (admin live Firestore + current session submissions)
  clientRequests: ClientRequestRecord[];
  // Raw cloud telemetry
  cloudSectorCount: number;
  cloudProjectCount: number;
  remoteSectorIds: Set<string>;
  remoteProjectIds: Set<string>;
  // Auth, Gmail OAuth (in-memory only) & connection status
  authUser: User | null;
  authLoading: boolean;
  isAdmin: boolean;
  isConnected: boolean;
  isMutating: boolean;
  authError: string | null;
  syncError: string | null;
  lastSyncedAt: number | null;
  gmailAccessToken: string | null;
  connectedGmailEmail: string | null;
  backgroundRelayActive: boolean;
  isConnectingGmail: boolean;
  gmailError: string | null;
  defaultRecipientEmail: string;
  // Actions
  signInWithGoogle: () => Promise<boolean>;
  signOutAdmin: () => Promise<void>;
  connectGmailAccount: () => Promise<{ ok: boolean; email?: string; error?: string }>;
  disconnectGmail: () => Promise<void>;
  submitClientRequest: (
    input: SubmitClientRequestInput
  ) => Promise<{ ok: boolean; record?: ClientRequestRecord; error?: string }>;
  sendClientRequestEmail: (
    req: ClientRequestRecord,
    recipientEmail?: string
  ) => Promise<{ ok: boolean; messageId?: string; error?: string }>;
  sendAllPendingClientRequests: (
    requests: ClientRequestRecord[],
    recipientEmail?: string
  ) => Promise<{ sentCount: number; failedCount: number; error?: string }>;
  updateClientRequestStatus: (
    requestId: string,
    status: ClientRequestStatus
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteClientRequest: (requestId: string) => Promise<{ ok: boolean; error?: string }>;
  saveSector: (sector: PortfolioSectorItem) => Promise<{ ok: boolean; error?: string; id?: string }>;
  deleteSector: (sectorId: string) => Promise<{ ok: boolean; error?: string }>;
  revertSectorToDefault: (sectorId: string) => Promise<{ ok: boolean; error?: string }>;
  saveProject: (project: ProjectItem) => Promise<{ ok: boolean; error?: string; id?: string }>;
  deleteProject: (projectId: string) => Promise<{ ok: boolean; error?: string }>;
  revertProjectToDefault: (projectId: string) => Promise<{ ok: boolean; error?: string }>;
  seedDefaultSectorsToCloud: () => Promise<{ ok: boolean; count?: number; error?: string }>;
  clearErrors: () => void;
}

const PortfolioCmsContext = createContext<PortfolioCmsContextValue | null>(null);

const BUILT_IN_SECTOR_IDS = new Set(DEFAULT_PORTFOLIO_SECTORS.map((s) => s.id));
const BUILT_IN_PROJECT_IDS = new Set(MASTER_STUDIO_PROJECTS.map((p) => p.id));

export const PortfolioCmsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [isConnected, setIsConnected] = useState<boolean>(true);
  const [isMutating, setIsMutating] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  const [remoteSectors, setRemoteSectors] = useState<RemoteSectorRecord[]>([]);
  const [remoteProjects, setRemoteProjects] = useState<RemoteProjectRecord[]>([]);
  const [remoteRequests, setRemoteRequests] = useState<ClientRequestRecord[]>([]);
  const [sessionRequests, setSessionRequests] = useState<ClientRequestRecord[]>([]);

  // Strict in-memory Gmail OAuth token state (never written to web storage)
  const [gmailAccessToken, setGmailAccessTokenState] = useState<string | null>(() =>
    getGmailAccessToken()
  );
  const [connectedGmailEmail, setConnectedGmailEmail] = useState<string | null>(null);
  const [backgroundRelayActive, setBackgroundRelayActive] = useState<boolean>(false);
  const [isConnectingGmail, setIsConnectingGmail] = useState<boolean>(false);
  const [gmailError, setGmailError] = useState<string | null>(null);

  // 1. Verify Firestore connectivity & check persistent backend Gmail relay status once on mount
  useEffect(() => {
    let mounted = true;
    testConnection().then((ok) => {
      if (mounted) setIsConnected(ok);
    });
    fetch('/api/gmail-relay/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { active?: boolean; connectedEmail?: string | null } | null) => {
        if (!mounted || !data) return;
        setBackgroundRelayActive(Boolean(data.active));
        if (data.active && data.connectedEmail) {
          setConnectedGmailEmail((prev) => prev || data.connectedEmail || null);
        }
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      mounted = false;
    };
  }, []);

  // 2. Listen to Firebase Auth state & resolve studio admin privileges
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAuthError(null);

      if (!user) {
        setIsAdmin(false);
        setRemoteRequests([]);
        clearGmailAccessToken();
        setGmailAccessTokenState(null);
        setAuthLoading(false);
        return;
      }

      const verifiedEmail = user.emailVerified === true;
      if (verifiedEmail && user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
        setIsAdmin(true);
        setAuthLoading(false);
        return;
      }

      if (verifiedEmail) {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', user.uid));
          setIsAdmin(adminSnap.exists() && adminSnap.data()?.role === 'admin');
        } catch {
          setIsAdmin(false);
        }
      } else {
        setIsAdmin(false);
      }
      setAuthLoading(false);
    });

    return () => unsubscribe();
  }, []);

  // 3. Real-time Firestore subscriptions for sectors & projects
  // Public visitors query strictly `isPublished == true` so Firestore security rules permit list queries cleanly.
  useEffect(() => {
    if (authLoading) return;

    const sectorsQuery = isAdmin
      ? collection(db, 'portfolio_sectors')
      : query(collection(db, 'portfolio_sectors'), where('isPublished', '==', true));

    const projectsQuery = isAdmin
      ? collection(db, 'portfolio_projects')
      : query(collection(db, 'portfolio_projects'), where('isPublished', '==', true));

    const unsubSectors = onSnapshot(
      sectorsQuery,
      (snapshot) => {
        const docs: RemoteSectorRecord[] = snapshot.docs.map((d) => ({
          ...(d.data() as RemoteSectorRecord),
          id: d.id,
        }));
        setRemoteSectors(docs);
        setSyncError(null);
        setLastSyncedAt(Date.now());
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'portfolio_sectors');
        } catch (structuredErr) {
          setSyncError(
            structuredErr instanceof Error
              ? 'Live sector sync paused — displaying bundled studio catalog.'
              : 'Live sector sync error.'
          );
        }
      }
    );

    const unsubProjects = onSnapshot(
      projectsQuery,
      (snapshot) => {
        const docs: RemoteProjectRecord[] = snapshot.docs.map((d) => ({
          ...(d.data() as RemoteProjectRecord),
          id: d.id,
        }));
        setRemoteProjects(docs);
        setSyncError(null);
        setLastSyncedAt(Date.now());
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'portfolio_projects');
        } catch (structuredErr) {
          setSyncError(
            structuredErr instanceof Error
              ? 'Live project sync paused — displaying bundled studio catalog.'
              : 'Live project sync error.'
          );
        }
      }
    );

    return () => {
      unsubSectors();
      unsubProjects();
    };
  }, [authLoading, isAdmin]);

  // 4. Real-time Firestore subscription for client requests (strictly admin-only)
  useEffect(() => {
    if (authLoading || !isAdmin) {
      setRemoteRequests([]);
      return;
    }

    const reqQuery = query(collection(db, 'client_requests'), orderBy('createdAt', 'desc'));
    const unsubRequests = onSnapshot(
      reqQuery,
      (snapshot) => {
        const docs: ClientRequestRecord[] = snapshot.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const createdTs = data.createdAt as Timestamp | undefined;
          return {
            id: d.id,
            referenceCode: String(data.referenceCode || d.id),
            source: data.source === 'request-modal' ? 'request-modal' : 'contact-form',
            sectorId: String(data.sectorId || 'product'),
            sectorLabel: String(data.sectorLabel || 'Product Design'),
            projectType: String(data.projectType || 'Product Design'),
            executionTier: data.executionTier ? String(data.executionTier) : undefined,
            addons: Array.isArray(data.addons) ? data.addons.map(String) : [],
            budgetRange: String(data.budgetRange || ''),
            desiredTimeline: String(data.desiredTimeline || ''),
            projectDescription: String(data.projectDescription || ''),
            fileAttachmentName: data.fileAttachmentName
              ? String(data.fileAttachmentName)
              : undefined,
            fileAttachmentDataUrl:
              typeof data.fileAttachmentDataUrl === 'string' && data.fileAttachmentDataUrl.length > 0
                ? String(data.fileAttachmentDataUrl)
                : undefined,
            requiresNda: Boolean(data.requiresNda),
            name: String(data.name || ''),
            email: String(data.email || ''),
            company: data.company ? String(data.company) : undefined,
            preferredChannel: data.preferredChannel ? String(data.preferredChannel) : undefined,
            status: (data.status as ClientRequestStatus) || 'new',
            emailStatus:
              (data.emailStatus as ClientRequestRecord['emailStatus']) || 'pending',
            emailedTo: String(data.emailedTo || DEFAULT_REQUEST_RECIPIENT_EMAIL),
            gmailMessageId: data.gmailMessageId ? String(data.gmailMessageId) : undefined,
            emailError: data.emailError ? String(data.emailError) : undefined,
            createdAtMs: createdTs?.toMillis ? createdTs.toMillis() : Date.now(),
          };
        });
        setRemoteRequests(docs);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'client_requests');
        } catch {
          // Keep UI resilient
        }
      }
    );

    return () => unsubRequests();
  }, [authLoading, isAdmin]);

  // Derived merged views
  const publishedSectors = useMemo(
    () => mergeSectorsWithOverrides(DEFAULT_PORTFOLIO_SECTORS, remoteSectors, false),
    [remoteSectors]
  );

  const allSectors = useMemo(
    () => mergeSectorsWithOverrides(DEFAULT_PORTFOLIO_SECTORS, remoteSectors, true),
    [remoteSectors]
  );

  const publishedProjects = useMemo(
    () => mergeProjectsWithOverrides(MASTER_STUDIO_PROJECTS, remoteProjects, publishedSectors, false),
    [remoteProjects, publishedSectors]
  );

  const allProjects = useMemo(
    () => mergeProjectsWithOverrides(MASTER_STUDIO_PROJECTS, remoteProjects, allSectors, true),
    [remoteProjects, allSectors]
  );

  const clientRequests = useMemo(() => {
    const map = new Map<string, ClientRequestRecord>();
    for (const r of remoteRequests) map.set(r.id, r);
    for (const r of sessionRequests) {
      if (!map.has(r.id)) map.set(r.id, r);
    }
    return Array.from(map.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [remoteRequests, sessionRequests]);

  const remoteSectorIds = useMemo(
    () => new Set(remoteSectors.map((s) => s.id)),
    [remoteSectors]
  );

  const remoteProjectIds = useMemo(
    () => new Set(remoteProjects.map((p) => p.id)),
    [remoteProjects]
  );

  const sectorLabelLookup = useMemo(() => {
    const map = new Map<string, string>();
    allSectors.forEach((s) => map.set(s.id, s.label));
    return map;
  }, [allSectors]);

  // Helper to capture OAuth Gmail access token strictly in memory AND register persistent backend auto-relay for Studio Admin
  const registerBackendGmailRelay = useCallback(
    async (user: User, accessToken: string, emailAddress?: string | null) => {
      if (user.email?.toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) return;
      try {
        const idToken = await user.getIdToken();
        const res = await fetch('/api/gmail-relay/connect', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            accessToken,
            connectedEmail: emailAddress || user.email,
            recipientEmail: DEFAULT_REQUEST_RECIPIENT_EMAIL,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            active?: boolean;
            connectedEmail?: string | null;
          };
          setBackgroundRelayActive(Boolean(data.active));
          if (data.connectedEmail) {
            setConnectedGmailEmail(data.connectedEmail);
          }
        }
      } catch {
        // Non-fatal fallback to client session
      }
    },
    []
  );

  const storeInMemoryOAuthToken = useCallback(
    async (token: string | null | undefined, fallbackEmail?: string | null, userObj?: User | null) => {
      if (!token) return;
      setGmailAccessToken(token);
      setGmailAccessTokenState(token);
      setGmailError(null);
      let resolvedEmail = fallbackEmail || null;
      try {
        const profile = await fetchConnectedGmailProfile(token);
        resolvedEmail = profile.emailAddress || resolvedEmail;
      } catch {
        // Fallback to user email
      }
      setConnectedGmailEmail(resolvedEmail);
      if (userObj) {
        await registerBackendGmailRelay(userObj, token, resolvedEmail);
      }
    },
    [registerBackendGmailRelay]
  );

  // Auth actions
  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setAuthError(null);
    setGmailError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const user = result.user;
      if (!user.emailVerified) {
        setAuthError('Your Google account email must be verified to access Studio CMS.');
        return false;
      }
      const credential = GoogleAuthProvider.credentialFromResult(result);
      await storeInMemoryOAuthToken(credential?.accessToken, user.email, user);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (!message.includes('popup-closed-by-user')) {
        setAuthError(message);
      }
      return false;
    }
  }, [storeInMemoryOAuthToken]);

  const connectGmailAccount = useCallback(async (): Promise<{
    ok: boolean;
    email?: string;
    error?: string;
  }> => {
    setIsConnectingGmail(true);
    setGmailError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken;
      if (!token) {
        const msg = 'Google did not return a Gmail access token. Please retry and allow Gmail permissions.';
        setGmailError(msg);
        return { ok: false, error: msg };
      }
      setGmailAccessToken(token);
      setGmailAccessTokenState(token);
      let email = result.user.email || undefined;
      try {
        const profile = await fetchConnectedGmailProfile(token);
        email = profile.emailAddress || email;
      } catch {
        // Fallback to Firebase user email if profile check hits transient scope delay
      }
      setConnectedGmailEmail(email || null);
      await registerBackendGmailRelay(result.user, token, email);
      return { ok: true, email };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gmail connection failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setGmailError(msg);
      }
      return { ok: false, error: msg };
    } finally {
      setIsConnectingGmail(false);
    }
  }, [registerBackendGmailRelay]);

  const disconnectGmail = useCallback(async () => {
    clearGmailAccessToken();
    setGmailAccessTokenState(null);
    setConnectedGmailEmail(null);
    setBackgroundRelayActive(false);
    setGmailError(null);
    if (auth.currentUser) {
      try {
        const idToken = await auth.currentUser.getIdToken();
        await fetch('/api/gmail-relay/disconnect', {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
        });
      } catch {
        // Ignore network error
      }
    }
  }, []);

  const signOutAdmin = useCallback(async () => {
    setAuthError(null);
    clearGmailAccessToken();
    setGmailAccessTokenState(null);
    setGmailError(null);
    await signOut(auth);
  }, []);

  const clearErrors = useCallback(() => {
    setAuthError(null);
    setSyncError(null);
    setGmailError(null);
  }, []);

  // Client Request Intake (Public append-only create in Firestore + local session state)
  const submitClientRequest = useCallback(
    async (
      input: SubmitClientRequestInput
    ): Promise<{ ok: boolean; record?: ClientRequestRecord; error?: string }> => {
      const now = Date.now();
      const id = buildClientRequestId(input.referenceCode, now);
      const cleanSectorId =
        input.sectorId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, CLIENT_REQUEST_LIMITS.SECTOR_ID_MAX) ||
        'product';
      const sanitized = sanitizeClientRequestForFirestore(
        {
          id,
          referenceCode: input.referenceCode,
          source: input.source,
          sectorId: cleanSectorId,
          sectorLabel: input.sectorLabel,
          projectType: input.projectType,
          executionTier: input.executionTier,
          addons: input.addons,
          budgetRange: input.budgetRange,
          desiredTimeline: input.desiredTimeline,
          projectDescription: input.projectDescription,
          fileAttachmentName: input.fileAttachmentName,
          fileAttachmentDataUrl: input.fileAttachmentDataUrl,
          requiresNda: input.requiresNda,
          name: input.name,
          email: input.email,
          company: input.company,
          preferredChannel: input.preferredChannel,
          emailedTo: input.recipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL,
        },
        input.recipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL
      );

      // 1. Trigger automatic background Gmail dispatch via server relay (uses admin's connected Gmail even when admin is offline)
      let finalPayload: Record<string, unknown> = { ...sanitized };
      let record: ClientRequestRecord = {
        ...sanitized,
        createdAtMs: now,
      };

      try {
        const relayRes = await fetch('/api/client-requests/auto-send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(record),
        });
        if (relayRes.ok) {
          const relayData = (await relayRes.json()) as {
            sent?: boolean;
            messageId?: string;
            emailedTo?: string;
          };
          if (relayData.sent) {
            const msgId = String(relayData.messageId || 'sent').slice(
              0,
              CLIENT_REQUEST_LIMITS.GMAIL_ID_MAX
            );
            const targetTo =
              relayData.emailedTo || input.recipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL;
            finalPayload = {
              ...sanitized,
              status: 'emailed',
              emailStatus: 'sent',
              emailedTo: targetTo,
              gmailMessageId: msgId,
            };
            record = {
              ...record,
              status: 'emailed',
              emailStatus: 'sent',
              emailedTo: targetTo,
              gmailMessageId: msgId,
            };
          }
        }
      } catch {
        // Non-blocking: request still saves to Firestore for CRM review
      }

      setSessionRequests((prev) => [record, ...prev.filter((r) => r.id !== record.id)]);

      try {
        const writePromise = setDoc(doc(db, 'client_requests', id), {
          ...finalPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        const timeoutPromise = new Promise<'timeout'>((resolve) =>
          window.setTimeout(() => resolve('timeout'), 5000)
        );
        const raceResult = await Promise.race([
          writePromise.then(() => 'ok' as const),
          timeoutPromise,
        ]);
        if (raceResult === 'timeout') {
          return {
            ok: false,
            record,
            error: 'Cloud save timed out.',
          };
        }
        return { ok: true, record };
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to save request to Firestore.';
        return { ok: false, record, error: message };
      }
    },
    []
  );

  // Send formatted brief via Gmail API (ONLY invoked after explicit GmailConfirmSendModal confirmation)
  const sendClientRequestEmail = useCallback(
    async (
      req: ClientRequestRecord,
      recipientEmail = DEFAULT_REQUEST_RECIPIENT_EMAIL
    ): Promise<{ ok: boolean; messageId?: string; error?: string }> => {
      const token = gmailAccessToken || getGmailAccessToken();
      if (!token) {
        const msg = 'Connect your Google account with Gmail permissions before sending.';
        setGmailError(msg);
        return { ok: false, error: msg };
      }

      const targetEmail = recipientEmail.trim() || DEFAULT_REQUEST_RECIPIENT_EMAIL;
      const formatted = formatClientRequestEmail(req, targetEmail);
      setIsMutating(true);
      setGmailError(null);
      try {
        const sent = await sendGmailMessage(token, formatted);
        const updatedRecord: ClientRequestRecord = {
          ...req,
          status: 'emailed',
          emailStatus: 'sent',
          emailedTo: targetEmail,
          gmailMessageId: sent.id,
          emailError: undefined,
        };
        setSessionRequests((prev) =>
          prev.some((r) => r.id === req.id)
            ? prev.map((r) => (r.id === req.id ? updatedRecord : r))
            : [updatedRecord, ...prev]
        );

        if (isAdmin) {
          await updateDoc(doc(db, 'client_requests', req.id), {
            status: 'emailed',
            emailStatus: 'sent',
            emailedTo: targetEmail,
            gmailMessageId: String(sent.id || '').slice(0, CLIENT_REQUEST_LIMITS.GMAIL_ID_MAX),
            emailError: '',
            updatedAt: serverTimestamp(),
          }).catch(() => {
            // Non-blocking if doc was session-only
          });
        }
        return { ok: true, messageId: sent.id };
      } catch (err) {
        const errorMsg =
          err instanceof Error ? err.message : 'Failed to send email via Gmail.';
        setGmailError(errorMsg);
        if (errorMsg.toLowerCase().includes('401') || errorMsg.toLowerCase().includes('invalid credentials')) {
          clearGmailAccessToken();
          setGmailAccessTokenState(null);
        }
        if (isAdmin) {
          await updateDoc(doc(db, 'client_requests', req.id), {
            emailStatus: 'failed',
            emailedTo: targetEmail,
            emailError: errorMsg.slice(0, CLIENT_REQUEST_LIMITS.EMAIL_ERROR_MAX),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        return { ok: false, error: errorMsg };
      } finally {
        setIsMutating(false);
      }
    },
    [gmailAccessToken, isAdmin]
  );

  const sendAllPendingClientRequests = useCallback(
    async (
      requests: ClientRequestRecord[],
      recipientEmail = DEFAULT_REQUEST_RECIPIENT_EMAIL
    ): Promise<{ sentCount: number; failedCount: number; error?: string }> => {
      const unsent = requests.filter((r) => r.emailStatus !== 'sent');
      if (unsent.length === 0) return { sentCount: 0, failedCount: 0 };

      let sentCount = 0;
      let failedCount = 0;
      let lastError: string | undefined;

      for (const req of unsent) {
        const res = await sendClientRequestEmail(req, recipientEmail);
        if (res.ok) {
          sentCount += 1;
        } else {
          failedCount += 1;
          lastError = res.error;
        }
      }

      return { sentCount, failedCount, error: lastError };
    },
    [sendClientRequestEmail]
  );

  const updateClientRequestStatus = useCallback(
    async (
      requestId: string,
      status: ClientRequestStatus
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || !isAdmin) {
        return { ok: false, error: 'Admin sign-in required.' };
      }
      setIsMutating(true);
      try {
        await updateDoc(doc(db, 'client_requests', requestId), {
          status,
          updatedAt: serverTimestamp(),
        });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to update request status.',
        };
      } finally {
        setIsMutating(false);
      }
    },
    [authUser, isAdmin]
  );

  const deleteClientRequest = useCallback(
    async (requestId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || !isAdmin) {
        return { ok: false, error: 'Admin sign-in required.' };
      }
      setIsMutating(true);
      try {
        await deleteDoc(doc(db, 'client_requests', requestId));
        setSessionRequests((prev) => prev.filter((r) => r.id !== requestId));
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to delete request.',
        };
      } finally {
        setIsMutating(false);
      }
    },
    [authUser, isAdmin]
  );

  // CRUD: Save Sector
  const saveSector = useCallback(
    async (sector: PortfolioSectorItem): Promise<{ ok: boolean; error?: string; id?: string }> => {
      if (!authUser || !isAdmin) {
        return { ok: false, error: 'Sign in with your verified Studio Admin Google account to save changes.' };
      }

      const { payload, error } = sanitizeSectorPayload(sector, authUser.uid);
      if (!payload || error) {
        return { ok: false, error: error || 'Invalid sector data.' };
      }

      const docPath = `portfolio_sectors/${payload.id}`;
      const docRef = doc(db, 'portfolio_sectors', payload.id);
      setIsMutating(true);
      try {
        const existingSnap = await getDoc(docRef);
        if (existingSnap.exists()) {
          const { id: _id, ...updatable } = payload;
          await updateDoc(docRef, {
            ...updatable,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(docRef, {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        return { ok: true, id: payload.id };
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, docPath);
        } catch {
          // handled below
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to save sector to Firestore.',
        };
      } finally {
        setIsMutating(false);
      }
    },
    [authUser, isAdmin]
  );

  // CRUD: Delete Sector (hard-delete custom, soft-delete built-in)
  const deleteSector = useCallback(
    async (sectorId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || !isAdmin) {
        return { ok: false, error: 'Admin sign-in required.' };
      }
      const docPath = `portfolio_sectors/${sectorId}`;
      const docRef = doc(db, 'portfolio_sectors', sectorId);
      setIsMutating(true);
      try {
        if (!BUILT_IN_SECTOR_IDS.has(sectorId)) {
          await deleteDoc(docRef);
          return { ok: true };
        }
        const existingBase =
          allSectors.find((s) => s.id === sectorId) ||
          DEFAULT_PORTFOLIO_SECTORS.find((s) => s.id === sectorId);
        if (!existingBase) return { ok: false, error: 'Sector not found.' };

        const { payload, error } = sanitizeSectorPayload(
          { ...existingBase, isDeleted: true, isPublished: false },
          authUser.uid
        );
        if (!payload || error) return { ok: false, error: error || 'Invalid sector payload.' };

        const existingSnap = await getDoc(docRef);
        if (existingSnap.exists()) {
          const { id: _id, ...updatable } = payload;
          await updateDoc(docRef, { ...updatable, updatedAt: serverTimestamp() });
        } else {
          await setDoc(docRef, {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        return { ok: true };
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.DELETE, docPath);
        } catch {
          // handled below
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to delete sector.',
        };
      } finally {
        setIsMutating(false);
      }
    },
    [authUser, isAdmin, allSectors]
  );

  const revertSectorToDefault = useCallback(
    async (sectorId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || !isAdmin) {
        return { ok: false, error: 'Admin sign-in required.' };
      }
      const docPath = `portfolio_sectors/${sectorId}`;
      setIsMutating(true);
      try {
        await deleteDoc(doc(db, 'portfolio_sectors', sectorId));
        return { ok: true };
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.DELETE, docPath);
        } catch {
          // handled below
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to revert sector.',
        };
      } finally {
        setIsMutating(false);
      }
    },
    [authUser, isAdmin]
  );

  // CRUD: Save Project
  const saveProject = useCallback(
    async (project: ProjectItem): Promise<{ ok: boolean; error?: string; id?: string }> => {
      if (!authUser || !isAdmin) {
        return { ok: false, error: 'Sign in with your verified Studio Admin Google account to publish projects.' };
      }

      const { payload, error } = sanitizeProjectPayload(project, authUser.uid, sectorLabelLookup);
      if (!payload || error) {
        return { ok: false, error: error || 'Invalid project data.' };
      }

      const docPath = `portfolio_projects/${payload.id}`;
      const docRef = doc(db, 'portfolio_projects', payload.id);
      setIsMutating(true);
      try {
        const existingSnap = await getDoc(docRef);
        if (existingSnap.exists()) {
          const { id: _id, ...updatable } = payload;
          await updateDoc(docRef, {
            ...updatable,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(docRef, {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        return { ok: true, id: payload.id };
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, docPath);
        } catch {
          // handled below
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to save project to Firestore.',
        };
      } finally {
        setIsMutating(false);
      }
    },
    [authUser, isAdmin, sectorLabelLookup]
  );

  // CRUD: Delete Project
  const deleteProject = useCallback(
    async (projectId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || !isAdmin) {
        return { ok: false, error: 'Admin sign-in required.' };
      }
      const docPath = `portfolio_projects/${projectId}`;
      const docRef = doc(db, 'portfolio_projects', projectId);
      setIsMutating(true);
      try {
        if (!BUILT_IN_PROJECT_IDS.has(projectId)) {
          await deleteDoc(docRef);
          return { ok: true };
        }
        const existingBase =
          allProjects.find((p) => p.id === projectId) ||
          MASTER_STUDIO_PROJECTS.find((p) => p.id === projectId);
        if (!existingBase) return { ok: false, error: 'Project not found.' };

        const { payload, error } = sanitizeProjectPayload(
          { ...existingBase, isDeleted: true, isPublished: false },
          authUser.uid,
          sectorLabelLookup
        );
        if (!payload || error) return { ok: false, error: error || 'Invalid project payload.' };

        const existingSnap = await getDoc(docRef);
        if (existingSnap.exists()) {
          const { id: _id, ...updatable } = payload;
          await updateDoc(docRef, { ...updatable, updatedAt: serverTimestamp() });
        } else {
          await setDoc(docRef, {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        return { ok: true };
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.DELETE, docPath);
        } catch {
          // handled below
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to delete project.',
        };
      } finally {
        setIsMutating(false);
      }
    },
    [authUser, isAdmin, allProjects, sectorLabelLookup]
  );

  const revertProjectToDefault = useCallback(
    async (projectId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || !isAdmin) {
        return { ok: false, error: 'Admin sign-in required.' };
      }
      const docPath = `portfolio_projects/${projectId}`;
      setIsMutating(true);
      try {
        await deleteDoc(doc(db, 'portfolio_projects', projectId));
        return { ok: true };
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.DELETE, docPath);
        } catch {
          // handled below
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to revert project.',
        };
      } finally {
        setIsMutating(false);
      }
    },
    [authUser, isAdmin]
  );

  // Batch Seed: sync all 8 default sectors into Firestore in one atomic batch
  const seedDefaultSectorsToCloud = useCallback(async (): Promise<{
    ok: boolean;
    count?: number;
    error?: string;
  }> => {
    if (!authUser || !isAdmin) {
      return { ok: false, error: 'Admin sign-in required to sync starter sectors to Firebase.' };
    }
    setIsMutating(true);
    try {
      const batch = writeBatch(db);
      let written = 0;

      for (const sector of DEFAULT_PORTFOLIO_SECTORS) {
        if (remoteSectorIds.has(sector.id)) continue;
        const { payload } = sanitizeSectorPayload(sector, authUser.uid);
        if (!payload) continue;
        const ref = doc(db, 'portfolio_sectors', payload.id);
        batch.set(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        written += 1;
      }

      if (written > 0) {
        await batch.commit();
      }
      return { ok: true, count: written };
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'portfolio_sectors');
      } catch {
        // handled below
      }
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to seed sectors to Firestore.',
      };
    } finally {
      setIsMutating(false);
    }
  }, [authUser, isAdmin, remoteSectorIds]);

  const value: PortfolioCmsContextValue = {
    publishedSectors,
    publishedProjects,
    allSectors,
    allProjects,
    clientRequests,
    cloudSectorCount: remoteSectors.filter((s) => !s.isDeleted).length,
    cloudProjectCount: remoteProjects.filter((p) => !p.isDeleted).length,
    remoteSectorIds,
    remoteProjectIds,
    authUser,
    authLoading,
    isAdmin,
    isConnected,
    isMutating,
    authError,
    syncError,
    lastSyncedAt,
    gmailAccessToken,
    connectedGmailEmail,
    backgroundRelayActive,
    isConnectingGmail,
    gmailError,
    defaultRecipientEmail: DEFAULT_REQUEST_RECIPIENT_EMAIL,
    signInWithGoogle,
    signOutAdmin,
    connectGmailAccount,
    disconnectGmail,
    submitClientRequest,
    sendClientRequestEmail,
    sendAllPendingClientRequests,
    updateClientRequestStatus,
    deleteClientRequest,
    saveSector,
    deleteSector,
    revertSectorToDefault,
    saveProject,
    deleteProject,
    revertProjectToDefault,
    seedDefaultSectorsToCloud,
    clearErrors,
  };

  return <PortfolioCmsContext.Provider value={value}>{children}</PortfolioCmsContext.Provider>;
};

export function usePortfolioCms(): PortfolioCmsContextValue {
  const ctx = useContext(PortfolioCmsContext);
  if (!ctx) {
    throw new Error('usePortfolioCms must be used within a PortfolioCmsProvider');
  }
  return ctx;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class FirebaseErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected application error.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Studio Runtime Boundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#080808] text-[#fcfcfc] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-[14px] bg-[#100f10] border border-[#262525] p-6 space-y-4">
            <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#fe1e34]">
              STUDIO RUNTIME RECOVERY
            </div>
            <h2 className="font-display text-xl font-bold tracking-tight">
              Something interrupted the live workspace.
            </h2>
            <p className="text-xs font-mono text-[#b5b2b2] break-words leading-relaxed">
              {this.state.message.slice(0, 260)}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="px-4 py-2.5 rounded-[8px] bg-[#fe1e34] hover:bg-[#d6172a] text-white text-xs font-mono uppercase font-semibold tracking-wider transition-colors"
            >
              Reload Studio
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
