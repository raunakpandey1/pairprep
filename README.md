# PairPrep

A collaborative mock interview platform where an interviewer shares a session link, a candidate writes code, and both review the session afterward.

## Open source and hosting

PairPrep's source code is licensed under the MIT License. The project will offer a free hosted service, with usage limits if needed to manage code execution and storage costs. Production credentials and interview data stay private.

PairPrep has a local browser prototype with shared editing, invitations, guest admission, sandboxed code execution, interview reports, session replay, and solo retries. See the [implementation plan](docs/IMPLEMENTATION_PLAN.md) for the remaining phases and how to run the app.

- [Development journey and pilot checklist](docs/journey/README.md)
- [Issues and decisions](docs/decisions/README.md)
- [Interview questions with STAR answers](docs/interview/README.md)

The invite-only remote pilot uses Vercel for Next.js and Render for Rust and PostgreSQL. The repository is configured to deploy from `main` once both hosting projects are connected. The first hosted interview still needs verification. See the [managed deployment guide](docs/MANAGED_DEPLOYMENT.md) for setup and smoke tests.

## Technology decision

- **Frontend:** Next.js with TypeScript. Client-side Monaco editor (loaded with `dynamic(..., { ssr: false })`) bound to Yjs through y-monaco.
- **Backend:** Rust with Axum, Tokio, yrs, and sqlx. Learning Rust is a project goal, and Rust lets a single backend own authorization, collaboration sync, and persistence.
- **Collaboration:** Phase 0 verified Yjs 13.6.31, y-protocols 1.0.6, and yrs 0.28.2. Do not adopt Yjs v14 (`@y/y`) until yrs supports its format. Write the WebSocket handler directly on `yrs::sync` (sync and awareness messages) rather than depending on community Axum wrapper crates, because the handler must filter messages by role. Do not implement a custom text merging algorithm.
- **Database:** PostgreSQL for users, sessions, participants, question versions, feedback, execution metadata, document updates, and snapshots.
- **Execution:** a separate sandbox service with resource limits, restricted networking, and disposable environments. It has no access to application credentials or the database.

### Why Rust over Go

