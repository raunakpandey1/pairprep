# Deploy PairPrep to Render and Vercel

This configuration creates an **invite-only pilot** on a public HTTPS URL. Guests enter with a room link and a display name. Interviewers use an organizer signup code to create accounts. Sessions stay private. Enable hosted code execution only after the separate Linux runner has been verified.

## Connect GitHub and deploy the pilot

1. Push the project source and its MIT license to your GitHub repository. Connect the same repository to Vercel and Render through their GitHub integrations. For PairPrep, use `raunakpandey1/pairprep`. Keep database credentials, signup codes, local environment files, and interview data out of Git.
2. Import the repository in Vercel. Select **Next.js** and change **Root Directory** from `./` to `apps/web`, which contains `package.json` and `vercel.json`. Leave the build, output, and install overrides off. The repo sets `npm run build` to include Monaco assets. Confirm **Production Branch** is `main` and note the stable production URL, such as `https://pairprep-example.vercel.app`. If the Render API is still being provisioned, the first Vercel build can establish the frontend URL while sign-in and live rooms wait for the backend.
3. In Render, create a Blueprint from the connected GitHub repository using branch `main` and the root `render.yaml`. Review the paid API and PostgreSQL plans before applying it. Set `PAIRPREP_PUBLIC_ORIGIN` to the exact Vercel production origin with no trailing slash. Set `PAIRPREP_PILOT_SIGNUP_CODE` to a separate secret, such as the output of `openssl rand -hex 24`. Render supplies the internal database connection string.
4. Copy the actual service URL from Render once its `/health` endpoint returns HTTP 204. Set the following Vercel variables for **Production** only. Use `https://` for the API origin and `wss://` for live editing, with no path or trailing slash. Redeploy after saving any changes. The two `NEXT_PUBLIC_` settings are included in the browser bundle, so keep secrets in Render.

| Vercel variable | Example value |
| --- | --- |
| `PAIRPREP_API_ORIGIN` | `https://pairprep-api.onrender.com` |
| `NEXT_PUBLIC_PAIRPREP_WS` | `wss://pairprep-api.onrender.com` |
| `NEXT_PUBLIC_PAIRPREP_SOCKET_TICKETS` | `1` |

Keep one Render API instance for the pilot. The current API keeps active rooms and one-use connection tickets in memory. The database persists saved edits and reports. The Blueprint restricts database connections to Render's private network.

The browser uses the Vercel origin for ordinary API calls. The Next.js route forwards the session cookie, request origin, and room credential to Render. Live editing connects directly to Render with a room-specific ticket that expires in 30 seconds and can be used once.

## Release from Git

- Push or merge to `main` to release. Vercel builds the frontend through its GitHub integration. The repository config disables automatic preview deployments because the pilot API accepts a single frontend origin.
- Render automatically deploys changes under `services/api` on `main`. Blueprint changes in `render.yaml` sync separately. Render checks `/health` before sending traffic to the new API instance.
- Both providers build on their infrastructure. Deployment uses their GitHub integrations, and runtime credentials stay in the hosting dashboards.
- After the first push that changes both apps, check Vercel **Deployments** and Render **Events** for that Git commit. Confirm the frontend and API are ready, then run the invitation checks below. Changes that need both apps should keep the API compatible with both frontend versions during the rollout because deployments finish independently.

## Verify before sending an invitation

- Confirm that `https://<render-api-host>/health` returns HTTP 204.
- From Vercel, sign up using the pilot code, create a room, and present a question.
- Open the invite on a second device. Confirm that the candidate stays in the waiting room even if the host changes the question.
- Admit the candidate and confirm the shared question appears. Type, reconnect, and verify the saved draft.
- End the interview and open the report from both browsers. Confirm an unrelated browser cannot see the report.

The first pilot keeps the Run button unavailable. Hosted execution needs the separate [Linux runner](../services/runner/README.md), configured with `PAIRPREP_RUNNER_URL` and `PAIRPREP_RUNNER_TOKEN` on Render. Keep using your local runner if you want to include code execution in an on-device mock.

## References

- [Render Blueprint specification](https://render.com/docs/blueprint-spec)
- [Render automatic deploys](https://render.com/docs/deploys)
- [Render WebSockets](https://render.com/docs/websocket)
- [Vercel Git deployments](https://vercel.com/docs/git)
- [Vercel environment variables](https://vercel.com/docs/environment-variables)
