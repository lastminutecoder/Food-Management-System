# Software Requirement Specification & System Design
**Project:** BAUST National CSE Fest 2027 - Food Management System  
**Institution:** Bangladesh Army University of Science and Technology (BAUST)

---

## 1. Software Requirement Specification (SRS)
### 1.1 Purpose
Provide a zero-duplication, sub-second meal verification and logistics platform supporting 3,000+ festival participants, judges, VIP/Special/Chief guests, volunteers, committee members, staff, and cleaners across multiple serving counters.

### 1.2 Functional Requirements
- **FR-01 Single-Use QR Token Lifecycle**: Generate unique token numbers (`BAUST-27-XXXX`) and cryptographic QR codes. Enforce strict `Pending -> Collected` terminal transition.
- **FR-02 Duplicate Collection Prevention**: Any repeat scan of a `Collected` token must immediately reject distribution, display `"Food Already Collected"` with original collection timestamp/counter/operator, increment counter duplicate count, and write a `CRITICAL` audit log entry.
- **FR-03 Judge & Guest No-Scan Auto-Verification**: Counter operators search Judges or VIP/Special/Chief Guests by name; selecting a record verifies its internal QR token automatically without camera scanning.
- **FR-04 Special Guest Capacity Tracking**: Track Minimum Expected, Maximum Expected, Actual Attendance, Food Served, and Remaining meals for Chief, VIP, and Special Guests.
- **FR-05 Independent Staff & Cleaner Modules**: Separate meal quotas, dedicated directories, and standalone category reports.
- **FR-06 Multi-Counter Telemetry**: Track Counter Name, Assigned Operator, Allocated Meals, Today's Served, Remaining Food, and Duplicate Attempts in real time.
- **FR-07 Bulk CSV/Excel Import**: Parse CSV/XLSX rosters, detect duplicate Registration IDs/QR codes/Token Numbers prior to insertion, and insert valid records atomically.
- **FR-08 Multi-Format Reporting**: Export Counter, Category, Time, Daily, and Final Event reports in PDF, Excel (`.xlsx`), and CSV.
- **FR-09 Immutable Audit Trail**: Record Login, Logout, QR Scan, Duplicate Attempt, Auto-Verify, Bulk Import, and Settings changes with actor, role, counter, IP address, and timestamp.

### 1.3 Non-Functional Requirements
- **NFR-01 Performance**: QR verification latency < 50ms under concurrent counter load (`SELECT ... FOR UPDATE` / atomic Firestore transaction).
- **NFR-02 Security**: RBAC across 7 roles, bcrypt/Argon2id password hashing, JWT + rotating Refresh Tokens (or Firebase Auth ID tokens), prepared statements, strict input validation, XSS/CSRF/Rate-limiting headers.
- **NFR-03 Availability**: Dockerized Nginx reverse-proxy + Node/Express cluster + PostgreSQL primary with automated WAL/pg_dump backups.

---

## 2. System Architecture & Diagrams

### 2.1 High-Level Architecture
```
[HTML5 Camera / Scanner Client] --HTTPS--> [Nginx Reverse Proxy (TLS + Rate Limit)]
                                                   |
                   +-------------------------------+-------------------------------+
                   v                                                               v
      [React / Next.js SPA]                                          [Express.js TypeScript API]
      - QR Decoder (jsQR)                                            - JWT + RBAC Middleware
      - ShadCN / Tailwind UI                                         - Prisma / Drizzle ORM
                                                                                   |
                                                                                   v
                                                                     [PostgreSQL 16 / Cloud SQL]
                                                                     - SERIALIZABLE Tx + Triggers
```

### 2.2 Use Case Summary
- **Super Admin / Admin**: Manage users/roles, configure quotas, bulk import CSV/Excel, export final reports, view full audit logs, override/cancel tokens.
- **Event Manager**: Manage participants, judges, guests, volunteers, committee, and counters; monitor live dashboard and reports.
- **Counter Operator / Volunteer**: Scan QR codes via HTML5 camera or barcode input, verify Judges/Guests by name, monitor active counter stock.
- **Staff / Cleaner**: View independent meal allocation dashboard and personal/unit collection status.

### 2.3 Sequence Diagram: QR Scan & Duplicate Rejection
```
Operator -> Scanner UI : Scan QR (BAUST-QR-9921)
Scanner UI -> API/Tx   : POST /api/tokens/collect { qrCode, counterId }
API/Tx -> DB           : BEGIN; SELECT * FROM qr_tokens WHERE qr_code=$1 FOR UPDATE;
alt status == 'Pending'
  DB -> DB             : UPDATE status='Collected'; INSERT food_collection;
  DB --> API/Tx        : COMMIT (200 OK - Meal Dispatched)
  API/Tx --> Scanner   : Emerald Banner + Audio Chime
else status == 'Collected'
  DB -> DB             : Increment counter.duplicate_attempts; INSERT audit_logs (CRITICAL)
  DB --> API/Tx        : COMMIT (409 Conflict - "Food Already Collected")
  API/Tx --> Scanner   : Crimson Alert + Original Timestamp & Counter
end
```

### 2.4 Entity Relationship (ER) Overview
- `roles` 1--N `users`
- `roles` M--N `permissions` (via `role_permissions`)
- `users` 1--N `counters` (operator)
- `participants | judges | guests | staff | cleaners | volunteers | committee` 1--1 `qr_tokens`
- `qr_tokens` 1--0..1 `food_collection` (enforced by UNIQUE `token_id`)
- `counters` 1--N `food_collection`
- `users` 1--N `audit_logs`

### 2.5 Data Flow Diagram (DFD Level 1)
1. **Registration / Bulk Import** -> Duplicate Validator -> `qr_tokens` + Category Table.
2. **Counter Distribution** -> QR Scanner / Name Search -> Atomic Verification Engine -> `food_collection` + `counters` + `audit_logs`.
3. **Analytics & Reporting** -> Aggregation Views -> Live Dashboard + PDF/Excel/CSV Exporter.

---

## 3. Testing, Backup & Future Improvements
- **Testing Strategy**: Unit tests (`node:test`) for token state transitions & bulk duplicate validation; Integration tests for concurrent `SELECT FOR UPDATE` race conditions; E2E browser tests (`playwright-cli`) across desktop & mobile viewports.
- **Backup Strategy**: Hourly `pg_dump` snapshots encrypted to off-site object storage + continuous WAL archiving + pre-event dry-run restore verification.
- **Future Improvements**: Offline-first IndexedDB scan queue with conflict sync, NFC student ID card tap verification, and multi-day meal session slots (Breakfast, Lunch, Snacks, Gala Dinner).
