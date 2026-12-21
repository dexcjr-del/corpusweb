#!/usr/bin/env python3
"""Bee corpusweb autopublish.

Read-only refresh of the public Collision Map snapshot, fail-closed privacy audit,
publish only when content actually changed. Never reads .env or secret files.
If GitHub push auth is unavailable, the verified snapshot and diff stay local.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

LANE = Path(__file__).resolve().parent
STATE = Path(os.environ.get("CORPUSWEB_AUTOPUBLISH_STATE", "/home/dex/carter-os/state/corpusweb-autopublish"))
REPO = STATE / "repo"
REPO_URL = "https://github.com/dexcjr-del/corpusweb.git"
ET = ZoneInfo("America/New_York")

FENCE = re.compile(
    r"decoy|fake_notebook|house-internal|carteros:|disclosure:|ancestry|\bdexter\b|\bdanielle\b|"
    r"100\.\d+\.\d+\.\d+|192\.168\.|/Users/|/home/dex|\.ts\.net",
    re.I,
)


def log(msg: str) -> None:
    stamp = datetime.now(timezone.utc).astimezone(ET).strftime("%Y-%m-%d %I:%M %p ET")
    line = f"{stamp} {msg}"
    print(line, flush=True)
    STATE.mkdir(parents=True, exist_ok=True)
    with (STATE / "autopublish.log").open("a", encoding="utf-8") as fh:
        fh.write(line + "\n")


def run(cmd, cwd=None, timeout=300, env=None):
    return subprocess.run(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout, env=env)


def fingerprint(snap: dict) -> str:
    s = {k: v for k, v in snap.items() if k not in ("generated_at_utc", "generated_at_et", "growth")}
    return hashlib.sha256(json.dumps(s, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def ensure_repo() -> None:
    STATE.mkdir(parents=True, exist_ok=True)
    if not (REPO / ".git").is_dir():
        res = run(["git", "clone", "--branch", "main", REPO_URL, str(REPO)], timeout=180)
        if res.returncode != 0:
            raise SystemExit("clone failed: " + res.stderr.decode()[-400:])
    else:
        run(["git", "fetch", "origin", "main"], cwd=REPO, timeout=120)
        res = run(["git", "reset", "--hard", "origin/main"], cwd=REPO, timeout=60)
        if res.returncode != 0:
            raise SystemExit("reset failed: " + res.stderr.decode()[-400:])


def main() -> int:
    ensure_repo()
    script = REPO / "scripts" / "refresh_snapshot.py"
    published = REPO / "data" / "corpus-map-snapshot.json"
    candidate = STATE / "candidate.json"
    if candidate.exists():
        candidate.unlink()

    env = os.environ.copy()
    env["CORPUSWEB_EVE_HOST"] = env.get("CORPUSWEB_EVE_HOST", "eve@100.78.82.16")
    env["CORPUSWEB_SSH_KEY"] = env.get("CORPUSWEB_SSH_KEY", str(Path.home() / ".ssh" / "sk_gateway_ed25519"))
    env["CORPUSWEB_FETCH_BEE_LATEST"] = "0"
    env["GIT_TERMINAL_PROMPT"] = "0"

    res = run(
        [sys.executable, str(script), "--out", str(candidate), "--prev", str(published)],
        cwd=REPO,
        timeout=420,
        env=env,
    )
    out = res.stdout.decode(errors="replace")
    err = res.stderr.decode(errors="replace")
    if res.returncode != 0 or not candidate.is_file():
        log("ABORT refresh/audit failed rc=%s %s" % (res.returncode, (err or out)[-500:].replace("\n", " ")))
        return 2

    snap = json.loads(candidate.read_text(encoding="utf-8"))
    blob = json.dumps(snap, ensure_ascii=False)
    hit = FENCE.search(blob)
    if hit:
        log("ABORT privacy gate: fenced string present")
        candidate.unlink(missing_ok=True)
        return 3

    prev = json.loads(published.read_text(encoding="utf-8"))
    new_fp = fingerprint(snap)
    old_fp = fingerprint(prev)
    growth = snap.get("growth") or {}
    delta = growth.get("delta") or {}

    status = {
        "checked_at_et": datetime.now(timezone.utc).astimezone(ET).strftime("%Y-%m-%d %I:%M %p ET"),
        "previous_fingerprint": old_fp,
        "candidate_fingerprint": new_fp,
        "changed": new_fp != old_fp,
        "delta": delta,
        "growth_note": growth.get("note"),
        "pushed": False,
        "push_auth": "unknown",
    }

    if new_fp == old_fp:
        status["result"] = "unchanged"
        (STATE / "last-status.json").write_text(json.dumps(status, indent=2) + "\n", encoding="utf-8")
        candidate.unlink(missing_ok=True)
        log("unchanged: 0 churn, no commit")
        return 0

    # Real content change. Keep verified snapshot + diff locally either way.
    (STATE / "verified-snapshot.json").write_bytes(candidate.read_bytes())
    (STATE / "last-diff.json").write_text(json.dumps({
        "delta": delta,
        "recent_mutations": growth.get("recent_mutations") or [],
        "note": growth.get("note"),
        "previous_snapshot_et": growth.get("previous_snapshot_et"),
        "last_pulse_et": growth.get("last_pulse_et"),
    }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    published.write_bytes(candidate.read_bytes())
    run(["git", "add", "data/corpus-map-snapshot.json"], cwd=REPO)
    msg = "Autopublish snapshot: %s new bridges, %s new sub-nodes, %s Nemo promotions" % (
        delta.get("new_bridges", 0), delta.get("new_sub_nodes", 0), delta.get("nemo_promotions", 0)
    )
    commit = run(["git", "-c", "user.name=Bee corpusweb-autopublish", "-c", "user.email=bee-autopublish@local", "commit", "-m", msg], cwd=REPO)
    if commit.returncode != 0:
        log("ABORT commit failed: " + commit.stderr.decode()[-300:])
        status["result"] = "commit-failed"
        (STATE / "last-status.json").write_text(json.dumps(status, indent=2) + "\n", encoding="utf-8")
        return 4

    push = run(["git", "push", "origin", "HEAD:main"], cwd=REPO, timeout=120, env=env)
    if push.returncode == 0:
        status["pushed"] = True
        status["push_auth"] = "available"
        status["result"] = "published"
        status["commit"] = run(["git", "rev-parse", "HEAD"], cwd=REPO).stdout.decode().strip()
        log("published " + status["commit"])
        (STATE / "last-status.json").write_text(json.dumps(status, indent=2) + "\n", encoding="utf-8")
        return 0

    status["push_auth"] = "missing"
    status["result"] = "changed-local-only"
    status["push_error"] = (push.stderr.decode(errors="replace") or push.stdout.decode(errors="replace"))[-300:]
    status["local_commit"] = run(["git", "rev-parse", "HEAD"], cwd=REPO).stdout.decode().strip()
    (STATE / "last-status.json").write_text(json.dumps(status, indent=2) + "\n", encoding="utf-8")
    log("changed, verified snapshot kept locally; GitHub push auth unavailable")
    return 0


if __name__ == "__main__":
    sys.exit(main())
