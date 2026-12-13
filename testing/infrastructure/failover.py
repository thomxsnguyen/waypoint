"""Measure first-attempt readiness responses around a replica interruption."""
import concurrent.futures
import datetime
import http.client
import math
import subprocess
import sys
import time
import urllib.parse

target = urllib.parse.urlsplit(sys.argv[1])
connection = {"http": http.client.HTTPConnection, "https": http.client.HTTPSConnection}[target.scheme]


def probe():
    client = connection(target.netloc, timeout=2)
    start = time.monotonic()
    try:
        client.request("GET", target.path)
        response = client.getresponse()
        response.read()
        success = response.status == 200
        if not success:
            print("HTTP failure", response.status)
    except (OSError, http.client.HTTPException) as exc:
        print("transport failure", repr(exc))
        success = False
    finally:
        client.close()
    return success, (time.monotonic() - start) * 1000


samples = {}
with concurrent.futures.ThreadPoolExecutor(max_workers=48) as pool:
    for phase, seconds in (("before", 5), ("during", 10), ("after", 5)):
        if phase == "during":
            print("interrupt requested", datetime.datetime.now(datetime.timezone.utc), flush=True)
            interrupt = subprocess.Popen(sys.argv[2:])
        start = time.monotonic()
        samples[phase] = []
        for index in range(seconds * 20):
            time.sleep(max(0, start + index / 20 - time.monotonic()))
            samples[phase].append(pool.submit(probe))
    if interrupt.wait() != 0:
        sys.exit("Replica interruption failed")

total = failures = 0
for phase, futures in samples.items():
    results = [future.result() for future in futures]
    latency = sorted(ms for _, ms in results)
    failed = sum(not success for success, _ in results)
    total += len(results)
    failures += failed
    p95 = latency[math.ceil(len(results) * .95) - 1]
    print(f"{phase} requests={len(results)} failed={failed} p95_ms={p95:.2f}")
print(f"total={total} failed={failures}")
if failures:
    sys.exit(1)
