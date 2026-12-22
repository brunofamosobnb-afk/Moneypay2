# MONEY PAY — Security Specification (Phase 0)

## 1. Data Invariants

1. **Identity Isolation**: Every user profile (`/users/{uid}`), saved wallet (`/users/{uid}/savedWallets/{id}`), session (`/users/{uid}/sessions/{id}`), transaction (`/transactions/{txId}`), refund (`/refunds/{refundId}`), notification (`/notifications/{notifId}`), and support ticket (`/supportTickets/{ticketId}`) belongs strictly to `ownerId == request.auth.uid`.
2. **No Self-Promoted Admin**: Regular customers cannot write `/admins/{uid}`, cannot set `role: "super_admin"` on `/users/{uid}`, and cannot modify `/config/exchange`, `/config/bankDetails`, `/networks/{id}`, `/rateHistory/{id}`, or `/treasuryWithdrawals/{id}`.
3. **Verified Email Gate**: All authenticated mutations require `request.auth.token.email_verified == true`, preventing email spoofing against the bootstrapped admin account (`brunofamosobnb@gmail.com`).
4. **No Production Fake Credits**: Client-submitted transactions marked `environment == "production"` cannot self-mark as `completed`.
5. **Immutable Audit Logs & Ledger**: `rateHistory` and `auditLogs` are append-only (no update or delete). Transactions cannot change `ownerId`, `createdAt`, `type`, or `idempotencyKey` after creation.
6. **Temporal Integrity**: `createdAt` and `updatedAt` are validated against `request.time`.
7. **Volumetric Bounds**: Every string field enforces strict `.size()` caps and every document ID enforces `^[a-zA-Z0-9_\-]+$` (<= 128 chars).

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Self-Admin Registration**: `POST /users/{uid}` with `{ role: "super_admin", ... }` -> **DENY**
2. **Unverified Admin Spoof**: `PUT /config/exchange` with `email: "brunofamosobnb@gmail.com", email_verified: false` -> **DENY**
3. **Shadow Field Injection**: `POST /transactions/{id}` with extra field `{ isApprovedByBank: true }` -> **DENY**
4. **Cross-User PII Read**: `GET /users/{otherUid}` as normal customer -> **DENY**
5. **Unbounded List Scrape**: `LIST /transactions` without `where('ownerId', '==', uid)` -> **DENY**
6. **Fake Production Deposit Completion**: `POST /transactions/{id}` with `{ environment: "production", status: "completed" }` -> **DENY**
7. **Negative Deposit Amount**: `POST /transactions/{id}` with `{ amountAoa: -50000 }` -> **DENY**
8. **ID Poisoning**: `POST /users/{uid}/savedWallets/{1500_char_junk}` -> **DENY**
9. **Client Timestamp Forgery**: `POST /supportTickets/{id}` with `{ createdAt: "2020-01-01T00:00:00Z" }` -> **DENY**
10. **Customer Approves Own Refund**: `PATCH /refunds/{id}` with `{ status: "approved" }` by non-admin -> **DENY**
11. **Customer Edits Exchange Rate**: `PATCH /config/exchange` with `{ sellRateAoa: 1 }` -> **DENY**
12. **Tampering Immutable Audit Log**: `DELETE /auditLogs/{id}` or `PATCH /rateHistory/{id}` -> **DENY**
