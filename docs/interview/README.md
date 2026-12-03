# PairPrep interview questions and STAR answers

Use these as rehearsal notes. **STAR** means Situation, Task, Action, and Result. In an interview, name the parts you personally designed, implemented, or verified. Keep results tied to evidence and call out work still planned.

## Why did you prototype collaboration before the UI?

- **Situation:** PairPrep depends on live code moving reliably between two participants. The browser used Yjs and the proposed backend used Rust and Yrs.
- **Task:** Verify that both implementations handled the same updates before building the full editor.
- **Action:** Use real Yjs clients against a small Rust WebSocket server with a PostgreSQL update log. Exercise simultaneous edits, permissions, disconnects, and restart recovery.
- **Result:** The headless suite passed those checks and became a regression test for the browser milestone. It provided no production load numbers.

## How did you prevent an interviewer in observe mode from editing?

- **Situation:** The interviewer should be able to see the candidate's code and cursor during practice. Yjs uses a handshake that can also carry document updates.
- **Task:** Enforce read-only mode on the server while still allowing an observer to reconnect.
- **Action:** Give observers a download-only handshake and reject document uploads at the server. Use the room's current editing permission when deciding whether to save an update.
- **Result:** The tests verified that observers still received code, a rejected observer change did not reach the room, and the observer could rebuild from the authoritative document.

## How did you make the Saved indicator reliable?

- **Situation:** Browsers render their edits before the server commits them.
- **Task:** Make Saved correspond to recoverable work.
- **Action:** Track uploads in connection order and respond with the highest acknowledged upload after its database write. Persist snapshots and committed updates so a new API process can reconstruct the draft.
- **Result:** A new client loaded the same text after the API process was killed and restarted. The reconnect test also checked acknowledgment of offline edits.

## How did you balance easy onboarding with session history?

- **Situation:** Someone opening an invitation may want to practice immediately and decide about an account afterward.
- **Task:** Make hosting and joining simple while letting participants keep useful feedback voluntarily.
- **Action:** Allow guests to create or join a room. Give both guests time-limited report access and let each participant attach the report to their own account. Expire an unclaimed participant's access even if their partner saves the report.
- **Result:** Browser scenarios cover a guest host keeping an interview, a candidate saving to their own history, and a guest report expiring. Whether this policy improves repeat practice remains a question for real users.

## How did you make sure Run used the draft on screen?

- **Situation:** During co-editing, a different version can arrive while someone presses Run.
- **Task:** Run the source they selected and make its result reproducible in a report.
- **Action:** Send a source fingerprint from the browser. The API checks it against the saved draft, records the snapshot and input, and sends the run to an isolated worker only if they match.
- **Result:** The browser test covers rejecting a stale fingerprint and recovering the executed source, input, and result from the interview history.

## How did you add replay without changing the original interview?

- **Situation:** The session report showed the final solution, while the candidate needed to see how an earlier version evolved.
- **Task:** Allow both participants to revisit a specific moment and let the candidate retry independently.
- **Action:** Rebuild a read-only document from the original Yjs snapshot and ordered committed edits. Store feedback with its time and draft language. Create the retry as a separate private room with the original question and fresh starter code.
- **Result:** The browser rehearsal moves between the starter, an earlier run, and the final draft. It opens feedback at the right moment and verifies that finishing a retry preserves the original final code.

## How did you fix the waiting-room privacy issue?

- **Situation:** The waiting page hid the interview question, but the shared WebSocket message still included it.
- **Task:** Enforce admission at the server and keep the join flow easy for guests.
- **Action:** Generate a separate waiting message with only the room's open or closed state. Send question and editor state only after admission.
- **Result:** The browser test checks WebSocket frames before admission and then verifies normal editing after admission.

## How did you set up Git-based deployments for PairPrep?

- **Situation:** PairPrep has a Next.js frontend and a Rust API in the same GitHub repository. The pilot uses a single approved frontend origin.
- **Task:** Make releases repeatable while keeping runtime credentials in the hosting platforms.
- **Action:** Configure both providers to deploy from `main`. Vercel builds `apps/web` and Render builds changes under `services/api`. Scope the pilot environment variables to Production and leave automatic previews disabled.
- **Result:** The deployment settings were checked locally and pushed to GitHub. The first provider-triggered release and hosted smoke test still need verification.

## What would you do before scaling PairPrep?

- **Situation:** The local implementation keeps one Rust process and one PostgreSQL database.
- **Task:** Find out what breaks before introducing additional infrastructure.
- **Action:** Run a real-user pilot, track completed interviews and repeat sessions, and measure edit delivery, reconnects, and server resources. Give each room a clear owner if additional API instances become necessary.
- **Result:** These are planned checks. The project has a local correctness result and no measured production capacity yet.
