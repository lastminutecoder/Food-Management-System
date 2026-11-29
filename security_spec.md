# Security Specification & TDD Plan — BAUST National CSE Fest 2027 Food Management System

## 1. Data Invariants
1. **Single-Use Terminal Token State**: Once a `/tokens/{tokenId}` document transitions from `Pending` to `Collected`, no non-admin operator may revert or re-collect it (`existing().status == 'Pending' && incoming().status == 'Collected'`).
2. **Actor Attribution**: Every `/collections/{collectionId}` and `/auditLogs/{logId}` write must bind `operatorUid` / `actorUid` to `request.auth.uid`.
3. **PII Isolation**: User profile documents in `/users/{uid}` containing email addresses are readable only by the profile owner or verified Admins.
4. **First-Time Super Admin Lock & Zero Hardcoded Defaults**: The `/system_config/super_admin` document can be created at most once when `!exists(/system_config/super_admin)` and `superAdminUid == request.auth.uid`, and can never be updated or deleted thereafter. Unregistered users can never self-assign any role (no default `Counter Operator` fallback).
5. **Path & Payload Bounds**: Every document ID must match `^[a-zA-Z0-9_\-]+$` with length <= 128, and all string fields have strict upper bounds.

## 2. The "Dirty Dozen" Attack Payloads
1. **Unauthenticated Token Read**: `GET /tokens/TKN-001` with `request.auth == null` -> `PERMISSION_DENIED`
2. **Self-Role Escalation**: `CREATE /users/attacker` with `{ role: "super_admin" }` after `system_config/super_admin` exists -> `PERMISSION_DENIED`
3. **Shadow Field Injection**: `CREATE /tokens/t1` with `{ ...validFields, isBypassed: true }` -> `PERMISSION_DENIED`
4. **Duplicate Collection Replay**: `UPDATE /tokens/t1` where `existing().status == 'Collected'` -> `PERMISSION_DENIED`
5. **Audit Log Tampering**: `UPDATE /auditLogs/log1` or `DELETE /auditLogs/log1` -> `PERMISSION_DENIED`
6. **Collection Ledger Forgery**: `CREATE /collections/c1` with `operatorUid != request.auth.uid` -> `PERMISSION_DENIED`
7. **PII Blanket Scraping**: `GET /users/otherUid` by non-admin operator -> `PERMISSION_DENIED`
8. **ID Poisoning**: `CREATE /tokens/invalid$id!with/slash` or 2KB string ID -> `PERMISSION_DENIED`
9. **Client Timestamp Spoofing**: `CREATE /auditLogs/log1` with invalid/oversized `createdAt` -> `PERMISSION_DENIED`
10. **Non-Admin Settings Override**: `UPDATE /settings/global` by `counter_operator` -> `PERMISSION_DENIED`
11. **Super Admin Lock Overwrite**: `UPDATE` or `DELETE` on `/system_config/super_admin`, or `CREATE` when already exists -> `PERMISSION_DENIED`
12. **Blanket Unfiltered List on Users / Registered Emails**: `LIST /users` by non-admin or `LIST /registered_emails` -> `PERMISSION_DENIED`
