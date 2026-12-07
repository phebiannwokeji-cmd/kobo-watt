# Database Schema Architecture — Kobo Watt Task 5

## 1. Schema Overview & Relational Topology

The Task 5 Kobo Watt database manages authenticated sessions, compliance-driven account lifecycle (including the 30-day soft-deletion grace period and hard-purge execution), email verification gating, role-based authorization, payment reconciliation, and technical knowledge chunks.

This schema is completely isolated inside `task-05-sessions-compliance-defence`. It does not touch or share runtime databases with Task 4.

```
       +-----------------------+
       |       accounts        |
       +-----------------------+
       | id (PK)               |
       | email (UNIQUE)        |
       | role (CUSTOMER/ADMIN) |
       | is_banned (BOOLEAN)   |
       | scheduled_for_...     |
       | deletion_grace_until  |
       +-----------+-----------+
                   |
       +-----------+-----------+-----------------------+
       | 1:N                   | 1:N                   | 1:N (optional)
       v                       v                       v
+---------------+       +---------------+       +------------------+
|   sessions    |       |   payments    |       |  payment_logs   |
+---------------+       +---------------+       +------------------+
| id (PK)       |       | id (PK)       |       | id (PK)          |
| token_hash(UQ)|       | account_id(FK)|       | account_id(FK)   |
| account_id(FK)|       +---------------+       +------------------+
+---------------+

+-----------------------+       +-----------------------+
|  verification_codes   |       |   knowledge_chunks    |
+-----------------------+       +-----------------------+
| id (PK)               |       | id (PK)               |
| account_id (FK)       |       | document_title        |
+-----------------------+       | chunk_index           |
                                +-----------------------+
```

---

## 2. Table Specifications

### 2.1. `accounts`
Stores customer and administrator identity, access credentials, verification gating status, and deletion lifecycle state.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | INTEGER | No | `AUTOINCREMENT` | Primary key. |
| `email` | TEXT | No | None | Canonical lowercase trimmed email address (`UNIQUE`). |
| `password_hash` | TEXT | No | None | Salted bcrypt hash of password (cost factor 12). |
| `full_name` | TEXT | No | None | Customer legal or business contact name. |
| `phone` | TEXT | No | None | Nigerian mobile telephone contact number. |
| `service_address` | TEXT | No | None | Physical installation/meter service address in Lagos. |
| `is_verified` | BOOLEAN | No | `false` | Email verification status. Hard gating blocks sign-in when `false`. |
| `account_status` | TEXT | No | None | State machine: `PENDING_VERIFICATION`, `ACTIVE`, `PENDING_DELETION`, `SUSPENDED`. |
| `role` | TEXT | No | `'CUSTOMER'` | Role-based authorization: `'CUSTOMER'` or `'ADMIN'`. |
| `is_banned` | BOOLEAN | No | `false` | Administrative and compliance lock; checked on every authenticated request. |
| `scheduled_for_deletion_at` | DATETIME | Yes | `NULL` | Timestamp when customer requested account deletion. |
| `deletion_grace_until` | DATETIME | Yes | `NULL` | Timestamp marking exact end of 30-day grace period. |
| `last_login_at` | DATETIME | Yes | `NULL` | Audit timestamp of most recent successful session issuance. |
| `terms_accepted_at` | DATETIME | No | None | Audit timestamp recording legal consent to terms. |
| `created_at` | DATETIME | No | `CURRENT_TIMESTAMP` | Initial record creation timestamp. |
| `updated_at` | DATETIME | No | Managed | Automated record update timestamp. |

**Indexes & Performance Trade-offs:**
- `UNIQUE INDEX idx_accounts_email ON accounts(email)`: Enables $O(1)$ point lookups on sign-in, registration uniqueness checks, and password reset requests. Adds index maintenance overhead on customer registration.

---

