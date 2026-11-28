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
  getDocs,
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
  logMobileFirebaseError,
  OperationType,
  setGmailAccessToken,
  testConnection,
} from '../firebase.ts';
import type {
  ClientRequestRecord,
  ClientRequestSource,
  ClientRequestStatus,
  PortfolioSectorItem,
  ProjectItem,
} from '../types.ts';
import {
  CMS_LIMITS,
  applyProjectBgRemovalToSectors,
  mergeProjectsWithOverrides,
  mergeSectorsWithOverrides,
  sanitizeProjectPayload,
  sanitizeSectorPayload,
  slugifyCmsId,
  type RemoteProjectRecord,
  type RemoteSectorRecord,
} from '../utils/portfolioCmsMath.ts';
import {
  isCloudinaryUrl,
  uploadDataUrlOrUrlToCloudinary,
} from '../utils/cloudinaryUpload.ts';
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
  // Live Firestore-only data for public portfolio (published only)
  publishedSectors: PortfolioSectorItem[];
  publishedProjects: ProjectItem[];
  // Full admin view (includes drafts)
  allSectors: PortfolioSectorItem[];
  allProjects: ProjectItem[];
  // Incoming client requests (admin live Firestore + current session submissions)
  clientRequests: ClientRequestRecord[];
  // Raw cloud telemetry & loading state
  cloudSectorCount: number;
  cloudProjectCount: number;
  remoteSectorIds: Set<string>;
  remoteProjectIds: Set<string>;
  sectorsLoading: boolean;
  projectsLoading: boolean;
  isLoadingPortfolio: boolean;
  fetchError: string | null;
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
  permanentRelayActive: boolean;
  isConnectingGmail: boolean;
  gmailError: string | null;
  defaultRecipientEmail: string;
  // Actions
  retrySync: () => void;
  signInWithGoogle: () => Promise<boolean>;
  signOutAdmin: () => Promise<void>;
  connectGmailAccount: () => Promise<{ ok: boolean; email?: string; error?: string }>;
  disconnectGmail: () => Promise<void>;
  testPermanentRelay: (
    recipientEmail?: string
  ) => Promise<{ ok: boolean; emailedTo?: string; error?: string }>;
  updateRelayRecipientEmail: (
    recipientEmail: string
  ) => Promise<{ ok: boolean; recipientEmail?: string; error?: string }>;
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
  seedStarterCatalogToCloud: (
    onProgress?: (message: string) => void
  ) => Promise<{
    ok: boolean;
    sectorsAdded: number;
    projectsAdded: number;
    sectorsSkipped: number;
    projectsSkipped: number;
    error?: string;
  }>;
  migrateAssetsToCloudinary: (
    onProgress?: (message: string) => void
  ) => Promise<{
    ok: boolean;
    updatedSectors: number;
    updatedProjects: number;
    uploadedImages: number;
    error?: string;
  }>;
  clearErrors: () => void;
}

const PortfolioCmsContext = createContext<PortfolioCmsContextValue | null>(null);

