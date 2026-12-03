# PairPrep

PairPrep is an open-source platform for mock coding interviews. Create a room, share its 6-character code or link, and work through a problem together in a shared plain-text editor. Pick a problem from the built-in bank, with full statements, examples, and constraints, or write your own. Guests can host or join without an account. Both participants can review the finished interview, and an account keeps sessions in your history. [MIT license](LICENSE)

[Try PairPrep online](https://pairprepmock.vercel.app/)

## Run locally

Install Git, Node.js 22 or later, stable Rust, Docker with Compose, and OpenSSL. Clone the repository and open it in your terminal.

```sh
git clone https://github.com/raunakpandey1/pairprep.git
cd pairprep
```

1. Copy the environment template to `.env`. Set `PAIRPREP_DB_PASSWORD` in `.env` to the output of `openssl rand -hex 24`, then start PostgreSQL.

   ```sh
   cp .env.example .env
   openssl rand -hex 24
   # Set PAIRPREP_DB_PASSWORD in .env before running the next command.
   docker compose --env-file .env -f infra/compose.yaml up -d --wait
   ```

2. Start the Rust API in one terminal.

   ```sh
   . ./.env
   APP_ENV=dev DATABASE_URL="postgres://pairprep:${PAIRPREP_DB_PASSWORD}@127.0.0.1:55432/pairprep" \
     cargo run --locked --manifest-path services/api/Cargo.toml
   ```

3. Start Next.js in another terminal.

   ```sh
   npm --prefix apps/web ci
   npm --prefix apps/web run dev
   ```

Open [PairPrep on localhost](http://127.0.0.1:3000), create an interview room, and join it from a second browser profile with the room code or link.

## Contribute

1. Check the existing issues, then open an issue for a bug or proposed change. Include steps to reproduce a bug or a short description of the behavior you want to change. [GitHub issues](https://github.com/raunakpandey1/pairprep/issues)
2. Fork the repository, clone your fork, and create a branch from `main`. Run the checks for the code you changed.

   ```sh
   cargo test --locked --manifest-path services/api/Cargo.toml
   cargo clippy --locked --manifest-path services/api/Cargo.toml --all-targets -- -D warnings
   npm --prefix apps/web run typecheck
   npm --prefix apps/web run build
   ```

3. Push the branch to your fork and open a pull request against `raunakpandey1/pairprep:main`. Explain the change, list the checks you ran, and link the issue with `Closes #123` when the PR resolves it. [GitHub pull requests](https://github.com/raunakpandey1/pairprep/pulls)
