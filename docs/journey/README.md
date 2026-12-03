# PairPrep development journey

PairPrep started as a shared coding room for mock interviews. The plan grew to include question sheets, structured feedback, and session history so partners could review what happened after the call. We chose MIT for the code and plan to offer a free hosted service.

| Phase | Work | Evidence |
| --- | --- | --- |
| 0 | Built the Rust and Yjs interoperability spike and Postgres persistence. | The headless suite covers concurrent edits, presence, observer recovery, room scope, offline updates, and restart recovery. |
| 1 | Connected the Next.js and Monaco workspace to Rust. Added shareable rooms, separate drafts, presence, interviewer observe mode, and save status. | The browser suite exercises the interviewer and candidate in separate contexts. |
| 2 | Added sign-in, guest admission, a timer, question presentation, session reports, feedback, and guest claiming and expiry. | The rehearsal covers the workflow from creating a room to opening its report and testing guest history. |
| 3 | Prepared the real-user pilot. | The checklist below is ready for recruiting. Real-user sessions and findings are still pending. |
| 4 | Added a separate runner, shared console, and execution history for Python, C++, and Java. | Local verification covers the three toolchains, isolation settings, failure modes, and the run report. The Linux gVisor deployment is pending. |
| 5 | Added a session timeline, timestamped interviewer feedback, and independent solo practice attempts. | Browser and API checks cover replay, feedback permissions, and original draft preservation. |

## Verification on December 1, 2026

The local browser rehearsal exercised two independent Chrome contexts. The headless suite also checked that a saved room report, question comments, and feedback could be loaded after an API restart. These checks establish local behavior ahead of the real-user pilot.

The Phase 4 runner smoke suite passed for all three languages, compiler and runtime failures, timeouts, output limits, and network and credential isolation. The browser run passed from stale-draft rejection to the saved report. These checks used the local Docker runtime. The runner defaults to gVisor for a hosted setup.

Phase 5 replays each language independently using saved document updates. Run markers show the exact submitted draft and output. A retained candidate can start a retry from their report. The retry copies the question and opens with starter code.

## Remote pilot preparation

Prepared the Render Blueprint and Vercel frontend configuration. The browser test checks the actual messages sent to waiting guests, both when they join and when the host changes the question. It also checks the same flow across separate HTTPS frontend and WebSocket origins.

On December 2, 2026, configured Git-based releases from `main`. Vercel builds the Next.js project under `apps/web`, and Render builds changes under `services/api`. Verified both configuration files locally and confirmed the release configuration reached GitHub. The first end-to-end hosted deployment and a real-user remote interview still need verification.

The public release now lets guests create rooms as well as join them. Either participant can save a finished report to an account. The review window remains 24 hours for guests. Unsaved guest rooms left open close after 24 hours and begin their review window.

Verified guest hosting, candidate admission, reconnect, and open signup in two Chrome contexts against the production build over local HTTPS. The database tests verified that unclaimed reports expire and a saved report stays in its owner's history. The collaboration suite passed its restart and replay checks.

## Phase 3 pilot checklist

- Start with a few pairs who already practice coding interviews together. Schedule one real mock interview per pair.
- Use two browser windows or profiles on the same machine for the local walkthrough. Use the [managed deployment guide](../MANAGED_DEPLOYMENT.md) to verify the hosted setup before inviting remote users. The current developer server binds to loopback.
- Have the interviewer create a guest room, share the link, admit the candidate, choose a question, and start the timer. Use an external calling app and have the candidate run code in their own development environment.
- End the room, publish one concrete piece of feedback, and ask both partners to open the report. Tell guests before starting that reports expire after 24 hours unless claimed.
- Record where a pair needed help, whether they reviewed their report afterward, and whether they chose another session. Look for repeat practice and specific improvements to the workflow.

After each phase, add the date, work shipped, checks run, and unresolved items here. Add tradeoffs and setbacks to the [decision log](../decisions/README.md), and promote verified stories to the [interview notes](../interview/README.md).
