# What I Do Not Know — Task 5 Self-Audit

Under assessment instructions (Section 14, page 35 and automatic fail conditions, page 38), this document records at least eight technical mechanisms in this codebase that I do not fully understand, how I know I do not understand them, and what I would need to learn them.

---

### 1. What Happens When a SQLite Database File is Backed Up Mid-Write Under WAL Mode

- **What it is:** The interaction between SQLite's Write-Ahead Logging (`.db-wal` / `.db-shm` files) and file-level cold backups when transactions are actively writing.
- **How I know I do not understand it:** I do not know whether copying `kobo-watt-05.db` while an active write transaction is in progress produces a corrupt database file upon restore if the corresponding WAL file is copied a millisecond later.
- **What I would need to learn it:** I would need to study the SQLite Online Backup API (`sqlite3_backup_init`), simulate concurrent thread writes while executing external file copies, and verify restored image integrity using `PRAGMA integrity_check`.

---

### 2. How Modern Browsers Handle `SameSite=Lax` Cookie Sending on Form Submissions vs Top-Level Navigations Across Different Browser Engines

- **What it is:** The precise behavioral variance across Chromium, WebKit (Safari), and Gecko (Firefox) when evaluating the `SameSite=Lax` cookie policy on cross-site POST vs top-level GET requests.
- **How I know I do not understand it:** Safari implements strict intelligent tracking prevention (ITP) heuristics that sometimes downgrade third-party cookies or alter SameSite evaluation windows. I cannot say with certainty whether Safari will drop our session cookie on redirects initiated from external payment gateways.
- **What I would need to learn it:** I would need to test payment gateway webhook return flows directly across Safari iOS, Chrome Android, and desktop Firefox with full HTTP network inspector traces enabled.

---

### 3. What Prisma Does Under the Hood if a Schema Migration Fails Halfway in SQLite

- **What it is:** The internal recovery mechanism of Prisma Migrate when an `ALTER TABLE` or table-recreation transaction aborts mid-flight in an SQLite environment that does not support full transactional DDL.
- **How I know I do not understand it:** SQLite supports transactions for many schema operations, but complex foreign key rebuilds require copying tables. I do not know if Prisma rolls back cleanly or leaves a temporary table (e.g. `_prisma_new_accounts`) orphaned in the database file.
- **What I would need to learn it:** Deliberately inject an invalid constraint into an active migration SQL file, run `prisma migrate dev`, inspect `_prisma_migrations`, and verify database schema state with SQLite CLI tools.

---

### 4. Whether In-Memory Rate Limiting Survives Server Restarts and Multi-Instance Clustering

- **What it is:** The persistence and distributed state of `express-rate-limit` counters.
- **How I know I do not understand it:** Our rate limiter currently uses default in-memory storage. I know that if the Node.js process crashes or restarts, all counter maps are wiped to zero. Furthermore, in a clustered PM2 or multi-container Kubernetes deployment, requests hitting different workers maintain independent counters, effectively multiplying the allowed threshold.
- **What I would need to learn it:** Learn how to configure a shared, resilient Redis or Memcached store using `rate-limit-redis` and test distributed counter synchronization under round-robin load balancing.

---

### 5. What Happens to a Scheduled Purge Job if the Server is Offline When It is Scheduled to Fire

- **What it is:** Cron missed-execution handling (job scheduling catch-up).
- **How I know I do not understand it:** If our purge job is scheduled via node-cron to fire at 03:00 WAT, and the server crashes from 02:45 to 03:30, node-cron misses the tick. I do not know how to design a self-healing scheduler that detects missed runs on boot without risking duplicate concurrent executions.
- **What I would need to learn it:** Study durable job queues (such as BullMQ or pg-boss) backed by persistent storage that record the last executed timestamp and guarantee at-least-once execution.

---

### 6. How the Operating System and Node.js OpenSSL Subsystem Generate Cryptographically Secure Random Bytes

- **What it is:** The low-level entropy gathering mechanism of `crypto.randomBytes(32)` on Windows vs Linux.
- **How I know I do not understand it:** I call `crypto.randomBytes(32)` knowing it is secure, but I do not know how the Windows CryptGenRandom / BCryptGenRandom kernel API gathers environmental entropy, or how Node.js behaves if the system entropy pool is temporarily exhausted during rapid multi-session generation.
- **What I would need to learn it:** Read the Node.js C++ bindings for OpenSSL (`src/node_crypto.cc`) and Microsoft's documentation on Cryptographic Primitives and kernel-level CSPRNGs.

---

### 7. Whether Our Anonymised Retention Strategy Would Survive a Nigerian NDPA Regulatory Audit

- **What it is:** The legal enforceability of our pseudo-anonymisation technique under the Nigeria Data Protection Act (NDPA 2023) Section 34.
- **How I know I do not understand it:** We replace the customer's email with `deleted_<id>_<hash>@erased.local` and keep the numeric `id` to link payment records. If a data auditor argues that the combination of timestamp, service address history, and bank reference numbers allows re-identification of the customer, our "anonymised" record might still be classified as personal data.
- **What I would need to learn it:** Have our retention matrix reviewed by a qualified Nigerian technology privacy solicitor and study legal precedents from the Nigeria Data Protection Commission (NDPC).

---

### 8. How Browser Memory Leaks in Single-Page Applications Can Expose Stored User Identifiers

- **What it is:** JavaScript garbage collection behavior and memory retention of state store closures after user logout.
- **How I know I do not understand it:** Our `ClientStateStore` stores `lastAttemptedEmail` in a module-scoped instance. If a user logs out, does that string linger in V8 engine memory heaps where it could be extracted via a heap snapshot or cross-tab memory inspection?
- **What I would need to learn it:** Learn how to use Chrome DevTools Memory Profiler to inspect retained DOM nodes and closures after calling `handleLogout()`, and study secure memory clearing practices in frontend JavaScript.

