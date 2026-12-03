import argparse
import hmac
import json
import os
import subprocess
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from bounded import capture

MAX_WIRE = 600_000
MAX_SOURCE = 48 * 1024
MAX_STDIN = 8 * 1024
RESULTS = {"ok", "compile_error", "runtime_error", "timeout", "output_limit"}


def docker_job(job, config):
    container = f"pairprep-run-{uuid.uuid4().hex}"
    command = [
        "docker", "run", "--rm", "--interactive", "--pull=never", "--name", container,
        "--label", "app=pairprep-runner", "--runtime", config.runtime,
        "--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges:true",
        "--user=65534:65534", "--memory=512m", "--memory-swap=512m", "--cpus=1",
        "--pids-limit=64", "--ulimit", "nofile=128:128", "--log-driver=none",
        "--tmpfs", "/work:rw,exec,nosuid,nodev,size=32m,mode=1777",
        "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=16m,mode=1777",
        "--shm-size=8m", config.image_id,
    ]
    started = time.monotonic()
    try:
        code, reason, stdout, _ = capture(command, json.dumps(job).encode(), 20, 200_000)
        if reason:
            result = {"status": reason, "stdout": "", "stderr": "", "exitCode": None}
        elif code == 0:
            result = json.loads(stdout)
            if result["status"] not in RESULTS or any(
                not isinstance(result[key], str) for key in ("stdout", "stderr")
            ) or (result["exitCode"] is not None and not isinstance(result["exitCode"], int)):
                raise ValueError("invalid sandbox response")
        elif code == 137:
            result = {"status": "resource_limit", "stdout": "", "stderr": "", "exitCode": code}
        else:
            result = {"status": "runner_error", "stdout": "", "stderr": "", "exitCode": None}
    except (OSError, KeyError, TypeError, ValueError):
        result = {"status": "runner_error", "stdout": "", "stderr": "", "exitCode": None}
    finally:
        try:
            subprocess.run(
                ["docker", "rm", "-f", container], stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL, timeout=4, check=False,
            )
        except (OSError, subprocess.TimeoutExpired):
            pass
    result["imageId"] = config.image_id
    result["durationMs"] = round((time.monotonic() - started) * 1000)
    return result


def read_job(handler):
    size = int(handler.headers.get("Content-Length", "0"))
    if not 1 <= size <= MAX_WIRE:
        raise ValueError("invalid body size")
    job = json.loads(handler.rfile.read(size))
    if not isinstance(job, dict) or set(job) != {"language", "stdin", "source"}:
        raise ValueError("invalid job")
    if job["language"] not in ("python", "cpp", "java"):
        raise ValueError("invalid language")
    for key, limit in (("source", MAX_SOURCE), ("stdin", MAX_STDIN)):
        if not isinstance(job[key], str) or len(job[key].encode("utf-8")) > limit:
            raise ValueError("invalid text")
    return job


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(5)
        super().setup()

    def log_message(self, *_args):
        pass

    def reply(self, status, body):
        data = json.dumps(body, ensure_ascii=True).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path != "/run":
            self.reply(404, {})
            return
        authorization = self.headers.get("Authorization", "").encode("latin-1")
        if not hmac.compare_digest(authorization, self.server.authorization):
            self.reply(401, {})
            return
        if not self.server.slots.acquire(blocking=False):
            self.reply(503, {})
            return
        try:
            try:
                job = read_job(self)
            except (OSError, ValueError):
                self.reply(400, {})
                return
            self.reply(200, docker_job(job, self.server.config))
        finally:
            self.server.slots.release()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=3002)
    parser.add_argument("--runtime", choices=("runsc", "runc"), default="runsc")
    parser.add_argument("--image", default="pairprep-sandbox:bookworm-v1")
    parser.add_argument("--allow-local-docker", action="store_true")
    cfg = parser.parse_args()
    if cfg.runtime != "runsc" and not cfg.allow_local_docker:
        parser.error("the runc option requires --allow-local-docker for trusted local code")
    secret = os.environ.get("PAIRPREP_RUNNER_TOKEN", "")
    if len(secret) < 32 or not secret.isascii() or not secret.isalnum():
        parser.error("set PAIRPREP_RUNNER_TOKEN to an ASCII alphanumeric secret of at least 32 characters")
    runtimes = subprocess.check_output(["docker", "info", "--format", "{{json .Runtimes}}"], timeout=8)
    if cfg.runtime not in json.loads(runtimes):
        parser.error("the selected Docker runtime is unavailable")
    cfg.image_id = subprocess.check_output(["docker", "image", "inspect", "--format", "{{.Id}}", cfg.image], timeout=8).decode().strip()
    server = ThreadingHTTPServer(("127.0.0.1", cfg.port), Handler)
    server.authorization = f"Bearer {secret}".encode()
    server.slots = threading.BoundedSemaphore(2)
    server.config = cfg
    print(f"PairPrep runner listening on {server.server_address[1]}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
