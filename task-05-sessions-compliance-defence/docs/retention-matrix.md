# Data Retention Matrix & Statutory Compliance — Kobo Watt

This document governs the retention, pseudonymisation, and scheduled purging of customer and transactional data within Kobo Watt under the **Nigeria Data Protection Act (NDPA 2023)** and international standards (GDPR Article 17 Right to Erasure).

---

## 1. Column-by-Column Retention Schedule

| Table | Column | Lifecycle Status | Basis / Justification | Retention Duration |
|---|---|---|---|---|
| `accounts` | `id` | **Retained** | Primary surrogate key referenced by financial ledgers (`payments.account_id`). | Permanent (immutable ledger link). |
| `accounts` | `email` | **Purged & Anonymized** | PII under NDPA. Replaced with unique synthetic hash (`deleted_<id>_<hash>@erased.local`) on purge. | 30 days (grace period), then overwritten. |
| `accounts` | `password_hash` | **Purged** | Authentication credential; no retention justification post-deletion. Replaced with `'DELETED'`. | Purged immediately at end of 30-day grace. |
| `accounts` | `full_name` | **Purged** | Direct personal identifier. Overwritten with `'Deleted Customer'`. | 30 days (grace period), then overwritten. |
| `accounts` | `phone` | **Purged** | Direct personal identifier. Overwritten with `'0000000000'`. | 30 days (grace period), then overwritten. |
| `accounts` | `service_address`| **Purged** | Physical location data. Overwritten with `'REDACTED'`. | 30 days (grace period), then overwritten. |
| `accounts` | `is_verified` | **Retained** | Integrity marker of registration workflow history. | Permanent. |
| `accounts` | `account_status` | **Retained** | State machine audit trail; transitions to `'PURGED'`. | Permanent. |
| `accounts` | `role` | **Retained** | Authorization role history (`'CUSTOMER'`). | Permanent. |
| `accounts` | `is_banned` | **Retained** | Security marker; set to `true` to block re-activation. | Permanent. |
| `accounts` | `scheduled_for_deletion_at` | **Retained** | Legal audit proof of customer's deletion request timestamp. | 7 years (NDPA compliance audit). |
| `accounts` | `deletion_grace_until` | **Retained** | Legal audit proof of grace period calculation. | 7 years (NDPA compliance audit). |
| `accounts` | `terms_accepted_at` | **Retained** | Evidentiary contract acceptance record. | 7 years (statutory limitation for contract claims). |
| `sessions` | `all columns` | **Purged** | Ephemeral access tokens. Revoked immediately on deletion request; wiped completely in purge job. | Dropped immediately on request. |
| `verification_codes`| `all columns` | **Purged** | Ephemeral authentication challenges. | Wiped during purge job. |
| `password_reset_tokens`| `all columns` | **Purged** | Ephemeral password reset tokens. Inactive/superseded on request; wiped completely during final purge job. | Wiped during purge job. |
| `payments` | `all columns` | **Retained Permanently** | Statutory fiscal record required under Nigerian Companies and Allied Matters Act (CAMA 2020) and Federal Inland Revenue Service (FIRS) tax requirements. Retained down to the exact kobo. | Permanent (minimum 7 years by law; retained permanently for ledger integrity). |
| `payment_logs`| `all columns` | **Retained** | Append-only payment journey and provider-verification record for reconciliation, fraud monitoring, dispute resolution, and audit investigation. Account FK is set to NULL if an account is physically removed, or points to an anonymized account. | 7 years (financial audit & tax limitation). |
| `knowledge_chunks`| `all columns` | **Retained** | System technical documentation; contains no personal data. | Indefinite. |

---

## 2. Backup Synchronization & Storage Location

**Status: not implemented in this assessment.** There is no backup job, encrypted bucket, or restore procedure in the Task 5 code. The paragraph below states the production policy this design requires; it must not be read as a claim about the current prototype.

- **Required storage architecture:** Encrypted AES-256 backups in an off-site S3-compatible cold object store, in an African regional availability zone such as `af-south-1`, with access restricted to the operations role.
- **Required synchronization interval:** Differential WAL (Write-Ahead Logging) backups every 60 minutes; full database snapshots every 24 hours at 02:00 WAT. The live database is the source of truth; the backup is a copy with its own expiry clock.
- **Required erasure propagation in backups:**
  Under NDPA and GDPR guidance, indefinitely restorable personal data in backups defeats the deletion promise. The production policy would enforce a **35-day backup rotation lifecycle**:
  1. Any snapshot older than 35 days is destroyed by the object-store lifecycle rule.
  2. Because the deletion grace period is 30 days and the purge job runs daily, personal data purged from the live database falls out of all encrypted backup archives within at most 35 days, without binary surgery on immutable archives.
  3. If a disaster-recovery restore brings back a snapshot taken during the 30-day grace period, the cleanup job re-evaluates `deletionGraceUntil` and re-purges any account whose grace period has expired.

The honest gap is that a 35-day rotation only bounds the exposure window; it does not delete a specific data subject's rows from an existing snapshot on demand. A lawyer could argue that a restore performed on day 34 briefly revives data that should already be erased. Resolving that needs either a documented restore-and-repurge procedure or a shorter backup window with a tested restore drill. Neither has been built or tested here.

---

## 3. The Statutory Conflict: Right to Erasure vs. Financial Retention

A fundamental legal conflict exists between two competing statutory mandates:
1. **The Right to Erasure (NDPA 2023 Section 34 / GDPR Article 17):**
   The data subject has the right to demand complete deletion of their personal data without undue delay.
2. **Statutory Financial Retention Obligation (CAMA 2020 & FIRS Tax Regulations):**
   Commercial entities operating payment and utility billing services are legally mandated to retain books of account, financial transactions, and invoice receipts for a minimum of **six to seven years** to support tax investigations, anti-money laundering (AML) audits, and dispute settlement.

### Which Wins, and on What Basis?
**The statutory tax and financial retention obligation wins over the right to erasure for monetary transaction records.**

Under NDPA Section 34(2) and GDPR Article 17(3)(b), the right to erasure explicitly does not apply where processing is necessary *"for compliance with a legal obligation which requires processing by law"* or *"for the establishment, exercise or defence of legal claims"*.

Therefore:
- Kobo Watt **refuses** to delete rows in the `payments` or `payment_logs` tables.
- Instead, Kobo Watt satisfies both obligations through **selective anonymisation**: all direct personal identifiers (name, phone, address, email) are scrubbed from the `accounts` record, while the numeric surrogate `id` and immutable payment amount, reference, and timestamp are preserved in the financial ledger.

---

## 4. Anonymisation Against Deletion

### Why Anonymisation is Legally Sufficient
Both the NDPA 2023 and GDPR define "personal data" as information relating to an *identified or identifiable natural person*. 

When data is irreversibly scrubbed and pseudonymised such that the individual can no longer be identified directly or indirectly by any party—including Kobo Watt—the remaining records cease to be "personal data" and become **anonymised aggregate data**. 

Anonymised data is exempt from data protection erasure requests because it no longer represents an individual's privacy footprint. This allows Kobo Watt to maintain 100% mathematically balanced books and historical capacity reporting without violating the former customer's right to be forgotten.

