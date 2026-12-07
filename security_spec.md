# Security Specification — إدارة الشقق (Private Closed System)

## 1. Data Invariants
1. **Closed System**: No anonymous or self-registered outsider may create a `users` profile or read/write any collection. Only the bootstrapped Manager (`dipale220@gmail.com`) or active users created by a Manager may access operational collections.
2. **PII & Financial Isolation**: Customer names, phone numbers, booking prices, expenses, receipt images, and full audit logs exist exclusively in `bookings`, `expenses`, `platforms`, and `operationLogs`, all of which deny `read` access to Workers.
3. **Strict Apartment Separation**: `apartments` documents never store customer names, phones, or prices. Workers can only transition an apartment from `cleaning` to `available` (or trigger time-expired `reserved` -> `cleaning`) without modifying structural metadata (`name`, `placeId`).
4. **Immutable Audit Trail**: `operationLogs` cannot be updated or deleted by anyone (not even workers), and workers can only append `cleaning_completed` entries attributed to their own `request.auth.uid`.
5. **Relational & Temporal Integrity**: All `createdAt` / `updatedAt` timestamps must match `request.time`; document IDs must match `^[a-zA-Z0-9_\-]+$` with bounded lengths.

## 2. The "Dirty Dozen" Attack Payloads
1. Unauthenticated read on `/apartments/apt_1` -> `PERMISSION_DENIED`
2. Unregistered authenticated outsider creating `/users/{uid}` with `role: 'manager'` -> `PERMISSION_DENIED`
3. Active Worker updating own `/users/{uid}` to `role: 'manager'` -> `PERMISSION_DENIED`
4. Disabled Worker (`active: false`) reading `/apartments` -> `PERMISSION_DENIED`
5. Active Worker reading `/bookings` (customer PII & prices) -> `PERMISSION_DENIED`
6. Active Worker reading `/expenses` (financial costs) -> `PERMISSION_DENIED`
7. Active Worker reading or deleting `/operationLogs` -> `PERMISSION_DENIED`
8. Active Worker creating or deleting `/places/{placeId}` or `/apartments/{aptId}` -> `PERMISSION_DENIED`
9. Active Worker injecting ghost field `isAdmin: true` while completing cleaning -> `PERMISSION_DENIED`
10. Active Worker modifying `apartments.name` or `apartments.placeId` during cleaning completion -> `PERMISSION_DENIED`
11. Manager or Worker forging `createdAt` with a client timestamp != `request.time` -> `PERMISSION_DENIED`
12. Unverified email spoofing `dipale220@gmail.com` with `email_verified: false` -> `PERMISSION_DENIED`
