# PairPrep code runner

The Rust API sends the selected saved source and standard input to this worker. The worker starts a fresh container for each run and returns bounded output and diagnostics. It needs a Docker daemon, a prebuilt image, and a shared runner token. It has no application database connection.

## Local tests on macOS

From the repository root, build the image:

```sh
docker build -t pairprep-sandbox:bookworm-v1 services/runner
```

Generate a token once with `openssl rand -hex 32`. Set `PAIRPREP_RUNNER_TOKEN` to that value in the API and worker terminals. Then start the worker for your own trusted local samples:

```sh
python3 -B services/runner/server.py --runtime runc --allow-local-docker
```

Set `PAIRPREP_RUNNER_URL=http://127.0.0.1:3002` in the API terminal and start the API and frontend as described in the [implementation plan](../../docs/IMPLEMENTATION_PLAN.md). The tests below require the worker and the same token.

```sh
python3 -B services/runner/smoke_test.py
PAIRPREP_TEST_RUNNER=1 npm --prefix apps/web run test:e2e -- --grep 'saved guest draft'
```

## Hosted execution

Use a dedicated Linux runner host with gVisor registered as `runsc` in Docker. Build and inspect the sandbox image on that host and start the worker with its default runtime. The worker binds to loopback. Put an HTTPS reverse proxy on a private interface with access restricted to the application service. Set the Rust API's runner URL to that HTTPS endpoint and configure the same runner token. Verify the smoke tests against the hosted setup before accepting public submissions.

The worker pins its jobs to the image ID resolved on startup. Each job runs as an unprivileged user with no external networking, a read-only root filesystem, temporary working directories, and no host mounts. Limits are one CPU, 512 MiB memory, 64 processes, 12 seconds for compilation, 3 seconds for execution, and 24 KiB of combined output. The worker and API each accept at most two simultaneous jobs. The API accepts one active run per room, up to eight requests per charged account per minute and 40 per room. A guest run uses the interviewer's quota.

The local Docker fallback is for trusted code. The public service requires the Linux gVisor setup and deployment verification.
