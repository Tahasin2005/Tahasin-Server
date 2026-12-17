# Tahasin Server Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Only Tahasin's verified owner account (`request.auth != null && request.auth.token.email == 'tahasinahammed58@gmail.com' && request.auth.token.email_verified == true`) may access any document under `/users/{userId}/**` where `userId == request.auth.uid`.
2. Every document in `folders`, `notes`, `automations`, `agent_tasks`, `ai_personas`, and `settings` MUST carry `ownerId == request.auth.uid`.
3. `ownerId` and `createdAt` (where present) are immutable after creation.
4. All document IDs (`userId`, `folderId`, `noteId`, `automationId`, `taskId`, `personaId`, `settingId`) must pass `isValidId()` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
5. Every string field is strictly size-bounded and arrays (`hashtags`) are bounded (`size() <= 30`) with element type verification.
6. Catch-all default deny `match /{document=**} { allow read, write: if false; }` blocks all unlisted paths.

## 2. Dirty Dozen Attack Payloads (All Must Return PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/{uid}/notes/n1`.
2. Authenticated non-owner (`attacker@gmail.com`) read/write to `/users/{uid}/notes/n1`.
3. Unverified email spoof (`email == 'tahasinahammed58@gmail.com'`, `email_verified == false`).
4. Cross-UID write: owner UID `A` writing to `/users/B/notes/n1`.
5. Identity spoof: `ownerId: 'other_uid'` in incoming `NoteDocument` create payload.
6. Shadow field injection: adding `isAdmin: true` or `ghostField: 'x'` to `NoteDocument` create or update.
7. Oversized ID poisoning: 200-character document ID with invalid characters (`../../evil`).
8. Oversized string DoW attack: `title` > 240 chars or `content` > 100000 chars.
9. Immutable field tampering: changing `ownerId` or `createdAt` on `NoteDocument` update.
10. Unbounded array attack: `hashtags` array with 50 items or non-string first element `[123]`.
11. Invalid enum value: `platform: 'InvalidPlatform'` or `status: 'Hacked'` on `SocialAutomationItem`.
12. Unauthorized setting document ID: writing to `/users/{uid}/settings/arbitrary_doc` instead of `security` or `drive_routing`.
