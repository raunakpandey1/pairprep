# Deploy PairPrep to Render and Vercel

This configuration creates an **invite-only pilot** on a public HTTPS URL. Guests enter with a room link and a display name. Interviewers use an organizer signup code to create accounts. Sessions stay private. Enable hosted code execution only after the separate Linux runner has been verified.

## Deployment order

1. Push the project source and its MIT license to your GitHub repository. Keep database credentials, signup codes, local environment files, and interview data out of the repository.
2. Create or reserve the Vercel production project and note its stable URL, such as `https://pairprep-example.vercel.app`. Select **Next.js**, choose `apps/web` as Root Directory, and use `npm run build` so the Monaco assets are included.
3. In Render, create a Blueprint from the repository's root `render.yaml`. Review the paid API and PostgreSQL plans before applying it. Set `PAIRPREP_PUBLIC_ORIGIN` to the exact Vercel production origin with no trailing slash. Set `PAIRPREP_PILOT_SIGNUP_CODE` to a separate secret, such as the output of `openssl rand -hex 24`. Render supplies the internal database connection string.
4. Copy the actual Render service URL. In the Vercel project's **Production** environment, set the values below. Then redeploy the frontend. Browser WebSocket settings are built into the frontend at deploy time.

| Vercel variable | Example value |
| --- | --- |
| `PAIRPREP_API_ORIGIN` | `https://pairprep-api.onrender.com` |
| `NEXT_PUBLIC_PAIRPREP_WS` | `wss://pairprep-api.onrender.com` |
| `NEXT_PUBLIC_PAIRPREP_SOCKET_TICKETS` | `1` |

Keep one Render API instance for the pilot. The current API keeps active rooms and one-use connection tickets in memory. The database persists saved edits and reports. The Blueprint restricts database connections to Render's private network.

The browser uses the Vercel origin for ordinary API calls. The Next.js route forwards the session cookie, request origin, and room credential to Render. Live editing connects directly to Render with a room-specific ticket that expires in 30 seconds and can be used once. A preview domain needs its own test API or a separately configured allowed frontend origin.

## Verify before sending an invitation

- Confirm that `https://<render-api-host>/health` returns HTTP 204.
- From Vercel, sign up using the pilot code, create a room, and present a question.
- Open the invite on a second device. Confirm that the candidate stays in the waiting room even if the host changes the question.
- Admit the candidate and confirm the shared question appears. Type, reconnect, and verify the saved draft.
- End the interview and open the report from both browsers. Confirm an unrelated browser cannot see the report.

The first pilot keeps the Run button unavailable. Hosted execution needs the separate [Linux runner](../services/runner/README.md), configured with `PAIRPREP_RUNNER_URL` and `PAIRPREP_RUNNER_TOKEN` on Render. Keep using your local runner if you want to include code execution in an on-device mock.

## References

- [Render Blueprint specification](https://render.com/docs/blueprint-spec)
- [Render WebSockets](https://render.com/docs/websocket)
- [Vercel environment variables](https://vercel.com/docs/environment-variables)
