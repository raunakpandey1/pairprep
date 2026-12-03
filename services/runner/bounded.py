import os
import selectors
import signal
import subprocess
import tempfile
import time


def capture(command, input_bytes, deadline, limit, *, cwd=None):
    """Return the process result while bounding time and combined output."""
    with tempfile.TemporaryFile(dir=cwd) as input_file:
        input_file.write(input_bytes)
        input_file.seek(0)
        with subprocess.Popen(
            command, stdin=input_file, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            cwd=cwd, start_new_session=True,
        ) as process, selectors.DefaultSelector() as selector:
            streams = {"stdout": bytearray(), "stderr": bytearray()}
            selector.register(process.stdout, selectors.EVENT_READ, "stdout")
            selector.register(process.stderr, selectors.EVENT_READ, "stderr")
            end = time.monotonic() + deadline
            reason = None
            remaining = limit
            try:
                while selector.get_map():
                    wait = end - time.monotonic()
                    if wait <= 0:
                        reason = "timeout"
                        break
                    for key, _ in selector.select(wait):
                        chunk = os.read(key.fd, 4096)
                        if not chunk:
                            selector.unregister(key.fileobj)
                            continue
                        streams[key.data].extend(chunk[:remaining])
                        if len(chunk) > remaining:
                            reason = "output_limit"
                            break
                        remaining -= len(chunk)
                    if reason:
                        break
                if not reason:
                    try:
                        process.wait(timeout=max(0, end - time.monotonic()))
                    except subprocess.TimeoutExpired:
                        reason = "timeout"
            finally:
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                process.wait()
            return process.returncode, reason, bytes(streams["stdout"]), bytes(streams["stderr"])
