# PairPrep implementation plan

Build PairPrep as a free hosted and MIT-licensed application. Next.js owns the interface. Rust owns room access, document synchronization, and persistence. Keep each phase small enough to verify independently.

| Phase | Deliverable | Completion check |
| --- | --- | --- |
| 0. Protocol and persistence | A local Rust WebSocket server, PostgreSQL migration, and a headless test using real Yjs clients. | Concurrent edits converge. Awareness propagates. An observer can connect and resync without writing. Tickets are scoped to their room. Reconnected clients recover offline edits, and an acknowledged edit survives killing the API and restarting it. |
| 1. Browser prototype | A shareable local room, Monaco in Next.js, guest join, role-specific views, four editor modes, and save status. | Two Playwright browser contexts share code and cursors. Switching language preserves each draft. An observer can reconnect without a reset loop, co-edit changes take effect in server order, and a saved edit survives restart. |
| 2. Interview and report | Login, waiting room, expiration and admission, timer, custom and sheet-based questions, basic feedback and a shared report. | A pair completes a mock interview. They see the question, final code and any published feedback in the report. A guest gets a time-limited report and may claim it using a signed-in account before expiry. Purge and claim behave consistently if they overlap. |
| 3. Small user pilot | Have a coding club or study group run real practice sessions using an existing call app and local execution. | Observe where pairs get stuck, whether they open reports, and whether they return for a second session. Use those findings to prioritize the next work. |
| 4. Hosted execution | Isolated runs for Python, C++, and Java, with custom input, per-user and per-room limits, and output history. | Run uses the selected saved draft revision, returns compiler or runtime output, and stays within execution limits. Plain Text has no Run action. |
| 5. Practice improvements | Replay, timestamped feedback, and independent retries. Add text chat or private notes if pilot users need them. | A candidate can jump to a moment discussed in feedback and retry the question while preserving the original session. |

Guests can host or join without an account. Either participant can save a completed interview to an account during the 24-hour review window. Guest-only rooms close after 24 hours if left open and are removed when the review window expires if neither participant has saved the session.

## Phase 5 review and retries

Open an ended interview report and select **Open replay**. Step through saved changes or jump to a run marker. The interviewer can publish feedback for the current time and draft language. The candidate can save the guest report to an account and select **Retry question**. The retry keeps its own code and run history, and its report links back to the interview.

The replay shows durable code changes and recorded runs. It displays code one language at a time and does not record call audio, cursor motion, or typing between committed updates. Run markers display the stored submitted code. Guest report expiry removes replay notes and saved update data.

## Phase 4 execution

The [runner setup](../services/runner/README.md) covers the local console, the smoke tests, and the Linux hosting topology. The API checks a hash of the active browser draft against its saved copy before accepting a run. A saved run includes its source, input, output, status, and runtime image ID. Expiring an unclaimed guest session also removes its runs.

## Phase 0 protocol

- The observer gets the server's missing updates in response to its initial state vector. The server skips the upload handshake with observers. If an observer sends a write, reject it and direct the client to rebuild its local document.
- A writer's upload messages are counted in socket order, including its reconnect upload. After PostgreSQL commits an upload, the server returns the highest committed upload number for that connection and the persisted sequence number. The client may show Saved when all pending local edits for the current connection have been acknowledged.
- The test starts with a saved snapshot and replays subsequent committed updates on restart. Phase 0 saves one upload per database write. Future batching must preserve the acknowledgment guarantee.
- The spike uses one API process, two fixture rooms, test-only roles, and transient awareness relay. Before hosting, replace fixture admission and tickets, attach presence to authenticated participants, clear disconnected presence, and set explicit write permissions for each live room role. Measure the document update path before optimizing it.

## Run Phase 0 locally

Install a stable Rust toolchain, Node.js 22 or later, and Docker with Compose. Run the following from the PairPrep directory. Use a dedicated PostgreSQL database because the suite adds test records. Copy the root `.env.example` to `.env`, generate a local password with `openssl rand -hex 24`, and enter it as `PAIRPREP_DB_PASSWORD`.

```sh
. ./.env
docker compose --env-file .env -f infra/compose.yaml up -d --wait
cargo build --locked --manifest-path services/api/Cargo.toml
npm --prefix tests/interop ci
DATABASE_URL="postgres://pairprep:${PAIRPREP_DB_PASSWORD}@127.0.0.1:55432/pairprep" npm --prefix tests/interop test
```

The test starts and stops the Rust server and supplies a fresh fixture secret. Run `docker compose --env-file .env -f infra/compose.yaml down` when finished.

## Run the browser prototype

Start PostgreSQL as shown above. In one terminal, load the local password and run the Rust API from the repository root:

```sh
. ./.env
APP_ENV=dev DATABASE_URL="postgres://pairprep:${PAIRPREP_DB_PASSWORD}@127.0.0.1:55432/pairprep" \
  cargo run --locked --manifest-path services/api/Cargo.toml
```

In another terminal, install the pinned dependencies and start Next.js:

```sh
npm --prefix apps/web ci
npm --prefix apps/web run dev
```

Open [PairPrep on localhost](http://127.0.0.1:3000), create a practice room as a guest, and open the copied link in a second browser profile. Admit the candidate, complete the practice interview, and save the finished session to an account. The developer API binds to loopback, and both processes should use the same machine. See `apps/web/.env.example` if using different ports.

With both processes running and Google Chrome installed, run `npm --prefix apps/web run test:e2e`. To verify short guest expiry in a dedicated test database, start the API with `PAIRPREP_DEV_GRACE_SECONDS=12`, then run with `PAIRPREP_TEST_GUEST_EXPIRY=1`. The normal local default is 24 hours.

The [development journey](journey/README.md) includes the pilot checklist. For a remote pilot, use the [Render and Vercel deployment guide](MANAGED_DEPLOYMENT.md).
