# PairPrep issues and decisions

Keep one entry per meaningful issue or decision. Record what happened, the options considered, why the chosen option fit the current phase, and what would change the decision.

| Issue or decision | What we chose | Why it fit |
| --- | --- | --- |
| We had no evidence that the two collaboration implementations would interoperate. | Run a headless test with real Yjs clients and a Rust backend before adding Monaco. | It isolated the protocol and persistence from UI problems. It also gave later phases a regression suite. |
| Go and Rust were both plausible backends. | Start with Rust, Axum, and Yrs. Pin the versions exercised by the spike. | Learning Rust was part of the project. Yrs let the same server own authorization and read the shared document for reports. Both languages could have served the product. Geekbench or framework benchmarks would tell us little about PairPrep's actual edit latency. |
| A normal sync reply could be mistaken for an observer trying to write. | Give observers a handshake that only downloads missing state. Reject observer writes and rebuild the observer's local document if it diverges. | Observers can reconnect normally. Server enforcement still applies even if an editor sends an unexpected change. |
| Receiving an edit and saving it are separate events. | Acknowledge an ordered upload only after PostgreSQL confirms the write. Restore the document from its saved snapshot and updates. | The UI can tell which edits are durable, and a fresh client can recover them after a restart. A write per upload is acceptable for the local prototype. |
| Switching languages could overwrite code already typed in another language. | Keep one shared text per language and persist the selected language as a room setting. | Both browsers switch together while each language keeps its own draft. |
| Accounts add friction during the first practice session, but reports are useful afterward. | Let guests open or join rooms, and let either participant keep a report in their history by creating an account or signing in. | The first interview can start immediately. Each guest gets 24 hours to review the report and decide whether to save it. |
| Code execution and replay could delay getting feedback from actual pairs. | Pilot the core interview and report workflow with local code execution and an external calling app. | It tests the part that makes PairPrep useful before spending time on hosted runtimes and replay. |
| The default Node executable inside the test shell was too old for Next.js. | Run the project with Node.js 22 and list it in the setup instructions. | The installed Node 22 runtime satisfies the frontend requirement and lets the browser test start. |
| The editor controls reflect server-confirmed permissions. | Check the updated room state after clicking co-edit. Check Monaco’s cursor label through its generated CSS. | These checks measure what the user sees without treating a server round trip or a zero-width decoration as a failure. |
| The project needs room for community reuse. | Use the MIT license. | It gives contributors and self-hosters broad reuse rights, including commercial forks that retain the required notices. |

| Phase 4 runner issue | Decision | Why |
| --- | --- | --- |
| A draft can change between pressing Run and the API reading it. | Compare a hash of the visible source with the active saved draft under the room lock. | A mismatch produces a retry instead of running a surprised participant's newer or older draft. |
| Candidate programs need a smaller trust boundary than the application. | Use a separate runner, one container per job, and gVisor as the default. | The execution workload has no need for database access, application credentials, or outbound networking. |
| The first image copied two Python files to a single file path. The job exited without producing JSON. | Copy both files into an explicit directory and run real jobs against the built image. | The HTTP smoke tests verify packaging and capture in addition to checking the Python code. |

| Phase 5 issue | Decision | Why |
| --- | --- | --- |
| A final solution does not capture how the candidate got there. | Rebuild each language draft from the original CRDT snapshot and saved updates in sequence order. Fetch the log in pages. | The replay shows durable code changes and can rewind without touching the original session. |
| A run is tied to the submitted source, even if more edits arrive at the same time. | Display the run's stored source snapshot when a run marker is selected. | The code shown beside a run matches its actual input. |
| A retry could contaminate the evidence from the interview. | Start a private solo room owned by the retained candidate. Copy the question and seed fresh editor buffers. | The candidate can use the same editor and runner while the original code, results, and feedback remain available for review. |

| Remote pilot issue | Decision | Why |
| --- | --- | --- |
| The waiting-room UI hid the question while room messages still carried it. | Generate room messages for each recipient. Waiting guests receive only whether the room has ended. | Admission now controls what the server transmits, including when the interviewer changes the question. |
| The frontend and editing connection use different managed origins. | Keep browser API requests on Vercel and connect the editor to Render with expiring, one-use WebSocket tickets. | Session cookies stay on the frontend origin while the existing Rust server handles live state. |
| Releases need to work from one repository across two providers. | Use the providers’ GitHub integrations on `main`, with Vercel rooted at `apps/web` and Render at `services/api`. Scope the pilot variables to Production and disable automatic Vercel previews. | The hosting services build from Git and hold their own runtime settings. A single production origin matches the pilot API configuration. Revisit previews when there is a separate test API. |
| Public guest rooms can be abandoned, and two participants may make different choices about saving a report. | Auto-close unsaved guest-only rooms after 24 hours. Delete reports nobody saved after the review window and expire each unclaimed guest's access independently. | The database can recover active drafts while account histories keep saved work and guest report access stays temporary. |

## Remaining issues

- Verify the provider connections and first Git-triggered release, then run the remote pilot checks from two devices.
- The PostgreSQL test port can vary locally. Use a dedicated test database and keep the API and browser environment settings aligned.