export const PortfolioCmsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [isConnected, setIsConnected] = useState<boolean>(true);
  const [isMutating, setIsMutating] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);

  const [sectorsLoading, setSectorsLoading] = useState<boolean>(true);
  const [projectsLoading, setProjectsLoading] = useState<boolean>(true);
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
  const [permanentRelayActive, setPermanentRelayActive] = useState<boolean>(false);
  const [relayRecipientEmail, setRelayRecipientEmail] = useState<string>(
    DEFAULT_REQUEST_RECIPIENT_EMAIL
  );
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
      .then(
        (
          data: {
            active?: boolean;
            permanent?: boolean;
            connectedEmail?: string | null;
            recipientEmail?: string | null;
          } | null
        ) => {
          if (!mounted || !data) return;
          setBackgroundRelayActive(Boolean(data.active));
          setPermanentRelayActive(Boolean(data.permanent));
          if (data.active && data.connectedEmail) {
            setConnectedGmailEmail((prev) => prev || data.connectedEmail || null);
          }
          if (data.recipientEmail && data.recipientEmail.includes('@')) {
            setRelayRecipientEmail(data.recipientEmail);
          }
        }
      )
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

  // 3. Real-time Firestore subscriptions for sectors & projects (Firestore ONLY — no static fallback)
  // Start public `isPublished == true` queries immediately without waiting for authLoading so mobile renders fast.
  const useAdminCollection = !authLoading && isAdmin;

  useEffect(() => {
    setSectorsLoading(true);
    setProjectsLoading(true);
    setFetchError(null);

    const sectorsQuery = useAdminCollection
      ? collection(db, 'portfolio_sectors')
      : query(collection(db, 'portfolio_sectors'), where('isPublished', '==', true));

    const projectsQuery = useAdminCollection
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
        setSectorsLoading(false);
        setFetchError(null);
        setSyncError(null);
        setIsConnected(true);
        setLastSyncedAt(Date.now());
      },
      (err) => {
        const friendlyMsg = logMobileFirebaseError('portfolio_sectors subscription', err, {
          adminMode: useAdminCollection,
        });
        setSectorsLoading(false);
        setIsConnected(false);
        setFetchError(friendlyMsg);
        setSyncError(friendlyMsg);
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
        setProjectsLoading(false);
        setFetchError(null);
        setSyncError(null);
        setIsConnected(true);
        setLastSyncedAt(Date.now());
      },
      (err) => {
        const friendlyMsg = logMobileFirebaseError('portfolio_projects subscription', err, {
          adminMode: useAdminCollection,
        });
        setProjectsLoading(false);
        setIsConnected(false);
        setFetchError(friendlyMsg);
        setSyncError(friendlyMsg);
      }
    );

    return () => {
      unsubSectors();
      unsubProjects();
    };
  }, [useAdminCollection, retryNonce]);

  const retrySync = useCallback(() => {
    setSectorsLoading(true);
    setProjectsLoading(true);
    setFetchError(null);
    setSyncError(null);
    testConnection().then((ok) => setIsConnected(ok));
    setRetryNonce((n) => n + 1);
  }, []);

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
        logMobileFirebaseError('client_requests subscription', err);
      }
    );

    return () => unsubRequests();
  }, [authLoading, isAdmin, retryNonce]);

  // Derived views strictly from Firestore (no static catalog defaults merged in)
  const basePublishedSectors = useMemo(
    () => mergeSectorsWithOverrides([], remoteSectors, false),
    [remoteSectors]
  );

  const baseAllSectors = useMemo(
    () => mergeSectorsWithOverrides([], remoteSectors, true),
    [remoteSectors]
  );

  const publishedProjects = useMemo(
    () => mergeProjectsWithOverrides([], remoteProjects, basePublishedSectors, false),
    [remoteProjects, basePublishedSectors]
  );

  const allProjects = useMemo(
    () => mergeProjectsWithOverrides([], remoteProjects, baseAllSectors, true),
    [remoteProjects, baseAllSectors]
  );

  // Sync project Remove Background flags onto sector card thumbnails automatically
  const publishedSectors = useMemo(
    () => applyProjectBgRemovalToSectors(basePublishedSectors, publishedProjects),
    [basePublishedSectors, publishedProjects]
  );

  const allSectors = useMemo(
    () => applyProjectBgRemovalToSectors(baseAllSectors, allProjects),
    [baseAllSectors, allProjects]
  );

  const isLoadingPortfolio = sectorsLoading || projectsLoading;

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
    if (!permanentRelayActive) {
      setConnectedGmailEmail(null);
      setBackgroundRelayActive(false);
    }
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
  }, [permanentRelayActive]);

  const updateRelayRecipientEmail = useCallback(
    async (
      recipientEmail: string
    ): Promise<{ ok: boolean; recipientEmail?: string; error?: string }> => {
      const clean = recipientEmail.trim();
      if (!auth.currentUser) {
        return { ok: false, error: 'Admin sign-in required.' };
      }
      try {
        const idToken = await auth.currentUser.getIdToken();
        const res = await fetch('/api/gmail-relay/recipient', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ recipientEmail: clean }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          recipientEmail?: string;
          error?: string;
        } | null;
        if (!res.ok || !data?.ok) {
          return { ok: false, error: data?.error || 'Could not update target email.' };
        }
        setRelayRecipientEmail(data.recipientEmail || clean);
        return { ok: true, recipientEmail: data.recipientEmail || clean };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to save target email.',
        };
      }
    },
    []
  );

  const testPermanentRelay = useCallback(
    async (
      recipientEmail?: string
    ): Promise<{ ok: boolean; emailedTo?: string; error?: string }> => {
      if (!auth.currentUser) {
        return { ok: false, error: 'Admin sign-in required.' };
      }
      setIsMutating(true);
      setGmailError(null);
      try {
        const idToken = await auth.currentUser.getIdToken();
        const res = await fetch('/api/gmail-relay/test', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ recipientEmail: recipientEmail?.trim() || undefined }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          emailedTo?: string;
          error?: string;
        } | null;
        if (!res.ok || !data?.ok) {
          const msg = data?.error || 'Permanent Gmail SMTP test failed.';
          setGmailError(msg);
          return { ok: false, error: msg };
        }
        return { ok: true, emailedTo: data.emailedTo };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Permanent Gmail SMTP test failed.';
        setGmailError(msg);
        return { ok: false, error: msg };
      } finally {
        setIsMutating(false);
      }
    },
    []
  );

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
      const targetEmail = recipientEmail.trim() || relayRecipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL;

      // Priority 1: Use Permanent 24/7 Server Gmail SMTP Relay (works without OAuth re-login)
      if (permanentRelayActive && auth.currentUser) {
        setIsMutating(true);
        setGmailError(null);
        try {
          const idToken = await auth.currentUser.getIdToken();
          const res = await fetch('/api/gmail-relay/send-record', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ record: req, recipientEmail: targetEmail }),
          });
          const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            messageId?: string;
            error?: string;
          } | null;
          if (!res.ok || !data?.ok) {
            throw new Error(data?.error || 'Permanent server Gmail relay send failed.');
          }
          const msgId = String(data.messageId || 'smtp-sent').slice(
            0,
            CLIENT_REQUEST_LIMITS.GMAIL_ID_MAX
          );
          const updatedRecord: ClientRequestRecord = {
            ...req,
            status: 'emailed',
            emailStatus: 'sent',
            emailedTo: targetEmail,
            gmailMessageId: msgId,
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
              gmailMessageId: msgId,
              emailError: '',
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
          return { ok: true, messageId: msgId };
        } catch (err) {
          const errorMsg =
            err instanceof Error ? err.message : 'Failed to send email via permanent server relay.';
          setGmailError(errorMsg);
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
      }

      if (!token) {
        const msg = 'Connect your Google account with Gmail permissions before sending.';
        setGmailError(msg);
        return { ok: false, error: msg };
      }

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
    [gmailAccessToken, isAdmin, permanentRelayActive, relayRecipientEmail]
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

  // CRUD: Delete Sector directly from Firestore
  const deleteSector = useCallback(
    async (sectorId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || !isAdmin) {
        return { ok: false, error: 'Admin sign-in required.' };
      }
      const docPath = `portfolio_sectors/${sectorId}`;
      const docRef = doc(db, 'portfolio_sectors', sectorId);
      setIsMutating(true);
      try {
        await deleteDoc(docRef);
        return { ok: true };
      } catch (err) {
        logMobileFirebaseError('Delete sector', err, { docPath });
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to delete sector.',
        };
      } finally {
        setIsMutating(false);
      }
    },
    [authUser, isAdmin]
  );

  const revertSectorToDefault = useCallback(
    async (sectorId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || !isAdmin) {
        return { ok: false, error: 'Admin sign-in required.' };
      }
      setIsMutating(true);
      try {
        await deleteDoc(doc(db, 'portfolio_sectors', sectorId));
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to remove sector document.',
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

  // CRUD: Delete Project directly from Firestore
  const deleteProject = useCallback(
    async (projectId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || !isAdmin) {
        return { ok: false, error: 'Admin sign-in required.' };
      }
      const docPath = `portfolio_projects/${projectId}`;
      const docRef = doc(db, 'portfolio_projects', projectId);
      setIsMutating(true);
      try {
        await deleteDoc(docRef);
        return { ok: true };
      } catch (err) {
        logMobileFirebaseError('Delete project', err, { docPath });
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to delete project.',
        };
      } finally {
        setIsMutating(false);
      }
    },
    [authUser, isAdmin]
  );

  const revertProjectToDefault = useCallback(
    async (projectId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!authUser || !isAdmin) {
        return { ok: false, error: 'Admin sign-in required.' };
      }
      setIsMutating(true);
      try {
        await deleteDoc(doc(db, 'portfolio_projects', projectId));
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to remove project document.',
        };
      } finally {
        setIsMutating(false);
      }
    },
    [authUser, isAdmin]
  );

  // Batch Seed Sectors (dynamic import so defaults are never bundled eagerly unless needed)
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
      const [{ DEFAULT_PORTFOLIO_SECTORS }, existingSectorsSnap] = await Promise.all([
        import('../utils/portfolioCmsMath.ts'),
        getDocs(collection(db, 'portfolio_sectors')),
      ]);
      const existingSectorIds = new Set<string>(remoteSectorIds);
      existingSectorsSnap.forEach((d) => existingSectorIds.add(d.id));

      const batch = writeBatch(db);
      let written = 0;

      for (const sector of DEFAULT_PORTFOLIO_SECTORS) {
        const canonicalId = slugifyCmsId(sector.id || sector.label, CMS_LIMITS.SECTOR_ID_MAX);
        if (existingSectorIds.has(sector.id) || existingSectorIds.has(canonicalId)) continue;
        let thumbUrl = sector.thumbnail;
        if (thumbUrl && !isCloudinaryUrl(thumbUrl)) {
          try {
            thumbUrl = await uploadDataUrlOrUrlToCloudinary(
              thumbUrl,
              `3drequests/sectors/${canonicalId}`,
              'thumb'
            );
          } catch (uploadErr) {
            logMobileFirebaseError('Cloudinary sector seed upload', uploadErr, {
              sectorId: canonicalId,
            });
          }
        }
        const { payload } = sanitizeSectorPayload({ ...sector, thumbnail: thumbUrl }, authUser.uid);
        if (!payload || existingSectorIds.has(payload.id)) continue;
        const ref = doc(db, 'portfolio_sectors', payload.id);
        batch.set(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        existingSectorIds.add(payload.id);
        written += 1;
      }

      if (written > 0) {
        await batch.commit();
      }
      return { ok: true, count: written };
    } catch (err) {
      const msg = logMobileFirebaseError('Seed default sectors', err);
      return {
        ok: false,
        error: msg,
      };
    } finally {
      setIsMutating(false);
    }
  }, [authUser, isAdmin, remoteSectorIds]);

  // Dynamic-import Starter Catalog Seeder: imports all 217 original starter projects while strictly skipping/preserving any existing Firestore doc IDs
  const seedStarterCatalogToCloud = useCallback(
    async (
      onProgress?: (message: string) => void
    ): Promise<{
      ok: boolean;
      sectorsAdded: number;
      projectsAdded: number;
      sectorsSkipped: number;
      projectsSkipped: number;
      error?: string;
    }> => {
      if (!authUser || !isAdmin) {
        return {
          ok: false,
          sectorsAdded: 0,
          projectsAdded: 0,
          sectorsSkipped: 0,
          projectsSkipped: 0,
          error: 'Admin sign-in required to import catalog to Firebase.',
        };
      }
      setIsMutating(true);
      let sectorsAdded = 0;
      let projectsAdded = 0;
      let sectorsSkipped = 0;
      let projectsSkipped = 0;
      try {
        onProgress?.('Fetching existing Firestore document IDs to preserve your edits...');
        const [
          { DEFAULT_PORTFOLIO_SECTORS },
          { MASTER_STUDIO_PROJECTS },
          existingSectorsSnap,
          existingProjectsSnap,
        ] = await Promise.all([
          import('../utils/portfolioCmsMath.ts'),
          import('../data/masterProjects.ts'),
          getDocs(collection(db, 'portfolio_sectors')),
          getDocs(collection(db, 'portfolio_projects')),
        ]);

        // Union live Firestore IDs (including published, draft, and soft-deleted docs) with local state
        const existingSectorIds = new Set<string>(remoteSectorIds);
        existingSectorsSnap.forEach((d) => existingSectorIds.add(d.id));

        const existingProjectIds = new Set<string>(remoteProjectIds);
        existingProjectsSnap.forEach((d) => existingProjectIds.add(d.id));

        // 1. Sectors (strictly create-only for missing IDs)
        for (const sector of DEFAULT_PORTFOLIO_SECTORS) {
          const canonicalSectorId = slugifyCmsId(sector.id || sector.label, CMS_LIMITS.SECTOR_ID_MAX);
          if (existingSectorIds.has(sector.id) || existingSectorIds.has(canonicalSectorId)) {
            sectorsSkipped += 1;
            continue;
          }
          const sectorRef = doc(db, 'portfolio_sectors', canonicalSectorId);
          const liveSectorSnap = await getDoc(sectorRef);
          if (liveSectorSnap.exists()) {
            existingSectorIds.add(canonicalSectorId);
            sectorsSkipped += 1;
            continue;
          }

          onProgress?.(`Uploading missing sector "${sector.label}" thumbnail to Cloudinary...`);
          let thumbUrl = sector.thumbnail;
          if (thumbUrl && !isCloudinaryUrl(thumbUrl)) {
            thumbUrl = await uploadDataUrlOrUrlToCloudinary(
              thumbUrl,
              `3drequests/sectors/${canonicalSectorId}`,
              'thumb'
            );
          }
          const { payload } = sanitizeSectorPayload({ ...sector, thumbnail: thumbUrl }, authUser.uid);
          if (!payload || existingSectorIds.has(payload.id)) {
            sectorsSkipped += 1;
            continue;
          }
          await setDoc(doc(db, 'portfolio_sectors', payload.id), {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          existingSectorIds.add(payload.id);
          sectorsAdded += 1;
        }

        // 2. Projects (all 217 original starter projects; strictly skip any ID already in Firestore)
        const missingProjects = MASTER_STUDIO_PROJECTS.filter((proj) => {
          const canonicalId = slugifyCmsId(proj.id || proj.title, CMS_LIMITS.PROJECT_ID_MAX);
          return !existingProjectIds.has(proj.id) && !existingProjectIds.has(canonicalId);
        });
        projectsSkipped = MASTER_STUDIO_PROJECTS.length - missingProjects.length;

        for (let mIdx = 0; mIdx < missingProjects.length; mIdx++) {
          const proj = missingProjects[mIdx];
          const originalIndex = MASTER_STUDIO_PROJECTS.indexOf(proj);
          const canonicalProjectId = slugifyCmsId(proj.id || proj.title, CMS_LIMITS.PROJECT_ID_MAX);

          // Double-check live Firestore document existence right before uploading/writing so edits can NEVER be overwritten
          const projectRef = doc(db, 'portfolio_projects', canonicalProjectId);
          const liveProjectSnap = await getDoc(projectRef);
          if (liveProjectSnap.exists()) {
            existingProjectIds.add(canonicalProjectId);
            projectsSkipped += 1;
            continue;
          }

          onProgress?.(
            `Importing missing project ${mIdx + 1}/${missingProjects.length} (preserving ${projectsSkipped} existing): ${proj.title}...`
          );

          const urlCache = new Map<string, string>();
          let heroUrl = '';
          if (proj.heroImage) {
            heroUrl = await uploadDataUrlOrUrlToCloudinary(
              proj.heroImage,
              `3drequests/projects/${canonicalProjectId}`,
              'hero'
            );
            urlCache.set(proj.heroImage, heroUrl);
          }

          const uploadedGallery: string[] = [];
          for (let gIdx = 0; gIdx < (proj.galleryImages || []).length; gIdx++) {
            const gSrc = proj.galleryImages[gIdx];
            if (!gSrc) continue;
            if (urlCache.has(gSrc)) {
              uploadedGallery.push(urlCache.get(gSrc)!);
            } else {
              const gUrl = await uploadDataUrlOrUrlToCloudinary(
                gSrc,
                `3drequests/projects/${canonicalProjectId}`,
                `frame-${gIdx + 1}`
              );
              if (gUrl) {
                urlCache.set(gSrc, gUrl);
                uploadedGallery.push(gUrl);
              }
            }
          }

          const { payload } = sanitizeProjectPayload(
            {
              ...proj,
              heroImage: heroUrl,
              galleryImages: uploadedGallery,
              isPublished: true,
              sortOrder: originalIndex >= 0 ? originalIndex : mIdx,
            },
            authUser.uid,
            sectorLabelLookup
          );
          if (!payload || existingProjectIds.has(payload.id)) {
            projectsSkipped += 1;
            continue;
          }
          await setDoc(doc(db, 'portfolio_projects', payload.id), {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          existingProjectIds.add(payload.id);
          projectsAdded += 1;
        }

        return { ok: true, sectorsAdded, projectsAdded, sectorsSkipped, projectsSkipped };
      } catch (err) {
        const msg = logMobileFirebaseError('Seed starter catalog', err);
        return {
          ok: false,
          sectorsAdded,
          projectsAdded,
          sectorsSkipped,
          projectsSkipped,
          error: msg,
        };
      } finally {
        setIsMutating(false);
      }
    },
    [authUser, isAdmin, remoteSectorIds, remoteProjectIds, sectorLabelLookup]
  );

  // Migrate any existing Firestore portfolio docs that still reference local paths, base64 data URLs, or non-Cloudinary URLs into Cloudinary
  const migrateAssetsToCloudinary = useCallback(
    async (
      onProgress?: (message: string) => void
    ): Promise<{
      ok: boolean;
      updatedSectors: number;
      updatedProjects: number;
      uploadedImages: number;
      error?: string;
    }> => {
      if (!authUser || !isAdmin) {
        return {
          ok: false,
          updatedSectors: 0,
          updatedProjects: 0,
          uploadedImages: 0,
          error: 'Admin sign-in required to migrate assets to Cloudinary.',
        };
      }
      setIsMutating(true);
      let updatedSectors = 0;
      let updatedProjects = 0;
      let uploadedImages = 0;

      try {
        for (const sector of allSectors) {
          if (!sector.thumbnail || isCloudinaryUrl(sector.thumbnail)) continue;
          onProgress?.(`Uploading sector thumbnail to Cloudinary: ${sector.label}...`);
          const url = await uploadDataUrlOrUrlToCloudinary(
            sector.thumbnail,
            `3drequests/sectors/${sector.id}`,
            'thumb'
          );
          uploadedImages += 1;
          const { payload } = sanitizeSectorPayload({ ...sector, thumbnail: url }, authUser.uid);
          if (payload) {
            await updateDoc(doc(db, 'portfolio_sectors', sector.id), {
              thumbnail: payload.thumbnail,
              updatedBy: authUser.uid,
              updatedAt: serverTimestamp(),
            });
            updatedSectors += 1;
          }
        }

        for (let i = 0; i < allProjects.length; i++) {
          const project = allProjects[i];
          const needsHero = Boolean(project.heroImage && !isCloudinaryUrl(project.heroImage));
          const needsGallery = (project.galleryImages || []).some(
            (img) => Boolean(img && !isCloudinaryUrl(img))
          );
          if (!needsHero && !needsGallery) continue;

          onProgress?.(
            `Uploading assets to Cloudinary for project ${i + 1}/${allProjects.length}: ${project.title}...`
          );

          let nextHero = project.heroImage;
          const urlMap = new Map<string, string>();

          if (needsHero && project.heroImage) {
            nextHero = await uploadDataUrlOrUrlToCloudinary(
              project.heroImage,
              `3drequests/projects/${project.id}`,
              'hero'
            );
            urlMap.set(project.heroImage, nextHero);
            uploadedImages += 1;
          }

          const nextGallery: string[] = [];
          for (let gIdx = 0; gIdx < (project.galleryImages || []).length; gIdx++) {
            const gSrc = project.galleryImages[gIdx];
            if (!gSrc) continue;
            if (isCloudinaryUrl(gSrc)) {
              nextGallery.push(gSrc);
            } else if (urlMap.has(gSrc)) {
              nextGallery.push(urlMap.get(gSrc)!);
            } else {
              const gUrl = await uploadDataUrlOrUrlToCloudinary(
                gSrc,
                `3drequests/projects/${project.id}`,
                `frame-${gIdx + 1}`
              );
              urlMap.set(gSrc, gUrl);
              nextGallery.push(gUrl);
              uploadedImages += 1;
            }
          }

          const { payload } = sanitizeProjectPayload(
            { ...project, heroImage: nextHero, galleryImages: nextGallery },
            authUser.uid,
            sectorLabelLookup
          );
          if (payload) {
            await updateDoc(doc(db, 'portfolio_projects', project.id), {
              heroImage: payload.heroImage,
              galleryImages: payload.galleryImages,
              updatedBy: authUser.uid,
              updatedAt: serverTimestamp(),
            });
            updatedProjects += 1;
          }
        }

        return { ok: true, updatedSectors, updatedProjects, uploadedImages };
      } catch (err) {
        const msg = logMobileFirebaseError('Cloudinary asset migration', err);
        return {
          ok: false,
          updatedSectors,
          updatedProjects,
          uploadedImages,
          error: msg,
        };
      } finally {
        setIsMutating(false);
      }
    },
    [authUser, isAdmin, allSectors, allProjects, sectorLabelLookup]
  );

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
    sectorsLoading,
    projectsLoading,
    isLoadingPortfolio,
    fetchError,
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
    permanentRelayActive,
    isConnectingGmail,
    gmailError,
    defaultRecipientEmail: relayRecipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL,
    retrySync,
    signInWithGoogle,
    signOutAdmin,
    connectGmailAccount,
    disconnectGmail,
    testPermanentRelay,
    updateRelayRecipientEmail,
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
    seedStarterCatalogToCloud,
    migrateAssetsToCloudinary,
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
