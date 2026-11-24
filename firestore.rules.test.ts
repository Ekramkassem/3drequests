/**
 * Firestore Security Rules Adversarial Verification Matrix
 * Maps every Dirty Dozen attack vector in security_spec.md to expected ALLOW/DENY verdicts
 * for /portfolio_sectors/{sectorId}, /portfolio_projects/{projectId}, and /admins/{uid}.
 */

export interface RulesTestCase {
  id: string;
  description: string;
  actor: 'anonymous' | 'nonAdminVerified' | 'unverifiedOwnerEmail' | 'verifiedAdmin';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'ALLOW' | 'DENY';
}

export const FIRESTORE_RULES_TEST_MATRIX: RulesTestCase[] = [
  {
    id: 'DD-01',
    description: 'Anonymous user cannot create a portfolio sector',
    actor: 'anonymous',
    operation: 'create',
    path: '/portfolio_sectors/hacked',
    expected: 'DENY',
  },
  {
    id: 'DD-02',
    description: 'Authenticated non-admin user cannot create a portfolio project',
    actor: 'nonAdminVerified',
    operation: 'create',
    path: '/portfolio_projects/spam-project',
    expected: 'DENY',
  },
  {
    id: 'DD-03',
    description: 'Unverified owner email claim cannot bypass admin check',
    actor: 'unverifiedOwnerEmail',
    operation: 'create',
    path: '/portfolio_sectors/product',
    expected: 'DENY',
  },
  {
    id: 'DD-04',
    description: 'Anonymous user cannot read unpublished draft project',
    actor: 'anonymous',
    operation: 'get',
    path: '/portfolio_projects/draft-01',
    expected: 'DENY',
  },
  {
    id: 'DD-05',
    description: 'Anonymous user cannot list /admins collection',
    actor: 'anonymous',
    operation: 'list',
    path: '/admins',
    expected: 'DENY',
  },
  {
    id: 'DD-06',
    description: 'Non-admin cannot self-register as admin in /admins/{uid}',
    actor: 'nonAdminVerified',
    operation: 'create',
    path: '/admins/stranger-uid',
    payload: { uid: 'stranger-uid', role: 'admin' },
    expected: 'DENY',
  },
  {
    id: 'DD-07',
    description: 'Admin cannot inject undocumented fields into portfolio_sectors',
    actor: 'verifiedAdmin',
    operation: 'create',
    path: '/portfolio_sectors/product',
    payload: { id: 'product', injected: true },
    expected: 'DENY',
  },
  {
    id: 'DD-08',
    description: 'Admin cannot write document with mismatched id field',
    actor: 'verifiedAdmin',
    operation: 'create',
    path: '/portfolio_sectors/product',
    payload: { id: 'wrong-id' },
    expected: 'DENY',
  },
  {
    id: 'DD-09',
    description: 'Admin cannot exceed string length limits on project title',
    actor: 'verifiedAdmin',
    operation: 'create',
    path: '/portfolio_projects/p1',
    payload: { title: 'A'.repeat(200) },
    expected: 'DENY',
  },
  {
    id: 'DD-10',
    description: 'Admin cannot exceed galleryImages array limit (> 20)',
    actor: 'verifiedAdmin',
    operation: 'create',
    path: '/portfolio_projects/p1',
    payload: { galleryImages: Array(25).fill('/portfolio_assets/img.jpg') },
    expected: 'DENY',
  },
  {
    id: 'DD-11',
    description: 'Admin cannot mutate createdAt on update',
    actor: 'verifiedAdmin',
    operation: 'update',
    path: '/portfolio_sectors/product',
    expected: 'DENY',
  },
  {
    id: 'DD-12',
    description: 'Admin cannot spoof updatedBy UID',
    actor: 'verifiedAdmin',
    operation: 'update',
    path: '/portfolio_projects/p1',
    payload: { updatedBy: 'someone-else' },
    expected: 'DENY',
  },
  {
    id: 'OK-01',
    description: 'Anonymous visitor can list and read published portfolio sectors and projects',
    actor: 'anonymous',
    operation: 'list',
    path: '/portfolio_sectors',
    expected: 'ALLOW',
  },
  {
    id: 'OK-02',
    description: 'Verified studio admin can create, update, and delete valid sectors and projects',
    actor: 'verifiedAdmin',
    operation: 'update',
    path: '/portfolio_projects/prj-01-aether-halo',
    expected: 'ALLOW',
  },
  {
    id: 'REQ-01',
    description: 'Anonymous client visitor can submit a valid client request with pending emailStatus and new status',
    actor: 'anonymous',
    operation: 'create',
    path: '/client_requests/req-100001-1700000000',
    payload: {
      status: 'new',
      emailStatus: 'pending',
      emailedTo: 'yosiffathy2012@gmail.com',
    },
    expected: 'ALLOW',
  },
  {
    id: 'REQ-02',
    description: 'Anonymous client visitor cannot read or list /client_requests containing other clients PII',
    actor: 'anonymous',
    operation: 'list',
    path: '/client_requests',
    expected: 'DENY',
  },
  {
    id: 'REQ-03',
    description: 'Anonymous client visitor cannot spoof emailStatus as sent on creation',
    actor: 'anonymous',
    operation: 'create',
    path: '/client_requests/req-100002-1700000000',
    payload: {
      status: 'emailed',
      emailStatus: 'sent',
      gmailMessageId: 'spoofed-id',
    },
    expected: 'DENY',
  },
  {
    id: 'REQ-04',
    description: 'Non-admin authenticated user cannot update or delete client requests',
    actor: 'nonAdminVerified',
    operation: 'update',
    path: '/client_requests/req-100001-1700000000',
    expected: 'DENY',
  },
  {
    id: 'REQ-05',
    description: 'Verified studio admin can list, update Gmail status on, and delete client requests',
    actor: 'verifiedAdmin',
    operation: 'list',
    path: '/client_requests',
    expected: 'ALLOW',
  },
];

