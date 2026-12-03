import json
import os
import urllib.request

URL = os.environ.get("PAIRPREP_RUNNER_URL", "http://127.0.0.1:3002") + "/run"
TOKEN = os.environ["PAIRPREP_RUNNER_TOKEN"]
INPUT = "PairPrep\n"


def run(language, source, stdin=""):
    request = urllib.request.Request(
        URL, json.dumps({"language": language, "source": source, "stdin": stdin}).encode(),
        {"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


for language, source in [
    ("python", "print(input())"),
    ("cpp", "#include <iostream>\n#include <string>\nint main(){std::string s; std::getline(std::cin,s); std::cout << s << '\\n';}"),
    ("java", "import java.util.Scanner; public class Main { public static void main(String[] args) { System.out.println(new Scanner(System.in).nextLine()); } }"),
]:
    result = run(language, source, INPUT)
    assert result["status"] == "ok" and result["stdout"] == INPUT, (language, result)
    assert result["imageId"].startswith("sha256:")
    print(f"PASS {language} stdin and output", flush=True)

for name, language, source, status in [
    ("compiler diagnostics", "cpp", "int main() { missing_symbol; }", "compile_error"),
    ("runtime diagnostics", "python", "raise ValueError('example')", "runtime_error"),
    ("time limit", "python", "import time; time.sleep(8)", "timeout"),
    ("output limit", "python", "print('a' * 30000)", "output_limit"),
]:
    result = run(language, source)
    assert result["status"] == status, (name, result["status"], result["stderr"])
    assert len(result["stdout"].encode()) + len(result["stderr"].encode()) <= 24_576
    print(f"PASS {name}", flush=True)

network_check = """import os, socket
print(os.getenv('PAIRPREP_RUNNER_TOKEN'))
with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
    try:
        client.connect(('192.0.2.1', 9))
    except OSError:
        print('no route')
    else:
        print('route available')
"""
result = run("python", network_check)
assert result["status"] == "ok" and result["stdout"] == "None\nno route\n", result
print("PASS no external route or runner token in job", flush=True)
