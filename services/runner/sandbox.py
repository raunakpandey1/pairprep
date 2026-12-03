import json
from pathlib import Path
import sys

sys.path.insert(0, "/opt/pairprep")
from bounded import capture

WORK = "/work"
LIMIT = 24_576
JAVA_ARGS = ["-Xmx128m", "-XX:+UseSerialGC", "-XX:ActiveProcessorCount=1", "-XX:-UsePerfData"]
LANGUAGES = {
    "python": ("main.py", ["/usr/bin/python3", "-I", "-B", "-m", "py_compile", "main.py"],
               ["/usr/bin/python3", "-I", "-B", "main.py"]),
    "cpp": ("main.cpp", ["/usr/bin/g++", "-std=c++20", "-O0", "main.cpp", "-o", "program"],
            ["./program"]),
    "java": ("Main.java", ["/usr/bin/javac", *["-J" + value for value in JAVA_ARGS], "Main.java"],
             ["/usr/bin/java", *JAVA_ARGS, "-cp", ".", "Main"]),
}


def execute(job):
    filename, compile_cmd, run_cmd = LANGUAGES[job["language"]]
    Path(WORK, filename).write_text(job["source"], encoding="utf-8")
    code, reason, out, err = capture(compile_cmd, b"", 12, LIMIT, cwd=WORK)
    if reason or code != 0:
        return result(reason or "compile_error", out, err, code)
    code, reason, out, err = capture(run_cmd, job["stdin"].encode("utf-8"), 3, LIMIT, cwd=WORK)
    return result(reason or ("ok" if code == 0 else "runtime_error"), out, err, code)


def result(status, stdout, stderr, code):
    return {
        "status": status, "stdout": stdout.decode("utf-8", "replace"),
        "stderr": stderr.decode("utf-8", "replace"), "exitCode": code,
    }


if __name__ == "__main__":
    print(json.dumps(execute(json.loads(sys.stdin.buffer.read(600_000))), ensure_ascii=True), flush=True)
