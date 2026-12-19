# Security Specification & Payload-First Verification

## 1. Data Invariants
- Every document in `accounts`, `account_connections`, `browser_sessions`, `advertisements`, `locations`, `api_tokens`, `activity_logs`, `posting_history`, and `application_settings` must carry an `ownerId` matching `request.auth.uid` (unless modified by a verified admin).
- Passwords (`gmailPasswordEncrypted`, `megaPasswordEncrypted`) are always stored as AES-256-GCM ciphertext strings (`iv:tag:ciphertext`) and never plaintext.
- Document IDs must match `^[a-zA-Z0-9_-]+$` and be <= 128 characters.
- `createdAt` and `updatedAt` timestamps must match `request.time` on create, and `createdAt` + `ownerId` remain immutable on update.
- `users/{userId}` can never self-assign `role: "admin"` during creation or profile update; only `'operator'` is permitted for non-admin users.
- Every `allow list` query enforces `resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read on `accounts`**: `request.auth == null` -> Denied.
2. **Cross-user `get` on `accounts/{id}`**: `request.auth.uid != resource.data.ownerId` -> Denied.
3. **Blanket `list` without `ownerId` filter**: `getDocs(collection(db, 'accounts'))` without `where('ownerId', '==', uid)` -> Denied.
4. **Identity spoofing on `accounts` create**: `ownerId: 'victim_uid'` when `request.auth.uid == 'attacker_uid'` -> Denied.
5. **Shadow field injection on `accounts` create**: extra field `isAdmin: true` or `bypassCaptcha: true` -> Denied by `keys().hasOnly(...)`.
6. **Privilege escalation on `users/{uid}` create**: `role: 'admin'` by non-admin user -> Denied.
7. **Unverified email write**: `request.auth.token.email_verified == false` -> Denied.
8. **Oversized ID poisoning**: document ID > 128 chars or containing `../` or `$` -> Denied by `isValidId()`.
9. **String resource exhaustion (1MB payload)**: `notes` > 500 chars or `title` > 140 chars -> Denied by `.size()` bounds.
10. **Immutable `ownerId` / `createdAt` tampering on update**: changing `ownerId` or `createdAt` -> Denied.
11. **Terminal state bypass on `browser_sessions`**: updating a `Closed` session without admin override -> Denied.
12. **Timestamp spoofing**: setting `createdAt` to a client-chosen past timestamp instead of `request.time` -> Denied.
