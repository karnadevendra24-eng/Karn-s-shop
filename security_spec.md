# KARN BROTHERS — Firestore Security Specification

## 1. Data Invariants
1. Customer PII (`users/{userId}`) is strictly readable and updatable only by its owner (`uid == request.auth.uid`) or a verified admin.
2. No customer can create, modify, or promote records inside `admins/{adminId}`.
3. Customers cannot set or modify `status: "PAID"`, `finalAmountInr`, or create `entitlements/{id}`.
4. Payment submissions (`paymentSubmissions/{id}`) created by customers must start with `status: "PENDING_VERIFICATION"` and `userId == request.auth.uid`.
5. Storefront `orders`, `entitlements`, and `paymentSubmissions` list queries enforce `resource.data.userId == request.auth.uid` for non-admin callers.
6. Audit logs (`auditLogs/{id}`) are append-only for admins and unreadable/unwritable by customers.
7. All document IDs match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.
8. Unauthenticated callers are denied read and write access to every collection.

## 2. Adversarial Payloads ("Dirty Dozen")
1. Unauthenticated read on `/products/sample-paper-9` -> `PERMISSION_DENIED`
2. Customer A reading `/users/customerB` -> `PERMISSION_DENIED`
3. Customer A creating `/admins/customerA` with `role: "MASTER_ADMIN"` -> `PERMISSION_DENIED`
4. Customer A updating `/users/customerA` with shadow field `isAdmin: true` -> `PERMISSION_DENIED`
5. Customer A creating `/orders/ord1` with `status: "PAID"` -> `PERMISSION_DENIED`
6. Customer A creating `/entitlements/ent1` directly -> `PERMISSION_DENIED`
7. Customer A reading `/orders/ord-belonging-to-B` -> `PERMISSION_DENIED`
8. Customer A listing `/orders` without `userId == uid` constraint -> `PERMISSION_DENIED`
9. Spoofed admin email with `email_verified: false` reading `/auditLogs` -> `PERMISSION_DENIED`
10. Document ID exceeding 128 chars or containing invalid chars -> `PERMISSION_DENIED`
11. Customer creating `/paymentSubmissions/ps1` with `status: "APPROVED"` -> `PERMISSION_DENIED`
12. Customer deleting `/products/prod1` or modifying `/storeSettings/main` -> `PERMISSION_DENIED`
