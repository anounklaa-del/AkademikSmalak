# Security Specification — Administrasi Guru SMA Negeri 1 Alalak (Firebase)

## 1. Data Invariants
1. **Master Identity & Admin Bootstrap**: Only `anounklaa@gmail.com` (verified Google email) or documents inside `/admins/{uid}` possess Admin Sekolah privileges. Self-assignment of `role: 'admin'` in `/userBindings/{uid}` by non-admin users is strictly forbidden.
2. **Teacher Pre-Registration & Binding**: Teachers cannot self-register. Admin creates `/teacherProfiles/{id}` with the teacher's verified Google email, subject, and assigned `classIds`. On sign-in, a teacher can only claim `authUid` on their own matching email profile once (`authUid == ''`) and bind `/userBindings/{uid}` referencing that active `teacherProfiles` record.
3. **Class & Student Isolation**: `/classes` and `/students` store `teacherEmails` synchronized by Admin. Non-admin teachers cannot `get` or `list` students or classes they are not assigned to.
4. **Per-Teacher Private Domain Isolation**: All 20 teacher administration collections (`uploadedFiles`, `academicCalendars`, `effectiveWeeks`, `curriculumDocs`, `teachingSchedules`, `teachingJournals`, `attendances`, `attitudeNotes`, `learningMaterials`, `questionBank`, `examBlueprints`, `rubrics`, `grades`, `gradingKkmSettings`, `labSchedules`, `labGuides`, `labInventory`, `labDamageLogs`, `labRules`, `teacherDocuments`) enforce `ownerUid == request.auth.uid` on read, list, create, update, and delete, plus `isActiveTeacher()` on writes.
5. **Temporal & Schema Integrity**: Every document enforces strict `hasAll` + `hasOnly` keys on create, `affectedKeys().hasOnly()` on update, bounded string lengths, bounded list sizes, and server-side `request.time` timestamps (`createdAt`, `updatedAt`).
6. **Terminal State Locking**: Resolved lab damage reports (`labDamageLogs` with `status == 'Selesai'`) cannot be altered by non-admins.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Admin Spoof**: Sign-in token claims `email: "anounklaa@gmail.com"` with `email_verified: false` attempting to list `teacherProfiles` -> `PERMISSION_DENIED`.
2. **Self-Promotion to Admin**: Verified teacher `guru1@gmail.com` attempting to write `/userBindings/{uid}` with `{ role: "admin" }` or `/admins/{uid}` -> `PERMISSION_DENIED`.
3. **Owner Hijack on Create**: Teacher A creating a `teachingJournals` doc with `ownerUid: "<teacherB_uid>"` -> `PERMISSION_DENIED`.
4. **Cross-Teacher Student Scraping**: Teacher A attempting `list` on `/students` without filtering to `teacherEmails` containing Teacher A's email -> `PERMISSION_DENIED`.
5. **Cross-Teacher Grade Tampering**: Teacher A attempting `update` or `delete` on `/grades/{teacherB_student_year}` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection**: Teacher A creating `/academicCalendars/{id}` with an extra ghost key `isApproved: true` -> `PERMISSION_DENIED`.
7. **Deactivated Teacher Write**: Teacher A marked `isActive: false` in `/userBindings/{uid}` attempting to create `/attendances/{id}` -> `PERMISSION_DENIED`.
8. **ID Poisoning Attack**: Writing a document with a 200-char or symbol-injected doc ID `../evil$id` -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Creating a `/teachingJournals` doc with client-forged `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> `PERMISSION_DENIED`.
10. **Payload Exhaustion (1MB String)**: Creating `/uploadedFiles/{id}` with `dataBase64.size() > 900000` or `/questionBank/{id}` with `questionText.size() > 2000` -> `PERMISSION_DENIED`.
11. **Terminal State Bypass**: Non-admin attempting to reopen `/labDamageLogs/{id}` whose `existing().status == 'Selesai'` back to `'Dilaporkan'` -> `PERMISSION_DENIED`.
12. **Teacher Claim Tampering**: Teacher A updating `/teacherProfiles/{id}` to modify `subjectId`, `classIds`, or `isActive` during first-login claim -> `PERMISSION_DENIED`.
