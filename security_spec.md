# Security Specification — 3D Requests Studio CMS

## Phase 0: Data Invariants & Trust Boundaries

1. **Identity & Role Matrix**:
   - **Public Visitors (`request.auth == null` or non-admin authenticated user)**:
     - Read-only access (`get`, `list`) strictly to published portfolio records (`resource.data.isPublished == true`) in `/portfolio_sectors/{sectorId}` and `/portfolio_projects/{projectId}`.
     - Zero access to draft/unpublished items (`isPublished == false`).
     - Zero read or write access to `/admins/{uid}` or any undocumented path.
     - Zero read, list, update, or delete access to `/client_requests/{requestId}` (PII isolation: client names, emails, and narratives are strictly admin-readable).
     - Append-only `create` access to `/client_requests/{requestId}` strictly with `status == 'new'`, `emailStatus == 'pending'`, valid email format, server timestamps, and strict length bounds.
     - Zero write access (`create`, `update`, `delete`) to `/portfolio_sectors`, `/portfolio_projects`, or `/admins`.
   - **Verified Studio Admin (`isAdmin()`)**:
     - Must be authenticated (`request.auth != null`) with a verified email (`request.auth.token.email_verified == true`), AND either:
       - Matches the primary studio owner email (`yosiffathy2020@gmail.com`), OR
       - Has an existing admin record at `/admins/$(request.auth.uid)` with `data.role == 'admin'`.
     - Full read/create/update/delete access to `/portfolio_sectors/{sectorId}`, `/portfolio_projects/{projectId}`, `/admins/{uid}`, and `/client_requests/{requestId}`, subject to strict schema, size, key-whitelist, and server timestamp validation.
2. **Ownership & Integrity Invariants**:
   - Document `id` field MUST equal the Firestore path parameter (`sectorId`, `projectId`, or `requestId`) and match `^[a-zA-Z0-9_-]+$`.
   - `updatedBy` MUST equal `request.auth.uid` on every admin CMS write.
   - `createdAt` MUST equal `request.time` on `create` and MUST remain immutable (`incoming().createdAt == existing().createdAt`) on `update`.
   - `updatedAt` MUST equal `request.time` on both `create` and `update`.
   - Every map uses `keys().hasOnly(...)` and `affectedKeys().hasOnly(...)` so arbitrary unlisted fields are rejected.
   - Every string and list has explicit upper-bound `.size()` limits to prevent document-bloat DoS.
3. **Catch-All Default Deny**:
   - `match /{document=**} { allow read, write: if false; }` denies all unlisted paths by default.

## Dirty Dozen Adversarial Attack Payloads

1. **Unauthenticated Sector Create**: `auth: null`, `create /portfolio_sectors/hacked` -> **DENIED**.
2. **Non-Admin Authenticated Project Write**: `auth: { uid: 'stranger', token: { email: 'stranger@example.com', email_verified: true } }`, `create /portfolio_projects/spam` -> **DENIED**.
3. **Unverified Admin Email Spoof**: `auth: { uid: 'spoof', token: { email: 'yosiffathy2020@gmail.com', email_verified: false } }`, `create /portfolio_sectors/product` -> **DENIED**.
4. **Public Read of Unpublished Draft Project**: `auth: null`, `get /portfolio_projects/draft-1` (`isPublished: false`) -> **DENIED**.
5. **Public Enumeration of `/admins` or `/client_requests`**: `auth: null`, `list /admins` or `list /client_requests` -> **DENIED**.
6. **Privilege Escalation via `/admins/{uid}` Self-Creation**: non-admin `create /admins/stranger` with `{ role: 'admin' }` -> **DENIED**.
7. **Schema Poisoning / Extra Unlisted Keys**: admin `create /portfolio_sectors/product` with extra field `injectedScript: true` or visitor `create /client_requests/r1` with extra key -> **DENIED**.
8. **ID Path Mismatch / Path Traversal**: admin `create /portfolio_sectors/product` with `id: "other-id"` or `sectorId: "../admin"` -> **DENIED**.
9. **Oversized String DoS**: admin `create /portfolio_projects/p1` with `title` > 140 chars or `projectDescription` > 4000 chars -> **DENIED**.
10. **Oversized List DoS**: admin `create /portfolio_projects/p1` with `galleryImages.size() > 20` or `addons.size() > 20` -> **DENIED**.
11. **Timestamp Forgery / Backdating**: `create` with `createdAt` != `request.time`, or `update` mutating `createdAt` -> **DENIED**.
12. **State Spoofing on Public Request Intake**: anonymous `create /client_requests/req-1` with `status: 'emailed'` or `emailStatus: 'sent'` -> **DENIED**.
