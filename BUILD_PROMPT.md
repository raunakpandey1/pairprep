# PairPrep Build and Review Prompt

Read the repository's `README.md` for the product plan and architecture, and `LICENSE` for the MIT license. Use the [implementation plan](docs/IMPLEMENTATION_PLAN.md) for the current phase order and completion checks. PairPrep is a free, open-source platform for practicing coding interviews with a friend or mentor. The interviewer creates a room and sends a link. The candidate joins as a guest or as a signed-up user and writes code while the interviewer observes or helps. Signed-up candidates can later review the question, final code, and published feedback.

## Decisions already made

- **Frontend:** Next.js with TypeScript, Monaco loaded client-only, y-monaco, Yjs 13.6.31 and y-protocols 1.0.6, as verified in Phase 0.
- **Backend:** Rust with Axum, Tokio, yrs 0.28.2, and sqlx. Learning Rust is a project goal.
- **WebSocket handler:** written directly on `yrs::sync`, not on community Axum wrapper crates.
- **Database:** PostgreSQL.
- **Candidates:** guests join without signup, and their data is purged after the session's grace window. Signed-up candidates have retained history. See "Candidate identity and data retention" in the README.
- **Deferred:** text chat and private interviewer notes.

Do not reopen these decisions without a measured reason. Ask only about decisions that materially affect the build. If this is a review session, return your findings without modifying files.

## Product requirements

- **Roles and session flow:** the first release supports one interviewer and one candidate. The interviewer signs in, creates a session, sends an invitation, admits the candidate, and ends the session.
  - A candidate can join as a guest with only a display name.
  - A guest can choose "Sign up to keep this session" before the grace window ends.
  - A signed-up candidate opening the link is attached to their account automatically.
- **Room:** a shared code editor, a timer, and a resizable, collapsible question panel. The interviewer can observe or enable co-editing. The server enforces room access and edit permissions.
- **Questions:** the interviewer can paste a custom question into the editor or present it in the side panel.
  - Offer an explicit, server-performed insert-as-comment action for programming modes that preserves candidate code. Use line comments, and neutralize Java `\uXXXX` escapes.
  - The interviewer can browse DSA sheets such as Blind 75 and NeetCode privately and explicitly present a selected question.
  - Start with curated titles, metadata, and source links. Use original or permitted statements for in-room examples and constraints.
- **Languages:** Plain Text, C++, Java, and Python, with one Y.Text per language so each draft is preserved when participants switch modes.
  - The server seeds starter templates once; clients never do.
  - Plain Text supports pseudocode.
  - When execution is added, support full programs in C++, Java, and Python, with custom input, compiler or runtime errors, and output.
- **History:** signed-up participants can review saved sessions and published feedback. Both participants can open guest reports during the grace period. Preserve the presented question and final code. Record every document update with timestamp and participant so replay can be added later. Retries create independent practice attempts.

## Collaboration rules

The README's "Collaboration architecture" section defines these; this list is a summary.

- Everything outside the code text is server-authoritative and stored as Postgres rows, sent as custom messages on the same WebSocket: active language, presented question, timer, admission, and the co-edit flag.
- A Tokio mutex serializes changes to a room and its yrs document. Never hold a yrs transaction across `.await`.
- The client sets Monaco read-only for observers. The server answers observers' sync requests without starting an upload handshake. It rejects observer writes and allows awareness messages. When the server drops an update, it forces that client to discard its local document and resync.
- An edit is acknowledged once its update is committed to `doc_updates`. The acknowledgment identifies the latest committed upload for that connection. The UI shows "Saved" when all pending local edits are acknowledged.
- Hosted production uses Postgres-backed session cookies and one-use, expiring WebSocket tickets scoped to a room. Anyone can create an account or start an interview as a guest. A guest can sign in or create an account when they choose to save a finished interview.

## First implementation milestone

The local workflow spans Phases 0–2. Use the headless and Playwright suites to verify changes. Phases 4 and 5 are implemented locally, including the runner, session replay, timestamped feedback, and private practice retries. Phase 3 needs real practice pairs. See the pilot checklist in the development journey.

**Phase 0: headless interop spike.** Before any UI work, prove with a Node test script that uses real `yjs` and `y-protocols` against the Rust server:

1. Two clients' simultaneous edits converge, and awareness states propagate between them.
2. After a server kill and restart, a fresh client receives identical text, restored from snapshot plus updates.
3. An observer's update is rejected, and that client recovers through a forced resync.
4. A ticket for room A cannot attach to room B.

**Phase 1: local two-browser prototype.** Deliver a minimal room with:

- a shareable link
- interviewer and candidate views
- guest join
- editor modes
- connection and "Saved" status
- a clearly identified local development identity for the interviewer, which only starts when `APP_ENV=dev` is set and the server is bound to localhost

Use PostgreSQL for durable state. Add local startup instructions (docker compose for Postgres, `cargo run` for the API, `npm run dev` for the web app), an example environment file with placeholder values, and any database migrations required.

Demonstrate these behaviors through the browser. Automate the regression checks with Playwright (two browser contexts) and `cargo test`.

1. A guest candidate joins the interviewer's room from a separate browser context. The interviewer sees edits and the candidate's named cursor.
2. When co-editing is enabled, simultaneous edits converge. When it is disabled, the server rejects edits from the observer role and the observer's client resyncs.
3. After a brief disconnect, the clients reconnect and converge. With all clients closed, acknowledged edits survive a server restart.
4. A participant cannot open another room by changing its ID, and cannot edit after losing permission, including edits in flight when permission changed.
5. Both participants see the active language. Switching away and back restores the previous draft.

Room isolation, permission enforcement, and durable sync are completion criteria for this milestone. Keep the prototype local while development identities are enabled.

## Subsequent milestones

1. Add account login, guest-to-account claiming, invitation admission, room controls, custom questions, and the DSA sheet picker.
2. Add shared reports with question snapshots, final drafts, and published feedback. Test that either participant can keep a report and that guest access expires for each participant independently. Remove reports nobody keeps after the grace period.
3. Pilot the invite, editor, and report with real pairs using a separate calling app and local code execution.
4. Verify the implemented isolated execution service with restricted networking and time, CPU, memory, and output limits.
   - Keep the runner separate from application credentials and the database.
   - Take the source from the selected saved draft revision. Define the Run behavior when local edits are still pending.
   - Link each result to its exact source snapshot, runtime, and input.
   - Require a signed-up account in the room for Run, with per-user and per-session quotas.
5. Add replay, feedback tied to moments in the session, and independent retries.
6. Add text chat and private interviewer notes. Keep the notes accessible only to the interviewer and separate from shared feedback.

Defer integrated video, matching, and AI coaching until the core practice workflow has been tested with real pairs.

After an implementation pass, report what runs locally, the commands and checks used to verify it, and any gaps that affect the demo.
