---
name: Group / Family Package System
description: Architecture and data model for group memberships — what columns were added, how linking works, and where the UI lives.
---

## Data model

**Two columns on `members`:**
- `group_id` (text, nullable) — shared group ID for all members in a group. Set to the primary payer's own `id`.
- `primary_payer_id` (text, nullable) — points to the primary payer's `id`. NULL = this member IS the primary payer.

**Two columns on `applications`:**
- `primary_payer_role` — 'primary' | 'sub-member'
- `primary_payer_ref` — phone number or full name the sub-member typed for their primary payer

**Three columns on `packages`:**
- `package_type` — 'individual' (default) | 'group'
- `min_members` (int, default 1)
- `max_members` (int, nullable — NULL = unlimited)

## Package seed

`ensureSeed()` in `routes/packages.ts` inserts all 8 packages by ID if they don't exist (idempotent). Group packages: pkg_family_two, pkg_family_four, pkg_group_10_20, pkg_group_20plus. Prices are editable from the Packages admin tab.

## Linking logic

`PATCH /api/members/group-link` — link: sets `groupId = primaryId, primaryPayerId = primaryId` on each sub; also sets `groupId = primaryId` on the primary payer themselves. Unlink: sets both columns to NULL; if no subs remain, clears primary's own groupId.

`POST /applications/:id/approve` — accepts optional `primaryMemberId`; if provided, links the new member as a sub.

## UI entry points

- **QR join form** (`pages/join.tsx` Step 2): packages split into Individual / Group & Family sections; group selection reveals role toggle + primaryPayerRef field.
- **ApproveDialog** (`qr-studio-tab.tsx`): if `app.primaryPayerRole === 'sub-member'`, shows a member-search panel to identify and confirm the primary payer before approval.
- **Group Linker tab** (`components/dashboard/group-linker-tab.tsx`): staff can manually search+link+unlink any combination; live roster shows current group state.

**Why:** No new table was needed; two nullable text columns on `members` suffice and keep queries simple.

## Renewal behavior

Selecting a group package renews the full group resolved through `groupId`; the package, dates, and renewal history are updated for every member, while payment revenue is recorded only on the primary payer.

Selecting an individual or walk-in package renews only the initiating member and removes them from the group. If the primary payer leaves, dissolve the old group without changing the remaining members' package or expiry dates.

**Why:** Members must be able to move from a group package to an individual package without registering again, while avoiding duplicate revenue and orphaned group links.

**How to apply:** Keep public requests, staff renewals, and Paystack activation on the shared membership activation flow so package type determines whether the renewal affects the group or only the initiating member.
