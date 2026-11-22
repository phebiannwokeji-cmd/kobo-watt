# Task 5 approved plan

## Decision record

I approved hard email-verification gating and a 30-day deletion grace period on 9 November 2026.
On the same date, I approved the isolated Task 5 architecture:
- 24-hour absolute session lifetime with a 30-minute idle timeout.
- Hashed session cookie: raw high-entropy token stored only in the HTTP-only cookie, with SHA-256 hash stored in the database.
- Admin action: Role-protected dashboard route and account freeze toggle (`role === 'ADMIN'`), verified with the copied-link test (403 refused).
- State management: In-memory lightweight store carrying identifier state between failed login and password reset without backend round-trip.
- Soft-gating comparison: Branch-based implementation to capture the unchosen flow without diluting the shipped hard-gating posture.
- Purge design: 30-day scheduled purge script that hard-deletes sessions/codes and anonymizes personal identities, keeping immutable payment ledgers for tax compliance.

All approved decisions strictly adhere to pages 29–36 of Ship & Found: Five Assessment Tasks.

## Scope boundary

Task 5 will be built only inside `task-05-sessions-compliance-defence`. I will not edit Task 4 merely to make Task 5 work. Task 5 will use its own application files, database configuration, evidence, and documentation.

I will stop before each database migration or destructive data action and run that command myself. Runtime databases, passwords, verification codes, cookies, and real email addresses must not be committed or placed in evidence.

## Work order

1. Set up the isolated Task 5 application and document the schema before creating data.
2. Build session creation, protected middleware, logout, and hard verification gating.
3. Prove two independent sessions, safe cookie flags, generic login errors, and logout behaviour.
4. Build password reset that removes every existing session.
5. Build soft deletion, the 30-day grace period, an idempotent scheduled purge job, and retention/privacy documents.
6. Add one real state-management use and one role-protected admin action.
7. Produce the required evidence, defects list, interview answers, handbook, and limitations document.
8. Complete the real business-owner interview and publish the required individual decision story. These two pieces cannot be invented.