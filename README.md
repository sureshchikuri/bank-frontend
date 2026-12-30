# bank-frontend

React and TypeScript client for [bank-new-service](https://github.com/sureshchikuri/bank-new-service). River Bank is a placeholder name. This is an integration build for test data only.

## Local development

Use Node 24 and npm. Start Spring Boot on localhost port 8080, then run the following commands.

```sh
npm ci
npm run dev
```

Visit http://localhost:5173. Vite proxies /api to the backend. For direct cross-origin testing apply [backend PR 118](https://github.com/sureshchikuri/bank-new-service/pull/118), set BANK_LOCAL_CORS=true in Spring and VITE_API_URL=http://localhost:8080/api in .env.local. Never put credentials in VITE variables. Leave VITE_EXTENDED_API unset with the current backend.

Register with an email and password. Request the activation code from the sign-in page after entering the registered email. Verify it, sign in, create the profile, and have an authorized administrator review KYC. The server must provision administrators. Sessions are memory-only and end on reload, unauthorized response or 15 minutes of inactivity. JWT claims only drive UI navigation. The server must authorize every action.

## Customer product lists

Deploy [bank-new-service PR 120](https://github.com/sureshchikuri/bank-new-service/pull/120) first. Enable BANK_CARD_QUERY_ENABLED and BANK_LOAN_QUERY_ENABLED. The customer screens request 20 rows at a time using afterId. No extended API switch is needed.

## Verification

```sh
npm run lint
npm test
npm run build
npx playwright install --with-deps chromium
npm run e2e
```

Playwright intercepts API traffic. It assumes activation, verified KYC and a second account, and signs into an admin fixture to deposit funds. It does not verify live settlement. Before release run against an isolated backend with synthetic users, reconcile both balances and ledger references, test expired sessions, failed requests and duplicate keys, and review access controls.

## Local containers

Clone both repositories as siblings with their original names. Set BANK_DB_PASSWORD, MYSQL_ROOT_PASSWORD, BANK_JWT_SECRET and BANK_KYC_KEY (independent base64 encoded 32-byte keys), BANK_MAIL_FROM, BANK_MAIL_HOST, BANK_MAIL_USER and BANK_MAIL_PASSWORD in the shell or an ignored .env. Use a test SMTP service supporting STARTTLS. Run docker compose up --build from bank-frontend. Nginx serves the UI and proxies the API. Only the UI is published to loopback port 5173. Use TLS before any remote deployment.

The Spring application uses MySQL Connector/J, Flyway MySQL and MySQL-specific SQL. The default compose database is MySQL 8.4. An isolated PostgreSQL migration target can be started with POSTGRES_PASSWORD set and docker compose --profile migration up -d postgres. Nothing writes banking data to PostgreSQL yet. A PostgreSQL driver, Flyway module, ported migrations and SQL, and ledger concurrency and reconciliation tests are required before switching the application.

## Integration tracker

| Steps | Coverage and remaining work |
|---|---|
| 1–4 | Vite, Axios, React Query, MUI, RHF, Zod, proxy and separate opt-in CORS PR. |
| 5–9 | Login, activation, registration, protected routes and role-aware layout. Email is the backend username. |
| 10–12 | Accounts, verified KYC gating, recent activity and dated paginated statements in INR. Verify statement field names and ordering against a live ledger. |
| 13–16 | Deploy [backend PR 123](https://github.com/sureshchikuri/bank-new-service/pull/123) for transfers to 12-digit accounts within this bank. Other customers’ account numbers require re-entry. No external payment network or saved beneficiary directory is connected. Description is review-only. Cash dialogs are available on admin dashboard and account operations only. Retry an unchanged payment within the same signed-in session to reuse its key. Use the read-only status lookup and reconcile uncertain outcomes before changing the request. |
| 17 | Profile creation and status. The backend omits PAN and Aadhaar from responses. Only suffixes are displayed if supplied. |
| 18 | Customer cheque status list. Customer deposit and bounce reasons need API support. Administrators can present, clear or bounce by cheque ID. |
| 19 | Deposit opening and list. One month is explicitly mapped to 30 days. Deploy [backend PR 122](https://github.com/sureshchikuri/bank-new-service/pull/122) for approved-rate quotes. Early closure requires bank.fixed-deposit.premature-closure.enabled=true, enabled in local Compose. The confirmation rechecks the payout before settlement. |
| 20 | Loan application, customer loan list, installment schedule and next payment. EMI previews use the current approved loan policy. Approval revalidates the rate. |
| 21 | Masked card list, activation and blocking. Active cards require the current PIN to change PIN or reduce the daily limit. Limit increases and expiry display are unavailable. An administrator must verify identity and authorize a blocked card reset before the customer reactivates it. PIN inputs are cleared immediately on submit. |
| 22–23 | Admin KYC and loan decisions, account status changes and manual clearing by ID. Deploy [backend PR 121](https://github.com/sureshchikuri/bank-new-service/pull/121) for the administrator queues. Frozen accounts appear by default. Select Active to freeze an account. Present a received cheque by ID before clearing it. Loan EMI is indicative until approval. |
| 24–25 | Paginated daily admin CSV via blob, customer CSV assembled from statement pages, session handling and error notices. |
| 26–27 | Mocked form and browser tests, production bundle, CI, Dockerfiles and Compose. Live integration, PostgreSQL migration and production readiness are outstanding. |

VITE_EXTENDED_API=true selects proposed contracts for a future compatible server. It enables proposed customer cheque presentation and CSV export endpoints. Do not enable against the current release. No live bank credentials or real identity documents should be used.

## Local Spring Boot browser check

Use a trusted, isolated local stack with synthetic data. Start Compose as above or
start Spring Boot and Vite with the default /api proxy. The frontend must be at
http://127.0.0.1:5173. Install Chromium with `npx playwright install chromium`
or set CHROMIUM_PATH. Use an activated customer with a profile and at least one
account. Supply BANK_TEST_EMAIL and BANK_TEST_PASSWORD through the test process
environment only. Never use real credentials or commit test output.

Run `npm run e2e:live`. The test checks login, profile, accounts, statement
pagination, logout and protected navigation. It sends no payment requests.
External browser requests are blocked. Use a local backend and database since
the browser cannot inspect the proxy's upstream destination.

The default CI suite exercises the same steps with mocked responses. Only the
separate live command tests the running API. Neither checks live settlement.

## Transfer retries

After an uncertain result, check account activity before retrying. Within one
signed-in session the transfer form reuses the idempotency key for an unresolved
payment with the same source, recipient and amount, even after page navigation.
Amounts such as 25 and 25.00 produce the same request. Editing the review-only
description has no effect. A confirmed success retires that key.

Deploy the backend transfer-status endpoint before enabling this version. For an
uncertain payment, **Check transfer status** makes a read-only POST to
`/api/transactions/transfer-status` with the exact original payment and
`Idempotency-Key`. A valid receipt confirms settlement and refreshes account data.
A missing, mismatched, unavailable or malformed receipt leaves the key unresolved;
it does not prove the transfer failed. Check your statement before retrying. The
lookup and retry cannot run simultaneously.

Deploy [backend PR 125](https://github.com/sureshchikuri/bank-new-service/pull/125) and its migration before deploying this frontend. Before sending, the client registers the exact payment and key with the backend. If the server returns an existing key for the payment, the client stops and requires recovery review instead of sending automatically. The **Unacknowledged transfers** list restores server-side records after a reload or new login. No payment data or key is persisted in browser storage.

Check the receipt or review the statement before retrying an unresolved transfer. Acknowledging a confirmed receipt removes the payment from the open list. To intentionally repeat the same payment, acknowledge its previous receipt first. **Cancel if not settled** only succeeds before settlement; the server fences subsequent attempts using that cancelled key. If the server cannot confirm cancellation, the transfer remains unresolved. Records are limited to 50 open payments per customer. Server-side retention and controlled cleanup need production policy. The backend remains responsible for enforcing atomic settlement and idempotency; older clients which bypass recovery preparation do not receive these recovery guarantees.

## Real transfer recovery browser verification

The private backend repository runs the opt-in `integration/transfer.spec.ts` against a pinned frontend commit and disposable MySQL database. The test provisions two synthetic accounts through the real API, funds them through the admin API, commits a real test transfer and drops its browser response, then reloads and recovers the original receipt. It also verifies cancellation fences a late request and reconciles account balances and statement entries. No production credentials, personal data or funds should ever be used. This scenario does not run in the public frontend's default mock-only CI.

### Session expiry during recovery

The browser now ends the session at the earlier of the JWT expiry or fifteen minutes of inactivity. It does not extend a server-issued token on activity. The private real-browser test advances the browser clock while an original committed receipt is unknown, verifies logout, signs in again and retrieves the same server-side receipt; the Spring server clock is unchanged. Server-side JWT validation remains authoritative. No payment or token is persisted in browser storage.

### Transaction monitoring
Administrators can open Transaction monitoring to review ledger postings, account balance reconciliation, audit history (actor/action filters) and fraud alerts (review-status filter). Data is read-only, paginated, and never represents a complete bank-wide reconciliation. Amounts in the reconciliation tables are exact INR decimal strings. Backend flags: `BANK_MONITORING_ENABLED`, `BANK_AUDIT_QUERY_ENABLED`, `BANK_FRAUD_REVIEW_ENABLED`. The compose development stack opts in; production deployments must explicitly choose the features.

Monitoring performance: choose 25, 50 or 100 records per page; changing the page size resets the cursor. Switching views or filters cancels obsolete browser requests, and inactive monitoring query data is evicted. Cancellation avoids stale client updates; it does not guarantee that an already-running server/SQL query has stopped.

Operational metrics tab: administrators can manually refresh fixed-route HTTP totals and latency, and database connection-pool occupancy. Warnings show observed 5xx responses or current pool pressure. Metrics are per backend instance, not payment totals or external alerts. Enable `BANK_OPERATIONS_ENABLED=true` on the backend; development compose opts in. Unavailable or malformed metrics display an error rather than fabricated values.

Reconciliation runs: administrators can start or advance a bounded run, refresh progress, browse historical runs, and view persisted discrepancy findings by page. The server serializes scheduler and manual batches. Warnings describe observations, not repaired balances. The UI requires `BANK_RECONCILIATION_ENABLED=true`; development compose enables manual access only, not the scheduler. For a scheduled run, the independent backend scheduling flag must be enabled.

Discrepancy review: use Investigate, then choose a verified structured disposition. These actions are auditable operator judgments and never modify original findings or balances. The Operational alerts tab shows persisted email queue state and attempts, including FAILED alerts; it does not send email directly. SMTP delivery is controlled by the backend and is disabled by default.

### Gateway verification and deployment boundaries

The frontend image is a loopback development gateway. CI launches the actual built image and a synthetic HTTP upstream on an isolated Docker network: SPA shell and errors are no-store, fingerprinted assets alone are immutable, and all API responses are no-store even when an upstream declares them cacheable. Authorization and idempotency headers are forwarded; client-supplied forwarding identity is stripped and upstream retries are disabled. Missing assets do not fall back to HTML. `/healthz` checks the UI gateway only; use the Spring readiness endpoint on the private backend network for database/application health. API access and error logs are suppressed at this development gateway to avoid request-line leakage; operators should use sanitized metrics and backend audit trails. No external traffic, credentials or money are used in CI.

For remote deployment, use a separately configured trusted TLS ingress and verified TLS to upstreams where required. The development Compose stack intentionally uses plaintext loopback HTTP; do not expose it publicly or assume this image alone implements production-grade ingress, distributed rate limiting or availability.

Transfer recovery fails closed on inconclusive status checks (including network errors, 5xx, invalid receipts and other unexpected responses). After an uncertain submission, retrying the payment is locked until a status lookup responds 404 and the customer confirms the statement shows no debit. A 404 is not proof that a transaction failed; retry still uses the original exact request and key. The browser regression injects a synthetic 503 before recovering an actual committed receipt, ensuring no additional submission.

Operational metrics display a random, process-lifetime identifier supplied by the backend and active connections as a percentage of the configured maximum. The identifier is neither a host name nor a user identifier; it changes across replicas and restarts. Snapshots are not combined across replicas, and older backends may omit the identifier. The synthetic live suite verifies the identifier and cross-instance settlement separately.

### Rate limiting and performance warnings

The operations tab shows the API quota mode and this process's rejection and quota-store failure counters when supplied by the server. Pool occupancy warnings follow the configured percentage, and latency warnings compare each operation's recent maximum against its configured threshold. Refresh the snapshot manually. Older backends retain the existing pool-pressure display. On HTTP 429, the UI shows a bounded Retry-After delay in seconds if available. Payments are never automatically resubmitted. Check the original transfer status before retrying.

### Performance alerts and gateway privacy

When the backend watcher is enabled, the administrator operations panel shows active conditions at its last sample and the number of state changes on the responding process. Connection wait and timeout metrics appear when available. Manual refresh is the default. The optional 30-second refresh pauses in the background. Different processes have separate counters and can have different alerts.

The development Nginx gateway logs only status, bytes sent and elapsed time for UI access. API access logging stays off. The container test checks synthetic path, query, referrer, user agent, authorization and idempotency markers against the gateway log. Review separate ingress, error, proxy and observability systems before remote use.

### Shared server reports

With the service's optional shared reporting enabled, the administrator operations panel also shows up to 50 recent process reports from the same database. Age and freshness are evaluated at refresh time. Use the refresh control for a new snapshot. Stale entries can reflect a restart, a stopped process or a reporting failure. The table does not establish how many replicas should be running. The other measurements remain local to the responding server. Older services need no UI configuration.

If the backend supplies reporting coverage, the server reports panel compares the recent process count across all rows with the configured minimum, even when only 50 are displayed. A shortfall can indicate missing processes or delayed reporting. Check independent health probes as well. A count of zero for the configured minimum disables the warning.

The operations panel hides its snapshot after 90 seconds without a successful refresh, including on return from a background tab. This local display limit also applies in manual mode. Refresh to load a current snapshot. Expiration alone does not establish a server outage.

When automatic updates are enabled, returning to the tab requests a new snapshot immediately. In manual mode returning to the tab only checks expiry.

The admin panel distinguishes partial coverage, zero recent reports and an unreadable report store. The panel reads the API directly. Independent Prometheus checks run outside the application and may observe a different point in time. No recent reports can also indicate a configuration or database problem.

When coverage is low, absent or unreadable, expand **Investigate reporting issues** to see checks and a related Prometheus rule name. This is guidance based on the API snapshot. The browser never contacts Alertmanager and cannot verify delivery.

When an operations snapshot expires or a refresh fails, the panel hides the measurements and shows the time of the last successful refresh in this view, if available. Check independent service health and receiver delivery attempts before drawing conclusions from a failed refresh.