### 2.2. `sessions`
Stores server-side session state. In accordance with Task 5 security requirements, the session cookie is hashed: the database holds only the SHA-256 digest of the raw token.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | INTEGER | No | `AUTOINCREMENT` | Primary key. |
| `session_token_hash` | TEXT | No | None | SHA-256 hash of the high-entropy raw cookie token (`UNIQUE`). |
| `account_id` | INTEGER | No | None | Foreign key referencing `accounts(id)` (`ON DELETE CASCADE`). |
| `ip_address` | TEXT | No | None | Client IP address at session issuance. |
| `user_agent` | TEXT | No | None | Browser user-agent header at session issuance. |
| `expires_at` | DATETIME | No | None | Absolute session expiration timestamp. |
| `created_at` | DATETIME | No | `CURRENT_TIMESTAMP` | Timestamp of session issuance. |

**Indexes & Performance Trade-offs:**
- `UNIQUE INDEX idx_sessions_token_hash ON sessions(session_token_hash)`: High-speed index lookup on every authenticated HTTP request. Write cost incurred only at login.
- `INDEX idx_sessions_account_id ON sessions(account_id)`: Enables instant mass-revocation of sessions when a password is reset, account is locked, or deletion is requested. Write cost on session creation.
- `INDEX idx_sessions_expires_at ON sessions(expires_at)`: Optimizes background cleanup of expired sessions.

---

### 2.3. `verification_codes`
Stores cryptographically random six-digit email verification challenges.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | INTEGER | No | `AUTOINCREMENT` | Primary key. |
| `account_id` | INTEGER | No | None | Foreign key referencing `accounts(id)` (`ON DELETE CASCADE`). |
| `code` | TEXT | No | None | 6-digit verification code string. |
| `expires_at` | DATETIME | No | None | Expiry timestamp (7-minute TTL). |
| `used_at` | DATETIME | Yes | `NULL` | Timestamp when consumed; prevents code reuse attacks. |
| `attempt_count` | INTEGER | No | `0` | Failed attempts counter (locks challenge at 5 failures). |
| `created_at` | DATETIME | No | `CURRENT_TIMESTAMP` | Challenge generation timestamp. |

**Indexes & Performance Trade-offs:**
- `INDEX idx_verification_codes_account_expiry ON verification_codes(account_id, expires_at)`: Rapid retrieval of active challenges per account.
- `INDEX idx_verification_codes_expires_at ON verification_codes(expires_at)`: Expedites TTL expiry verification and sweeps.

---

### 2.4. `payments`
Stores successfully settled, immutable financial transactions.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | INTEGER | No | `AUTOINCREMENT` | Primary key. |
| `account_id` | INTEGER | No | None | Foreign key referencing `accounts(id)` (`ON DELETE RESTRICT`). |
| `reference` | TEXT | No | None | Unique provider settlement reference (`UNIQUE`). |
| `amount_kobo` | INTEGER | No | None | Settled sum in integer Nigerian Kobo (1 NGN = 100 Kobo). |
| `currency` | TEXT | No | `'NGN'` | ISO 4217 currency code. |
| `service_type` | TEXT | No | None | Service category (`PREPAID_TOKEN`, `SOLAR_LEASE`). |
| `status` | TEXT | No | None | Final transaction state (`SETTLED`). |
| `paid_at` | DATETIME | No | None | Bank/switch timestamp of value transfer. |
| `created_at` | DATETIME | No | `CURRENT_TIMESTAMP` | Ingestion timestamp. |

**Indexes & Performance Trade-offs:**
- `UNIQUE INDEX idx_payments_reference ON payments(reference)`: Enforces idempotency; prevents duplicate crediting.
- `INDEX idx_payments_account_id ON payments(account_id)`: Speeds ledger reconciliation and customer billing history.

---