yrs is the Rust port of Yjs maintained in the y-crdt project and reads and writes the Yjs v1 update format. The server can therefore read document contents directly. Session reports (final code), execution (exact source snapshot taken server-side), snapshot compaction, server-seeded starter code, and replay all depend on that. Go implementations such as [ygo](https://github.com/reearth/ygo) also target Yjs compatibility. PairPrep uses Rust and verifies the dependency versions in the interop suite.

Rust does not automatically improve perceived editing speed. Network distance, synchronization, reconnect behavior, and execution startup times need measurement.

### Collaboration architecture

- **One Y.Doc per session**, with one Y.Text per language: `code:cpp`, `code:java`, `code:python`, `code:plain`. Per-language drafts are preserved by construction.
- **Server-authoritative state** travels as custom messages on the same WebSocket and is stored as Postgres rows rather than in Yjs. This covers the active language, presented question, timer, admission, and co-edit flag.
- **One in-memory document per room** sits behind a Tokio mutex, which serializes document edits and shared room changes. yrs transactions are never held across `.await`.
- **Permission filtering:** the client sets Monaco read-only when the user may not edit. The server responds to observer sync requests without asking the observer to upload its state. It rejects observer writes and accepts awareness (cursor) messages. If the server drops an update, it tells that client to discard its local document and resync from scratch, because Yjs applies local edits immediately and the client would otherwise diverge.
- **Acknowledged edits:** an edit is acknowledged once its update is committed to `doc_updates` in Postgres. Each acknowledgment identifies the latest committed upload on that connection. The UI shows "Saved" after all pending local edits are acknowledged. Phase 0 commits each upload separately.
- **Starter code:** only the server seeds templates, once, when the session is created. If clients seeded them, concurrent inserts would duplicate the template.
- **Persistence for replay:** each `doc_updates` row stores session_id, seq, timestamp, participant_id, Yjs client_id, and the update bytes. Periodic snapshots live in a separate table. Compaction never deletes updates for retained sessions.
- **Scaling:** each room's document lives in memory on one server instance. Scaling out means routing each room to a fixed instance (sticky routing by room ID) rather than adding a pub/sub layer.

### Authentication

- The Rust backend owns authentication with opaque session cookies stored in Postgres.
- In pilot mode the client requests a one-use, room-scoped WebSocket ticket over the API and passes it in the connection URL. The ticket expires after 30 seconds. The API accepts requests from the configured pilot origin and requires an organizer code for account signup.
- Guests receive a scoped guest token instead of an account session.
- A local development identity is allowed only when `APP_ENV=dev` is set and the server is bound to localhost.

## Candidate identity and data retention

Candidates can join in two ways:

- **Guest (no signup):** the candidate enters only a display name, with no email or other personal data.
  - The session is stored while it is live so it can recover from a server restart.
  - Both participants can view the report during the grace window (default 24 hours after the session ends). When the window expires, purge guest session content, including document updates, snapshots, runs, feedback, and the guest participant record.
  - During the window, the guest can choose **"Sign up to keep this session"**. This attaches the session to the new account and switches it to retained.
  - The UI explains this at join time and again at session end.
  - After the purge, the interviewer keeps only session metadata (date, question presented, duration), not the guest's code.
- **Signed-up user:** sessions are retained, and the candidate can review history, feedback, and progress across sessions. A signed-in candidate who joins an invitation is attached to their account automatically.

Schema: `participants.user_id` is nullable, guests have a `guest_id`, and `sessions.retention` is `ephemeral` or `retained`.

## First version

1. Login, guest join, and candidate/interviewer dashboards.
2. Create session, invitation link, waiting room, and admission controls.
3. One interviewer and one candidate, with roles designed for future observers.
4. Shared editor, participant cursors, observe/edit permissions, and reconnect support.
5. Question panel and timer.
6. Plain Text, C++, Java, and Python editor modes. Sandboxed execution for C++, Java, and Python with custom input, compiler errors, runtime errors, and output. Plain Text has no Run action.
7. Session history, final code, execution history, and published feedback, with time-limited access for guests.

Text chat and private interviewer notes come after the first version. Use an existing meeting app for initial pilot calls. Integrated video, matching, and AI interviewing can follow later. Start question sheets with curated metadata and source links; expand the catalog after the interview workflow works reliably.

## Question presentation and DSA sheets

- Support two workflows: paste a question into the shared editor, or present it in a resizable, collapsible side panel. Keep the side panel as the default.
- For questions in the editor, allow manual paste. Offer an explicit insert-as-comment action for C++, Java, and Python, with a preview.
  - Use line comments (`//` for C++ and Java, `#` for Python) so text such as `*/` cannot end a comment early.
  - Neutralize `\uXXXX` sequences for Java, because Java processes Unicode escapes even inside comments.
  - The server performs the insertion, so it works while the interviewer is in observe mode.
  - Never automatically overwrite candidate code. Plain Text accepts the question directly.
- The interviewer can write a custom question or browse a sheet such as Blind 75 or NeetCode. Store collection names, problem titles, topic/difficulty metadata, source links, and collection membership separately so one problem can belong to multiple sheets. Verify reuse permissions before bundling third-party question statements or solutions; source links do not require embedding the external site in the interview room.
- Separate interviewer browsing from candidate presentation. The interviewer explicitly shares a selected problem; browsing other questions does not interrupt the candidate. Candidate-visible content excludes solutions and optional topic/difficulty hints unless explicitly shared.
- Show the shared statement, examples, and constraints in the side panel when that content is available for use. Otherwise show the source link and allow the interviewer to supply their own statement.
- Save a snapshot of the presented question, its source, and subsequent changes in session history. Require an explicit action to replace a question or reset code.
- Language changes are shared session actions. Each language has its own draft (its own Y.Text), so changing languages cannot destroy work. Plain Text is also useful for pseudocode and explanations.
- Start with one source file per language and a visible full-program execution model: C++ main, Java Main.main, and a Python script. State input/output expectations clearly; function-only challenge harnesses can follow later.

## Replay and practice retries

Open an ended session report and choose **Open replay** to scrub through its saved code changes, jump to a run, or read feedback attached to a moment. The interviewer can publish timestamped feedback from the replay. A candidate who keeps the session can choose **Retry question** to open a private practice attempt with starter code and the same question.

## Product differentiators

- Replay code evolution with runs, errors, and timestamped feedback.
- Structured feedback on understanding, communication, correctness, complexity, and testing.
- Retry a past question in a separate practice attempt.
- Track recurring weaknesses and improvements across sessions (signed-up candidates).
- Track hints and support learning versus realistic interview modes.

## History and permissions

- **What retained sessions save:** participants and roles, question versions, timestamps, document updates and snapshots, hints, published feedback, and comments.
- **Code runs:** every run references its exact source snapshot (read from the selected saved draft revision on the server), runtime, input, output, and status.
- **Server-side enforcement:** the server enforces permissions on API requests and on collaboration updates.
- **Immutability:** a closed interview's code, question, and history are immutable. Feedback has its own draft → published lifecycle and can be published after the session closes. Retries create new attempts.
- **Deletion:** retention and deletion controls, including the guest purge, cover document updates and snapshots as well as relational rows.
- **Recording:** obtain consent before introducing audio/video recording.

## Execution limits

See the [runner setup](services/runner/README.md) to enable execution locally and validate the Linux hosting setup.

Execution comes after the collaboration and workflow milestones.

- Running code requires a signed-up account in the room. Guests can press Run in a signed-in interviewer's room, using the interviewer's quota.
- Enforce rate limits and quotas per user and per session.
- gVisor runs only on Linux. Local development on macOS uses a Docker-based runner.
- Expect C++ compile and JVM startup costs of roughly 1–2 seconds, and measure them.

## Build sequence and acceptance checks

0. **Interop spike (headless).**
   - A Node script using real `yjs` and `y-protocols` connects to the Rust server as two clients. Simultaneous edits converge and awareness states propagate.
   - After a server kill and restart, a fresh client receives identical text, restored from snapshot plus updates.
   - An observer's update is rejected, and that client recovers through a forced resync.
   - A ticket for one room cannot attach to another room.
1. **Collaboration prototype.** Two browser sessions converge after simultaneous edits and reconnects without losing acknowledged changes. With all clients closed, a server restart preserves acknowledged edits.
2. **Interview workflow.** Login, guest join, invitation, admission, roles, timer, and session completion work end to end. Unauthorized users cannot read or modify a session. Both participants can review the report. Guest session data is purged after the grace window unless the guest claims the session.
3. **Early pilot.** Observe a few pairs using invitations, the editor, and shared reports. Use local code execution for this pilot.
4. **Execution.** Sandboxed C++, Java, and Python runs enforce time, memory, CPU, and output limits. Results refer to the submitted code snapshot and selected runtime. Plain Text cannot be executed. Question sharing and language changes preserve existing candidate work.
5. **Differentiation.** Replay, timestamped feedback, and independent retries help a candidate identify and practice a weakness.
   - Consider text chat and private interviewer notes after the pilot. Track real session reliability and execution cost as the platform grows.

## Repository layout

    apps/web/         Next.js frontend and Playwright tests
    services/api/     Rust backend (Axum, Tokio, yrs, sqlx)
    services/runner/  Isolated Python, C++, and Java execution
    docs/             Architecture and product decisions
    infra/            Local development and deployment configuration (docker compose for Postgres)

## References

- Next.js client/server components: https://nextjs.org/docs/app/getting-started/server-and-client-components
- Yjs: https://docs.yjs.dev/
- Yrs: https://github.com/y-crdt/y-crdt
- Axum: https://docs.rs/axum
- Rust ownership: https://doc.rust-lang.org/book/ch04-00-understanding-ownership.html
- Sandbox isolation: https://gvisor.dev/docs/architecture_guide/intro/
