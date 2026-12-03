# Security Specification — Marbete Digital Picking (Supabase Users + Firestore Rack A)

## 1. Data Invariants
1. **Supabase Credential Isolation**: User accounts, salted password hashes, and RBAC roles live in Supabase `public.warehouse_users`, where direct table `SELECT`/`INSERT`/`UPDATE` by `anon` is revoked; only `SECURITY DEFINER` RPCs (`warehouse_users_login`, `warehouse_users_get`, `warehouse_users_list`, `warehouse_users_create`, `warehouse_users_update`) are exposed and never return password hashes.
2. **In-Memory Session Verification**: Active session state is held strictly in JS/React memory (never stored in `localStorage`/`sessionStorage`) and re-verified against Supabase `warehouse_users_get` before warehouse mutations.
3. **Strict Firestore Schema & Rack A Bounds**: `/locators/{locatorId}` enforces Rack A codes (`A-01-1`..`A-54-99`), integer bounds, zero shadow fields, `createdAt == request.time`, `updatedAt == request.time`, and disables document deletion.
4. **Atomic Location Lock & Movement Integrity**: Every locator creation or location swap atomically syncs `/locatorCodes/{ubicacion}` via `existsAfter`/`getAfter`. Every movement atomically creates `/locators/{locatorId}/movements/mov_<n>` while incrementing `movimientosCount` by `1` and maintaining `saldoResultante == saldoAnterior + cantidad >= 0`.
5. **Immutable Audit Ledger**: `/locators/{locatorId}/movements/{movementId}` strictly forbids `update` and `delete`.

## 2. Verification Cases (All Invalid Payloads Expected: PERMISSION_DENIED)
1. **Direct Supabase User Table Read**: `anon` client queries `/rest/v1/warehouse_users` directly -> denied (`42501`).
2. **Orphan Locator Without Location Lock**: Client writes `/locators/loc_1` without atomically creating `/locatorCodes/A-01-1` -> `PERMISSION_DENIED`.
3. **Duplicate Rack A Location**: Client creates `/locators/loc_2` for an already occupied `/locatorCodes/A-01-1` -> `PERMISSION_DENIED`.
4. **Unaccompanied Movement Without Locator Sync**: Client writes `/locators/loc_1/movements/mov_1` without updating `saldoActual` and `movimientosCount` on `/locators/loc_1` -> `PERMISSION_DENIED`.
5. **Negative Stock / Over-Picking**: Client writes movement with `saldoResultante < 0` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection**: Client creates/updates document with extra ghost field `isVerified: true` -> `PERMISSION_DENIED`.
7. **Client Timestamp Forgery**: Client creates document with `createdAt` different from `request.time` -> `PERMISSION_DENIED`.
8. **Movement History Tampering**: Client attempts `update` or `delete` on `/locators/loc_1/movements/mov_1` -> `PERMISSION_DENIED`.