### 2.5. `payment_logs`
Maintains the append-only record of a payment journey, including initiation, hosted-checkout creation, callback/webhook receipt, provider verification, and failure states. It is Kobo Watt's application record for deciding whether a payment was verified.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | INTEGER | No | `AUTOINCREMENT` | Primary key. |
| `account_id` | INTEGER | Yes | `NULL` | Foreign key referencing `accounts(id)` (`ON DELETE SET NULL`). |
| `payment_reference` | TEXT | No | None | Kobo Watt transaction reference; deliberately not unique because one journey has multiple events. |
| `amount_kobo` | INTEGER | No | None | Expected transaction sum in integer Kobo. |
| `currency` | TEXT | No | `'NGN'` | ISO 4217 currency code. |
| `service_type` | TEXT | No | None | Service category attempted. |
| `provider` | TEXT | No | None | Payment gateway or switch channel. |
| `provider_event_id` | TEXT | Yes | `NULL` | Provider event/transaction identity, deduplicated with `provider`. |
| `event_type` | TEXT | No | None | Event such as `INITIATED`, `WEBHOOK_RECEIVED`, or `PROVIDER_VERIFIED`. |
| `outcome` | TEXT | No | None | `PENDING`, `SUCCESS`, or `FAILED`. |
| `failure_reason` | TEXT | Yes | `NULL` | Safe diagnostic category, never raw provider payload. |
| `error_code` | TEXT | Yes | `NULL` | Bank switch response code. |
| `metadata_json` | TEXT | Yes | `NULL` | Allow-listed operational metadata only; excludes card data and raw payloads. |
| `occurred_at` | DATETIME | No | None | Event occurrence timestamp. |
| `recorded_at` | DATETIME | No | `CURRENT_TIMESTAMP` | Kobo Watt recording timestamp. |

---

### 2.6. `knowledge_chunks`
Stores segmented documentation chunks and vector metadata for domain customer support retrieval.

| Column | Type | Nullable | Default | Description |
|---|---|---|---|---|
| `id` | INTEGER | No | `AUTOINCREMENT` | Primary key. |
| `document_title` | TEXT | No | None | Source manual or tariff regulation document name. |
| `chunk_index` | INTEGER | No | None | Zero-based sequence index within source document. |
| `content` | TEXT | No | None | Verbatim text excerpt. |
| `token_count` | INTEGER | No | None | Measured token length. |
| `embedding_json` | TEXT | Yes | `NULL` | High-dimensional embedding vector stored as JSON array. |
| `created_at` | DATETIME | No | `CURRENT_TIMESTAMP` | Chunk ingestion timestamp. |

---

## 3. Relationships & Referential Actions

1. `accounts` to `sessions`: **One-to-Many**.
   - `onDelete: Cascade`: When an account is purged, active sessions are immediately deleted.
2. `accounts` to `verification_codes`: **One-to-Many**.
   - `onDelete: Cascade`: Pending verification challenges are removed with the parent account.
3. `accounts` to `payments`: **One-to-Many**.
   - `onDelete: Restrict`: Database forbids deletion of an account row that has settled financial payments. Instead, the account must be anonymized (full name and contact details replaced) while preserving the numeric ID and ledger balances.
4. `accounts` to `payment_logs`: **One-to-Many (Optional)**.
   - `onDelete: SetNull`: If an account without financial records is deleted, the retained payment-journey audit record remains with a nullified `account_id`.

---

## 4. Where the Same Fact is Stored Twice, and Why

- **Account Status vs. Boolean Flags:**
  `is_verified` (Boolean) and `account_status` (Text: `'PENDING_VERIFICATION'`, `'ACTIVE'`, `'PENDING_DELETION'`) both reflect the account's operational state.
  *Why Accepted:* `is_verified` acts as a fast, unambiguous binary boolean gate for hard verification gating. `account_status` acts as a rich lifecycle state machine accommodating the 30-day deletion grace period and administrative suspensions without muddying whether the initial email ownership was proven.

---

## 5. Deletion & Retention Architecture (The 30-Day Grace Period)

- **Soft Delete:** When a customer requests deletion, `account_status` transitions to `'PENDING_DELETION'`, `scheduled_for_deletion_at` is stamped, `deletion_grace_until` is set to $T + 30\text{ days}$, and all rows in `sessions` are deleted.
- **Scheduled Purge:** A background process scans for `account_status = 'PENDING_DELETION'` AND `deletion_grace_until <= CURRENT_TIMESTAMP`. In a single transaction:
  - Associated sessions, verification codes, and password-reset tokens are permanently dropped.
  - Personal identifiable information (`email`, `full_name`, `phone`, `service_address`) is redacted/anonymized.
  - Financial records in `payments` and `payment_logs` remain intact to satisfy statutory tax and fiscal audit mandates.

