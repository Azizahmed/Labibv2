"""Median of each RESULT line from bench.sh, and the held/direct ratio.  python3 -I summarize.py < out"""
import statistics
import sys

vals = {}
for line in sys.stdin:
    p = line.split()
    if len(p) >= 5 and p[0] == "RESULT" and p[3] not in ("", "MB/s", "us", "kB"):
        try:
            vals.setdefault((p[1], p[2]), []).append((float(p[3]), p[4]))
        except ValueError:
            pass
tests = sorted({t for _, t in vals})
for t in tests:
    d = vals.get(("direct", t))
    h = vals.get(("held", t))
    if not d or not h:
        continue
    dm = statistics.median(v for v, _ in d)
    hm = statistics.median(v for v, _ in h)
    unit = d[0][1]
    if unit == "MB/s":
        change = f"{(1 - hm / dm) * 100:.0f}% slower"
    else:
        change = f"+{hm - dm:.0f} {unit} per connection"
    print(f"{t}: direct {dm:.0f} {unit}, held {hm:.0f} {unit} ({change}), n={len(d)}")
for (path, t), v in vals.items():
    if path == "egress":
        print(f"egress {t}: {v[-1][0]:.0f} {v[-1][1]}")
