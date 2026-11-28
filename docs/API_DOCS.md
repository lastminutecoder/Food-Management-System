# REST API Documentation — BAUST National CSE Fest 2027

Base URL: `/api/v1`  
Authentication: `Authorization: Bearer <JWT_ACCESS_TOKEN>` (with HttpOnly rotating Refresh Token cookie)

| Method | Endpoint | Roles Allowed | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/login` | Public | Authenticate user, issue JWT + Refresh Token, write `LOGIN` audit log. |
| `POST` | `/auth/refresh` | Authenticated | Rotate refresh token and return fresh access JWT. |
| `POST` | `/auth/logout` | Authenticated | Revoke refresh token and log `LOGOUT` audit event. |
| `GET` | `/dashboard/metrics` | Admin, Manager, Operator | Live counts (registered, served, pending, duplicates, counter-wise, category-wise). |
| `GET` | `/tokens` | Admin, Manager, Operator | Search tokens by Name, Token Number, Phone, Institution, QR Code, or Reg ID. |
| `POST` | `/tokens` | Super Admin, Admin, Event Manager | Register a new person and generate unique QR token. |
| `POST` | `/tokens/collect-qr` | Counter Operator+ | Atomic single-use QR verification; returns `409 Conflict` (`"Food Already Collected"`) on replay. |
| `POST` | `/tokens/auto-verify` | Counter Operator+ | Judge & Guest no-scan verification by `registrationId` + `category`. |
| `POST` | `/bulk-import` | Super Admin, Admin | Validate & batch-insert CSV/Excel rows; returns skipped duplicates summary. |
| `GET` | `/counters` | Authenticated | List all counters with live served, remaining, and duplicate attempt metrics. |
| `GET` | `/reports/:type` | Super Admin, Admin, Event Manager | Generate `counter`, `category`, `time`, `daily`, or `final` report (`format=pdf|xlsx|csv`). |
| `GET` | `/audit-logs` | Super Admin, Admin, Event Manager | Paginated immutable audit logs filterable by event type, severity, counter, or operator. |
