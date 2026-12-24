#!/usr/bin/env python3
"""Refresh data/corpus-map-snapshot.json for the corpusweb.org Collision Map.

Read-only by construction:
  * Every SQLite store is opened with ``file:<path>?mode=ro`` (never written).
  * Only public-safe metadata leaves the stores: counts, public titles/names,
    public URLs, store grades and edge rationales already exported publicly.
  * Personal / house-internal / Disclosure / decoy rows are dropped before write.

Where it runs:
  * On Eve (stores local)            -> reads the local stores read-only.
  * On Bee or any other host        -> runs the same read-only extraction on Eve
                                       over SSH (``python3 -`` stdin), exactly
                                       like the discovery-engine eve_ro helper.
  * Optionally folds in Bee's discovery-engine ``latest.json`` when present
    (local file on Bee, or fetched over SSH from another host).

Usage:
  python3 scripts/refresh_snapshot.py                 # auto-detect
  python3 scripts/refresh_snapshot.py --out data/corpus-map-snapshot.json
  python3 scripts/refresh_snapshot.py --check         # build + audit, no write
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import sys
from datetime import timedelta, datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

STORES_DIR = os.environ.get("CORPUSWEB_STORES_DIR", "/Users/eve/prowler/graph-build/stores")
SILAS_DB = os.environ.get("CORPUSWEB_SILAS_DB", "/Users/eve/prowler/silas-bible-build/spine/silas.db")
EVE_HOST = os.environ.get("CORPUSWEB_EVE_HOST", "eve@eve.tailf38d11.ts.net")
BEE_HOST = os.environ.get("CORPUSWEB_BEE_HOST", "dex@bumblebee-1.tailf38d11.ts.net")
DISCOVERY_LATEST = os.environ.get(
    "CORPUSWEB_DISCOVERY_LATEST", "/home/dex/carter-os/state/discovery-engine/latest.json"
)
ET = ZoneInfo("America/New_York")

# ---------------------------------------------------------------- extraction
# Runs on whichever host holds the SQLite files. Opens every DB read-only.
EXTRACT_SCRIPT = r'''
import sqlite3, json, os, hashlib, re, collections
STORES = %(stores)r
SILAS = %(silas)r

def ro(path):
    c = sqlite3.connect("file:" + path + "?mode=ro", uri=True)
    c.row_factory = sqlite3.Row
    return c

def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

out = {"stores": {}, "sha256": {}}
for name in ["corpus_web", "conf", "music", "pop", "science", "time"]:
    p = os.path.join(STORES, name + ".db")
    out["sha256"][name + ".db"] = sha(p)
out["sha256"]["silas.db"] = sha(SILAS)

for name in ["music", "pop", "science"]:
    c = ro(os.path.join(STORES, name + ".db"))
    s = {}
    for t, col in [("works", "title"), ("people", "name"), ("symbols", "name"),
                   ("traditions", "name"), ("motifs", "name"), ("timeline_events", "label")]:
        s[t] = [r[0] for r in c.execute("select %%s from %%s order by id" %% (col, t))]
    s["claims_by_grade"] = dict(c.execute("select evidence_grade, count(*) from claims group by 1").fetchall())
    s["edges"] = [dict(r) for r in c.execute("select id, from_ref, to_ref, kind, rationale, evidence_grade, status from edges order by id")]
    out["stores"][name] = s

c = ro(os.path.join(STORES, "time.db"))
out["stores"]["time"] = {
    "measurements_by_grade": dict(c.execute("select grade, count(*) from measurements group by 1").fetchall()),
    "measurements": c.execute("select count(*) from measurements").fetchone()[0],
    "predictions": c.execute("select count(*) from predictions").fetchone()[0],
    "counter_cases_by_grade": dict(c.execute("select grade, count(*) from counter_cases group by 1").fetchall()),
    "counter_cases": c.execute("select count(*) from counter_cases").fetchone()[0],
    "exhibits_by_grade": dict(c.execute("select grade, count(*) from exhibits group by 1").fetchall()),
    "edges": [dict(r) for r in c.execute("select id, from_ref, to_ref, kind, rationale, evidence_grade, status from edges order by id")],
}
c = ro(os.path.join(STORES, "conf.db"))
out["stores"]["conf"] = {
    "episodes": c.execute("select count(*) from episodes").fetchone()[0],
    "episodes_by_account": dict(c.execute("select account, count(*) from episodes group by 1").fetchall()),
    "edges": [dict(r) for r in c.execute("select id, from_ref, to_ref, kind, rationale, evidence_grade, status from edges order by id")],
}
c = ro(os.path.join(STORES, "corpus_web.db"))
cw = {}
cw["web_candidates_total"] = c.execute("select count(*) from web_candidates").fetchone()[0]
cw["web_candidates_by_status"] = dict(c.execute("select status, count(*) from web_candidates group by 1").fetchall())
cw["web_candidates_by_channel"] = dict(c.execute("select source_channel, count(*) from web_candidates group by 1").fetchall())
cw["web_candidates_by_source"] = dict(c.execute("select coalesce(source,''), count(*) from web_candidates group by 1").fetchall())
rows = [dict(r) for r in c.execute("select candidate_id, source_channel, status, title, source, source_url, summary, ingested_at from web_candidates")]
tc = collections.Counter()
for r in rows:
    m = re.search(r"target_corpus=([A-Za-z_\-]+)", r["summary"] or "")
    v = m.group(1) if m else None
    tc[v if v and v != "None" else "unassigned"] += 1
cw["web_candidates_by_target_corpus"] = dict(tc)
cw["web_candidates_latest_ingest"] = max((r["ingested_at"] or "") for r in rows) if rows else None
cw["silas_targeted_candidates"] = [
    {k: r[k] for k in ("candidate_id", "title", "source_url", "summary", "status", "ingested_at")}
    for r in rows if "target_corpus=silas" in (r["summary"] or "")
]
cw["recent_candidates"] = [
    {k: r[k] for k in ("candidate_id", "title", "source_url", "summary", "status", "source_channel", "ingested_at")}
    for r in sorted(rows, key=lambda r: r["ingested_at"] or "", reverse=True)[:60]
]
cw["web_scout_facts"] = [dict(r) for r in c.execute(
    "select candidate_id, title, claim, target_corpus, source_url, graded_outcome, graded_by, graded_at, status from web_scout_facts")]
cw["web_experiments"] = [dict(r) for r in c.execute("select experiment_id, title, status from web_experiments")]
cw["web_experiment_edges"] = c.execute("select count(*) from web_experiment_edges").fetchone()[0]
cw["entity_sources_by_corpus"] = dict(c.execute("select corpus, count(*) from entity_sources group by 1").fetchall())
cw["findings"] = c.execute("select count(*) from findings").fetchone()[0]
cw["leads"] = c.execute("select count(*) from leads").fetchone()[0]
try:
    cw["disclosure_boundary"] = [dict(r) for r in c.execute(
        "select boundary_key, order_ref, old_silas_bridge_status, silas_proof_standard, fenced_text_exposed, updated_at from web_disclosure_boundary")]
except Exception:
    cw["disclosure_boundary"] = []
out["stores"]["corpus_web"] = cw

c = ro(SILAS)
s = {}
s["texts"] = c.execute("select count(*) from texts").fetchone()[0]
s["texts_by_version"] = dict(c.execute("select version, count(*) from texts group by 1").fetchall())
s["nodes"] = c.execute("select count(*) from nodes").fetchone()[0]
s["nodes_by_kind"] = dict(c.execute("select kind, count(*) from nodes group by 1").fetchall())
s["theme_nodes"] = [r[0] for r in c.execute("select label from nodes where kind='theme' order by label")]
s["edges"] = c.execute("select count(*) from edges").fetchone()[0]
s["edges_by_status"] = dict(c.execute("select status, count(*) from edges group by 1").fetchall())
s["verified_edges_by_class"] = dict(c.execute("select link_class, count(*) from edges where status='verified' group by 1").fetchall())
s["parse_occurrences"] = c.execute("select count(*) from parse_occurrences").fetchone()[0]
s["parse_by_corpus"] = dict(c.execute("select corpus, count(*) from parse_occurrences group by 1").fetchall())
s["research_docs"] = c.execute("select count(*) from research_docs").fetchone()[0]
s["themes"] = [dict(r) for r in c.execute("select theme_id, name, status from themes order by name")]
s["theme_links"] = c.execute("select count(*) from theme_links").fetchone()[0]
s["theme_links_by_status"] = dict(c.execute("select status, count(*) from theme_links group by 1").fetchall())
out["stores"]["silas"] = s

# ---- fractal drilldown extraction (read-only) ----
fx = {}
c = ro(os.path.join(STORES, "conf.db"))
fx["conf_episodes"] = [dict(r) for r in c.execute("select id, number, title, pub_date, account from episodes order by id")]
fx["conf_phenomena"] = [dict(r) for r in c.execute("select episode_id, phenomenon from episode_phenomena order by phenomenon, episode_id")]
fx["conf_places"] = [dict(r) for r in c.execute("select episode_id, place from episode_places order by place, episode_id")]
# weather / atmosphere mentions inside episode title+description (descriptions themselves are not exported)
WPAT = {
    "weather": r"weather",
    "weather manipulation / geoengineering": r"weather manipulation|geoengineer",
    "hurricane": r"hurricane",
    "storm": r"\bstorm",
    "atmosphere": r"atmospher",
    "climate": r"climate",
    "HAARP": r"haarp",
    "cloud seeding": r"cloud[ -]seed",
    "chemtrails": r"chemtrail",
}
ment = []
term_hits = collections.Counter()
for r in c.execute("select id, title, description from episodes"):
    txt = ((r["title"] or "") + " " + re.sub(r"<[^>]+>", " ", r["description"] or "")).lower()
    hits = [k for k, p in WPAT.items() if re.search(p, txt)]
    for h in hits:
        term_hits[h] += 1
    if hits:
        ment.append({"episode_id": r["id"], "terms": hits, "in_title": [k for k, p in WPAT.items() if re.search(p, (r["title"] or "").lower())]})
fx["conf_weather_mentions"] = ment
fx["conf_weather_term_hits"] = dict(term_hits)
for name in ["music", "pop", "science"]:
    c = ro(os.path.join(STORES, name + ".db"))
    fx[name] = {
        "works": [dict(r) for r in c.execute("select id, key, title, medium, years, creators from works order by id")],
        "people": [dict(r) for r in c.execute("select id, key, name, role from people order by id")],
        "symbols": [dict(r) for r in c.execute("select id, key, name, system, meaning from symbols order by id")],
        "traditions": [dict(r) for r in c.execute("select id, key, name, era, region from traditions order by id")],
        "motifs": [dict(r) for r in c.execute("select id, key, name, description from motifs order by id")],
        "timeline_events": [dict(r) for r in c.execute("select id, work_key, label from timeline_events order by id")],
        "claims": [dict(r) for r in c.execute("select id, subject, predicate, object, source_note, evidence_grade from claims order by id")],
    }
c = ro(os.path.join(STORES, "time.db"))
fx["time"] = {
    "measurements": [dict(r) for r in c.execute("select id, task, domain, grade, source_note from measurements order by id")],
    "predictions": [dict(r) for r in c.execute("select id, who, claim, said_on, target, source_note from predictions order by id")],
    "counter_cases": [dict(r) for r in c.execute("select id, domain, task, grade from counter_cases order by id")],
}
c = ro(os.path.join(STORES, "corpus_web.db"))
fx["registry"] = [dict(r) for r in c.execute(
    "select r.id, r.name, r.entity_type, r.canonical_key, group_concat(distinct es.corpus) corpora, group_concat(es.source_key, ';') source_keys "
    "from registry_entities r join entity_sources es on es.entity_id=r.id "
    "where es.corpus not like 'decoy%%' and es.corpus != 'fake_notebook' group by r.id")]
fx["candidates_weather"] = [
    {"candidate_id": r["candidate_id"], "title": r["title"], "source_url": r["source_url"], "summary": r["summary"], "status": r["status"]}
    for r in c.execute("select candidate_id, title, source_url, summary, status from web_candidates")
    if re.search(r"weather|haarp|geoengineer|cloud seed|hurricane|nowcast", ((r["title"] or "")).lower())
]
c = ro(SILAS)
fx["silas"] = {
    "theme_link_counts": dict(c.execute("select theme_id, count(*) from theme_links group by 1").fetchall()),
    "nodes_by_kind": dict(c.execute("select kind, count(*) from nodes group by 1").fetchall()),
    "theme_nodes": [dict(r) for r in c.execute("select node_id, label from nodes where kind='theme' order by label")],
    "texts_by_version": dict(c.execute("select version, count(*) from texts group by 1").fetchall()),
    "parse_by_corpus": dict(c.execute("select corpus, count(*) from parse_occurrences group by 1").fetchall()),
    "research_docs": c.execute("select count(*) from research_docs").fetchone()[0],
    "books": [dict(r) for r in c.execute("select testament, book_name, count(*) n from parse_occurrences group by 1,2 order by min(occ_id)")],
    "solomon_nodes": [dict(r) for r in c.execute("select node_id, kind, label from nodes where lower(label) like '%%solomon%%' and kind in ('person','place','passage','theme') limit 6")],
    "serpent_nodes": [dict(r) for r in c.execute("select node_id, kind, label from nodes where lower(label) like '%%serpent%%' and kind in ('person','place','passage','theme') limit 6")],
}
out["fractal"] = fx
print(json.dumps(out, ensure_ascii=False))
'''


def stores_are_local() -> bool:
    return os.path.isfile(os.path.join(STORES_DIR, "corpus_web.db")) and os.path.isfile(SILAS_DB)


def ssh_key_args() -> list[str]:
    key = os.environ.get("CORPUSWEB_SSH_KEY")
    if not key:
        for cand in ("~/.ssh/eve_ed25519", "~/.ssh/sk_gateway_ed25519"):
            p = os.path.expanduser(cand)
            if os.path.isfile(p) and os.access(p, os.R_OK):
                probe = subprocess.run(["ssh-keygen", "-y", "-P", "", "-f", p], stdout=subprocess.DEVNULL,
                                       stderr=subprocess.DEVNULL)
                if probe.returncode == 0:
                    key = p
                    break
    return ["-i", key] if key else []


def extract() -> tuple[dict, str]:
    body = EXTRACT_SCRIPT % {"stores": STORES_DIR, "silas": SILAS_DB}
    if "?mode=ro" not in body:
        raise SystemExit("refusing: extraction must open stores with ?mode=ro")
    if stores_are_local():
        res = subprocess.run([sys.executable, "-"], input=body.encode(), stdout=subprocess.PIPE,
                             stderr=subprocess.PIPE, timeout=300)
        where = "local read-only stores"
    else:
        res = subprocess.run(["ssh", *ssh_key_args(), "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", EVE_HOST, "python3 -"],
                             input=body.encode(), stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=300)
        where = f"Eve read-only stores over SSH ({EVE_HOST})"
    if res.returncode != 0:
        raise SystemExit(f"extraction failed rc={res.returncode}: {res.stderr.decode(errors='replace')[:600]}")
    data = json.loads(res.stdout.decode())
    after = data["sha256"]
    return data, where


def load_discovery_latest() -> tuple[dict | None, str]:
    if os.path.isfile(DISCOVERY_LATEST):
        try:
            return json.load(open(DISCOVERY_LATEST, encoding="utf-8")), "local " + DISCOVERY_LATEST
        except Exception as e:  # noqa: BLE001
            return None, f"unreadable: {e}"
    if os.environ.get("CORPUSWEB_FETCH_BEE_LATEST", "1") == "1" and not os.path.isdir("/home/dex/carter-os"):
        try:
            res = subprocess.run(["ssh", *ssh_key_args(), "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", BEE_HOST,
                                  f"test -f {DISCOVERY_LATEST} && cat {DISCOVERY_LATEST} || true"],
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30)
            txt = res.stdout.decode(errors="replace").strip()
            if res.returncode == 0 and txt:
                return json.loads(txt), f"Bee {DISCOVERY_LATEST} over SSH"
        except Exception:  # noqa: BLE001
            pass
    return None, "not present"


# ---------------------------------------------------------------- public-safety filters
PERSONAL_THEME_RE = re.compile(
    r"dexter|carter|danielle|ancestry|family|dna|avenue-queue|personal|testimony|notes|harris|herbert|joby",
    re.I,
)
FENCED_TEXT_RE = re.compile(
    r"\bdexter\b|\bdanielle\b|house-internal|carteros:|disclosure:|decoy|fake_notebook|100\.\d+\.\d+\.\d+|192\.168\.|/Users/|/home/dex|\.ts\.net",
    re.I,
)


# REP-105 (Dec 24, 2026): deterministic PRE-filter for public candidate/scout preview rows.
# Uses the exact forbidden-pattern list that audit() enforces (audit() itself is unchanged and
# remains the final fail-closed gate). A public preview row whose serialized text matches any
# audit forbidden pattern is omitted from the preview list instead of aborting the whole publish.
# Only counts are logged; the matched text is never printed.
AUDIT_FORBIDDEN_PATTERNS = (r"decoy", r"fake_notebook", r"house-internal", r"carteros:", r"disclosure:", r"ancestry",
                            r"\bDexter\b", r"\bDanielle\b", r"/Users/", r"/home/dex", r"\.ts\.net",
                            r"100\.\d+\.\d+\.\d+", r"192\.168\.")
PREFILTER_SKIPPED: dict = {}


def audit_forbidden_hit(row) -> bool:
    blob = json.dumps(row, ensure_ascii=False)
    return any(re.search(pat, blob, re.I) for pat in AUDIT_FORBIDDEN_PATTERNS)


def prefilter_public_row(row, bucket: str) -> bool:
    """Return True if the public preview row must be omitted (matches an audit forbidden pattern)."""
    if audit_forbidden_hit(row):
        PREFILTER_SKIPPED[bucket] = PREFILTER_SKIPPED.get(bucket, 0) + 1
        return True
    return False


def clean_rationale(text: str) -> str:
    t = (text or "").replace("\n", " ").strip()
    t = t.replace("the owner's judgment", "a review judgment").replace("The owner's named hunt", "A named hunt")
    t = t.replace("bridge case for the owner", "bridge case for review")
    t = t.replace("the owner exists to dispose of", "review exists to dispose of")
    return re.sub(r"\s+", " ", t)


def prefix_corpus(ref: str) -> str | None:
    r = (ref or "").strip()
    head = r.split(":", 1)[0].lower()
    return {
        "silas": "silas", "music": "music", "sigil": "sigil", "confessionals": "confessionals",
        "halflife": "history", "science": "science", "heavenswatch": "external", "disclosure": "disclosure",
        "carteros": "house", "boundary": "disclosure",
    }.get(head)


def humanize_ref(ref: str) -> str:
    r = (ref or "").split(" + ")[0]
    tail = r.split("/", 1)[1] if "/" in r else r.split(":", 1)[-1]
    tail = re.sub(r"\s*\(\d+ eps\)", "", tail)
    tail = tail.replace("_", " ").replace("-", " ").strip()
    return tail[:1].upper() + tail[1:] if tail else r


TIER_LABEL = {
    "DOCUMENTED": "DOCUMENTED",
    "ATTESTED": "ATTESTED",
    "ASSERTED": "ASSERTED",
    "CANDIDATE": "CANDIDATE — UNGRADED",
}


def tier_for_edge(status: str, store_grade: str) -> tuple[str, str]:
    """Honest tier: store edges are 'unaccepted' proposals, never findings (public export note).
    Only an explicit graded status promotes an edge to a proof tier."""
    st = (status or "").strip().upper()
    sg = (store_grade or "").strip().upper()
    if st.startswith("ATTESTED"):
        return "ATTESTED", "Collision status recorded as ATTESTED (independence unknown)."
    if st.startswith("DOCUMENTED"):
        return "DOCUMENTED", "Status recorded as DOCUMENTED."
    if st in ("ACCEPTED", "VERIFIED") and sg in ("DOCUMENTED", "ATTESTED", "ASSERTED"):
        return sg, f"Accepted with store grade {sg}."
    return "CANDIDATE", (
        f"Proposed store edge (status '{status or 'unknown'}', store grade {store_grade or 'none'}) — "
        "an unaccepted proposal, not a finding, until Local House Nemo grades it."
    )


# ---------------------------------------------------------------- build snapshot
LANDMASSES = [
    {"id": "silas", "name": "Silas", "subtitle": "Scripture & original languages", "sovereign": True,
     "color": "#f2c14e",
     "blurb": "Sovereign corpus with its own manuscript proof standard. A Corpus Web edge that touches Silas is a finding about a relationship between corpora — it never promotes anything inside Silas."},
    {"id": "science", "name": "Science", "subtitle": "Frontier Science", "color": "#3fd27a",
     "blurb": "Peer-reviewed measurements, physical anomalies, and published literature touching time and consciousness."},
    {"id": "history", "name": "History / Time", "subtitle": "Half-Life · Time & Mandela", "color": "#ff9f43",
     "blurb": "Time anomalies, cultural-memory (Mandela) phenomena, counter-cases, and falsifiable predictions."},
    {"id": "music", "name": "Music", "subtitle": "Music & Occult Symbolism", "color": "#ff6fb5",
     "blurb": "Artists, albums, videos, and documented vs. asserted esoteric symbolism in modern music."},
    {"id": "sigil", "name": "Pop / Culture", "subtitle": "Sigil · Pop Culture & Esoteric", "color": "#b28dff",
     "blurb": "Recurring symbols, esoteric traditions, and narrative motifs across television, film, and pop culture."},
    {"id": "confessionals", "name": "Confessionals", "subtitle": "First-person testimony archive", "color": "#4cc9f0",
     "blurb": "Episode archive of first-person testimony. In the Observatory view its episodes are routed into topical corpora; here it is shown as its own source landmass."},
]

EDGE_SOURCES = [
    ("music", "music.db"), ("pop", "pop.db"), ("science", "science.db"),
    ("time", "time.db"), ("conf", "conf.db"),
]



# ---------------------------------------------------------------- fractal micro-universes
def _slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (s or "").lower()).strip("-")


def _title(s: str) -> str:
    s = (s or "").replace("-", " ").replace("_", " ").strip()
    return s[:1].upper() + s[1:]


PHENOMENON_LABELS = {
    "government-conspiracy": "Secret Projects & Government Conspiracies",
}

SCIENCE_DOMAIN_RULES = [
    ("fundamental-physics", ["amplituhedron", "angulo", "negative-time", "spacetime", "planck", "penrose"]),
    ("astrophysics", ["osiris", "ump-dla", "galaxy", "simon", "ocean-glint", "ocean glint"]),
    ("quantum-biology", ["cry4", "cryptochrome", "radical"]),
    ("genetics", ["double-helix", "double helix", "dna"]),
    ("ai-cs", ["qwenputer", "transformer", "agrawal"]),
    ("mathematics", ["xu-2021", "mathemat"]),
]

SILAS_FAMILIES = [
    ("galatians", "Galatians studies", ["galatians"]),
    ("genesis", "Genesis studies", ["genesis", "adam"]),
    ("matthew-gospels", "Matthew & the Gospels", ["matthew", "mt1", "mt 1", "sermon on the mount", "galilee", "peter", "called out", "commission", "discourse", "olivet"]),
    ("original-languages", "Hebrew & Greek original languages", ["lemma", "hebrew", "bhsa", "spirit across", "word study", "bracket", "manuscript", "pistis", "σ", "π", "笔"]),
    ("resurrection", "Resurrection & afterlife", ["resurrection", "post-resurrection"]),
    ("salvation-warnings", "Salvation, inheritance & warnings", ["foundation test", "salvation", "eternal security", "inheritance", "warnings", "outer darkness", "price of trust", "fellowship"]),
    ("canon-extra", "Canon, Enoch & other writings", ["enoch", "other writings", "lost references", "lilith", "laodicea", "non-biblical"]),
    ("builder", "Builder arc", ["builder", "filled to build"]),
    ("sweeps", "Sweeps, seeds & desk method", ["sweep", "seed", "rulebook", "inference", "threading", "connective", "rabbit", "purification", "consonance", "place layer", "timeline", "time element", "tensions", "kingdom", "spiritual hierarchy", "spiritual warfare", "synteleia", "nugget"]),
]


def _claim_tier(grade: str) -> str:
    g = (grade or "").strip().upper()
    return g if g in ("DOCUMENTED", "ATTESTED", "ASSERTED") else "CANDIDATE"


def build_fractal(data: dict, snap: dict, discovery: dict | None, nemo: dict) -> dict:
    fx = data.get("fractal") or {}
    nodes: dict[str, dict] = {}
    links: list[dict] = []
    withheld = {"episode_titles_redacted": 0, "private_rows": 0}

    def add(nid, corpus, kind, name, parent=None, count=None, cite=None, **extra):
        n = {"id": nid, "corpus": corpus, "kind": kind, "name": name}
        if parent:
            n["parent"] = parent
        if count is not None:
            n["count"] = count
        if cite:
            n["cite"] = cite
        n.update({k: v for k, v in extra.items() if v not in (None, "", [], {})})
        nodes[nid] = n
        return n

    def link(a, b, scope, tier, label, why, sources, kind="link", **extra):
        if a not in nodes or b not in nodes or a == b:
            return
        lid = f"L{len(links) + 1}"
        rec = {"id": lid, "a": a, "b": b, "scope": scope, "tier": tier, "tier_label": TIER_LABEL[tier],
               "label": label, "why": why, "sources": sources, "kind": kind}
        rec.update({k: v for k, v in extra.items() if v not in (None, "", [], {})})
        links.append(rec)

    for lm in snap["landmasses"]:
        add(lm["id"], lm["id"], "corpus", lm["name"], None, None, None, subtitle=lm.get("subtitle"), color=lm.get("color"),
            sovereign=lm.get("sovereign") or None)

    # ---------------- Confessionals ----------------
    eps = {e["id"]: e for e in fx.get("conf_episodes", [])}
    phen_eps: dict[str, list[int]] = collections_defaultdict()
    ep_phen: dict[int, list[str]] = {}
    for r in fx.get("conf_phenomena", []):
        phen_eps.setdefault(r["phenomenon"], []).append(r["episode_id"])
        ep_phen.setdefault(r["episode_id"], []).append(r["phenomenon"])
    mentions = {m["episode_id"]: m for m in fx.get("conf_weather_mentions", [])}

    def ep_title(e):
        t = (e.get("title") or "").strip()
        if re.search(r"house-internal", t, re.I):
            withheld["episode_titles_redacted"] += 1
            return f"Episode {e.get('number') or e['id']} (title withheld)"
        return t

    def add_episode(eid, parent):
        e = eps.get(eid)
        if not e:
            return None
        nid = f"conf:ep:{eid}"
        if nid not in nodes:
            m = mentions.get(eid)
            add(nid, "confessionals", "episode", ep_title(e), parent, None, f"conf.db · episodes · id {eid}",
                account=e.get("account"), published=(e.get("pub_date") or "")[5:16] or None,
                reloaded=True if (e.get("title") or "").upper().startswith("RELOADED") else None,
                phenomena=ep_phen.get(eid),
                weather_terms=m["terms"] if m else None)
        return nid

    for p, ids in sorted(phen_eps.items(), key=lambda kv: -len(kv[1])):
        cid = f"conf:phen:{p}"
        add(cid, "confessionals", "topic", PHENOMENON_LABELS.get(p, _title(p)), "confessionals", len(ids),
            f"conf.db · episode_phenomena · phenomenon '{p}' ({len(ids)} episode rows)", phenomenon=p)
        for eid in ids:
            add_episode(eid, cid)
        nodes[cid]["children"] = [f"conf:ep:{i}" for i in ids if f"conf:ep:{i}" in nodes]

    place_eps: dict[str, list[int]] = {}
    for r in fx.get("conf_places", []):
        place_eps.setdefault(r["place"], []).append(r["episode_id"])
    add("conf:places", "confessionals", "topic", "Places mentioned", "confessionals", len(place_eps),
        f"conf.db · episode_places · {len(place_eps)} distinct places")
    nodes["conf:places"]["children"] = []
    for pl, ids in sorted(place_eps.items(), key=lambda kv: (-len(kv[1]), kv[0])):
        pid = f"conf:place:{_slug(pl)}"
        if pid in nodes:
            pid = pid + "-" + str(len(nodes))
        add(pid, "confessionals", "place", pl, "conf:places", len(ids), f"conf.db · episode_places · place '{pl}'")
        nodes["conf:places"]["children"].append(pid)
        nodes[pid]["children"] = []
        for eid in ids:
            e = eps.get(eid)
            if not e:
                continue
            nid = f"conf:place-ep:{_slug(pl)}:{eid}"
            add(nid, "confessionals", "episode", ep_title(e), pid, None, f"conf.db · episodes · id {eid}",
                episode_ref=f"conf:ep:{eid}", phenomena=ep_phen.get(eid))
            nodes[pid]["children"].append(nid)

    # Weather cluster inside Confessionals: episodes whose own title/description mention weather terms.
    strong = [m for m in fx.get("conf_weather_mentions", [])
              if any(t in m["terms"] for t in ("weather", "weather manipulation / geoengineering", "HAARP", "cloud seeding", "chemtrails"))]
    hurricane_title = [m for m in fx.get("conf_weather_mentions", []) if "hurricane" in m.get("in_title", [])]
    weather_eps = sorted({m["episode_id"] for m in strong} | {m["episode_id"] for m in hurricane_title})
    if weather_eps:
        add("conf:weather", "confessionals", "topic", "Weather & Weather Weapons", "confessionals", len(weather_eps),
            "conf.db · episodes · title/description text matches for weather terms")
        nodes["conf:weather"]["children"] = []
        nodes["conf:weather"]["note"] = ("Episodes whose own title or description mentions weather, weather manipulation, or geoengineering, "
                                         "plus episodes with 'hurricane' in the title. Many episode descriptions mention Hurricane Helene relief, "
                                         "so description-only hurricane mentions are not counted.")
        for eid in weather_eps:
            e = eps.get(eid)
            if not e:
                continue
            nid = f"conf:wx:{eid}"
            m = mentions.get(eid, {})
            add(nid, "confessionals", "episode", ep_title(e), "conf:weather", None, f"conf.db · episodes · id {eid}",
                episode_ref=f"conf:ep:{eid}", phenomena=ep_phen.get(eid), weather_terms=m.get("terms"))
            nodes["conf:weather"]["children"].append(nid)

    # ---------------- Music / Pop (Sigil) / Science ----------------
    group_defs = [("works", "Works", "title"), ("people", "People", "name"), ("symbols", "Symbols", "name"),
                  ("motifs", "Motifs", "name"), ("traditions", "Traditions", "name")]
    key_index: dict[str, dict[str, str]] = {}
    for store, corpus, db in (("music", "music", "music.db"), ("pop", "sigil", "pop.db"), ("science", "science", "science.db")):
        s = fx.get(store) or {}
        key_index[corpus] = {}
        if corpus == "science":
            # domains from traditions
            for t in s.get("traditions", []):
                did = f"science:domain:{t['key']}"
                add(did, "science", "topic", t["name"], "science", 0, f"science.db · traditions · id {t['id']}", key=t["key"])
                nodes[did]["children"] = []
        for g, glabel, namecol in group_defs:
            if corpus == "science" and g == "traditions":
                continue
            gid = f"{corpus}:group:{g}"
            rows = s.get(g, [])
            if not rows:
                continue
            add(gid, corpus, "topic", glabel, corpus, len(rows), f"{db} · {g} · {len(rows)} rows")
            nodes[gid]["children"] = []
            for r in rows:
                nid = f"{corpus}:{g}:{r['key']}"
                nm = r.get(namecol) or r["key"]
                add(nid, corpus, g[:-1] if g.endswith("s") else g, nm, gid, None, f"{db} · {g} · id {r['id']}",
                    system=r.get("system"), role=r.get("role"), medium=r.get("medium"), years=r.get("years"),
                    era=r.get("era"), meaning=(r.get("meaning") or None), desc=(r.get("description") or None))
                nodes[gid]["children"].append(nid)
                key_index[corpus][str(r["key"]).lower()] = nid
                key_index[corpus][str(nm).lower()] = nid
        # timeline events grouped under works
        for r in s.get("timeline_events", []):
            wk = key_index[corpus].get(str(r.get("work_key") or "").lower())
            nid = f"{corpus}:timeline:{r['id']}"
            add(nid, corpus, "timeline", r["label"], wk or f"{corpus}:group:works", None, f"{db} · timeline_events · id {r['id']}")
            if wk:
                nodes[wk].setdefault("children", []).append(nid)
        # claims
        cgid = f"{corpus}:group:claims"
        claims = s.get("claims", [])
        if claims:
            add(cgid, corpus, "topic", "Claims", corpus, len(claims), f"{db} · claims · {len(claims)} rows")
            nodes[cgid]["children"] = []
        for r in claims:
            nid = f"{corpus}:claim:{r['id']}"
            tier = _claim_tier(r.get("evidence_grade"))
            subj = str(r.get("subject") or "")
            obj = str(r.get("object") or "")
            nm = f"{subj} {str(r.get('predicate') or '').replace('_', ' ')} {obj}".strip()
            add(nid, corpus, "claim", nm[:160], cgid, None, f"{db} · claims · id {r['id']}",
                store_grade=r.get("evidence_grade"), tier=tier, tier_label=TIER_LABEL[tier])
            nodes[cgid]["children"].append(nid)
            sid = key_index[corpus].get(subj.lower())
            oid = key_index[corpus].get(obj.lower()) or key_index[corpus].get(obj.lower().replace(" ", "-"))
            for tgt in (sid, oid):
                if tgt:
                    link(nid, tgt, "internal", tier, str(r.get("predicate") or "").replace("_", " "),
                         f"Claim recorded in {db} (store grade {r.get('evidence_grade')}).", [f"{db} · claims · id {r['id']}"], "claim")
            if corpus == "science":
                blob = f"{subj} {obj}".lower()
                for dom, keys in SCIENCE_DOMAIN_RULES:
                    if any(k in blob for k in keys):
                        did = f"science:domain:{dom}"
                        if did in nodes:
                            nodes[did].setdefault("children", []).append(nid)
                            nodes[did]["count"] = len(nodes[did]["children"])
                            if sid and sid not in nodes[did]["children"]:
                                nodes[did]["children"].append(sid)
                                nodes[did]["count"] = len(nodes[did]["children"])
                        break
        if corpus == "science":
            for did in [n for n in nodes.values() if n["corpus"] == "science" and n["kind"] == "topic" and n["id"].startswith("science:domain:")]:
                for r in s.get("traditions", []):
                    pass

    # ---------------- History / Time ----------------
    t = fx.get("time") or {}
    def group_by_domain(rows, prefix, kind, label, table):
        by: dict[str, list] = {}
        for r in rows:
            by.setdefault(r.get("domain") or "Unspecified", []).append(r)
        return by
    add("history:group:measurements", "history", "topic", "Measurements (time collapse)", "history", len(t.get("measurements", [])),
        f"time.db · measurements · {len(t.get('measurements', []))} rows")
    nodes["history:group:measurements"]["children"] = []
    for dom, rows in sorted(group_by_domain(t.get("measurements", []), "", "", "", "").items()):
        did = f"history:domain:{_slug(dom)}"
        add(did, "history", "domain", dom, "history:group:measurements", len(rows), f"time.db · measurements · domain '{dom}'")
        nodes["history:group:measurements"]["children"].append(did)
        nodes[did]["children"] = []
        for r in rows:
            nid = f"history:measurement:{r['id']}"
            tier = _claim_tier(r.get("grade"))
            add(nid, "history", "measurement", r["task"], did, None, f"time.db · measurements · id {r['id']}",
                store_grade=r.get("grade"), tier=tier, tier_label=TIER_LABEL[tier], source_note=r.get("source_note"))
            nodes[did]["children"].append(nid)
    add("history:group:predictions", "history", "topic", "Predictions", "history", len(t.get("predictions", [])),
        f"time.db · predictions · {len(t.get('predictions', []))} rows")
    nodes["history:group:predictions"]["children"] = []
    for r in t.get("predictions", []):
        nid = f"history:prediction:{r['id']}"
        add(nid, "history", "prediction", f"{r['who']}: {r['claim']}"[:160], "history:group:predictions", None,
            f"time.db · predictions · id {r['id']}", said_on=r.get("said_on"), target=r.get("target"), source_note=r.get("source_note"))
        nodes["history:group:predictions"]["children"].append(nid)
    add("history:group:counter-cases", "history", "topic", "Counter-cases", "history", len(t.get("counter_cases", [])),
        f"time.db · counter_cases · {len(t.get('counter_cases', []))} rows")
    nodes["history:group:counter-cases"]["children"] = []
    for r in t.get("counter_cases", []):
        nid = f"history:counter:{r['id']}"
        tier = _claim_tier(r.get("grade"))
        add(nid, "history", "counter-case", f"{r['domain']}: {r['task']}"[:160], "history:group:counter-cases", None,
            f"time.db · counter_cases · id {r['id']}", store_grade=r.get("grade"), tier=tier, tier_label=TIER_LABEL[tier])
        nodes["history:group:counter-cases"]["children"].append(nid)

    # ---------------- Silas ----------------
    sf = fx.get("silas") or {}
    public_themes = snap["silas"]["public_themes"]
    tlc = sf.get("theme_link_counts", {})
    add("silas:themes", "silas", "topic", "Verified themes", "silas", len(public_themes),
        f"silas.db · themes · {snap['silas']['counts']['themes_verified']} verified; {len(public_themes)} public-safe listed")
    nodes["silas:themes"]["children"] = []
    fam_ids = {}
    for fid, fname, _ in SILAS_FAMILIES:
        fam_ids[fid] = f"silas:family:{fid}"
    fam_ids["other"] = "silas:family:other"
    fam_names = {fid: fname for fid, fname, _ in SILAS_FAMILIES}
    fam_names["other"] = "Other verified themes"
    for fid, nid in fam_ids.items():
        add(nid, "silas", "family", fam_names[fid], "silas:themes", 0, "grouping of verified Silas themes by title keywords")
        nodes[nid]["children"] = []
    for th in public_themes:
        blob = f"{th['id']} {th['name']}".lower()
        chosen = "other"
        for fid, _, keys in SILAS_FAMILIES:
            if any(k in blob for k in keys):
                chosen = fid
                break
        nid = f"silas:theme:{th['id']}"
        add(nid, "silas", "theme", th["name"], fam_ids[chosen], tlc.get(th["id"], 0) or None,
            f"silas.db · themes · theme_id '{th['id']}' (status verified)", verse_links=tlc.get(th["id"]))
        nodes[fam_ids[chosen]]["children"].append(nid)
    for fid, nid in list(fam_ids.items()):
        nodes[nid]["count"] = len(nodes[nid]["children"])
        if nodes[nid]["children"]:
            nodes["silas:themes"]["children"].append(nid)
        else:
            del nodes[nid]
    # theme graph nodes (9 canonical theme nodes)
    if sf.get("theme_nodes"):
        add("silas:theme-nodes", "silas", "topic", "Theme nodes in the graph", "silas", len(sf["theme_nodes"]), "silas.db · nodes · kind 'theme'")
        nodes["silas:theme-nodes"]["children"] = []
        for r in sf["theme_nodes"]:
            nid = f"silas:node:{r['node_id']}"
            add(nid, "silas", "theme-node", r["label"], "silas:theme-nodes", None, f"silas.db · nodes · {r['node_id']}")
            nodes["silas:theme-nodes"]["children"].append(nid)
    # scripture books by testament
    books = sf.get("books") or []
    if books:
        add("silas:books", "silas", "topic", "Scripture books (parse layer)", "silas", len(books), "silas.db · parse_occurrences · grouped by book")
        nodes["silas:books"]["children"] = []
        for test, label in (("OT", "Hebrew Bible (OSHB)"), ("NT", "Greek New Testament (MorphGNT)")):
            tid = f"silas:testament:{test}"
            tb = [b for b in books if b["testament"] == test]
            add(tid, "silas", "testament", label, "silas:books", sum(b["n"] for b in tb), f"silas.db · parse_occurrences · testament {test}")
            nodes["silas:books"]["children"].append(tid)
            nodes[tid]["children"] = []
            for b in tb:
                nid = f"silas:book:{test}:{_slug(b['book_name'])}"
                add(nid, "silas", "book", b["book_name"], tid, b["n"], f"silas.db · parse_occurrences · {b['book_name']} ({b['n']} lemma-verse rows)")
                nodes[tid]["children"].append(nid)
    # graph node kinds
    nbk = sf.get("nodes_by_kind") or {}
    if nbk:
        add("silas:node-kinds", "silas", "topic", "Graph nodes by kind", "silas", sum(nbk.values()), "silas.db · nodes · grouped by kind")
        nodes["silas:node-kinds"]["children"] = []
        for k, v in sorted(nbk.items(), key=lambda kv: -kv[1]):
            nid = f"silas:kind:{k}"
            add(nid, "silas", "node-kind", _title(k), "silas:node-kinds", v, f"silas.db · nodes · kind '{k}'")
            nodes["silas:node-kinds"]["children"].append(nid)
    # discovery engine Silas leads
    if discovery and isinstance(discovery.get("silas"), dict):
        ds = discovery["silas"]
        add("silas:leads", "silas", "topic", "Discovery-engine leads", "silas", None, "Bee discovery engine · latest.json · silas")
        nodes["silas:leads"]["children"] = []
        groups = [("open_thematic_edges", "Open thematic-edge leads"), ("rare_cross_book_lemmas", "Rare cross-book lemma leads"),
                  ("multi_rare_lemma_cooccurrences", "Rare lemma co-occurrence leads")]
        total = 0
        for key, label in groups:
            rows = ds.get(key) or []
            if not rows:
                continue
            gid = f"silas:leads:{key}"
            add(gid, "silas", "lead-group", label, "silas:leads", len(rows), f"Bee discovery engine · silas.{key}")
            nodes["silas:leads"]["children"].append(gid)
            nodes[gid]["children"] = []
            for x in rows:
                lid = x.get("lead_id") or f"{key}-{len(nodes)}"
                nid = f"silas:lead:{_slug(lid)}"
                if key == "open_thematic_edges":
                    nm = f"{x.get('from_node')} ↔ {x.get('to_node')} ({x.get('link_class')})"
                    cite = f"silas.db · edges · edge_id {x.get('edge_id')}"
                    note = x.get("basis")
                elif key == "rare_cross_book_lemmas":
                    nm = f"Lemma {x.get('lemma')} (Strong's {x.get('strongs')}) across {', '.join(x.get('books') or [])}"
                    cite = "silas.db · parse_occurrences · occ_id " + ", ".join(str(c.get("occ_id")) for c in x.get("citations") or [])
                    note = "; ".join(f"{c.get('ref')}: {c.get('forms')}" for c in x.get("citations") or [])
                else:
                    va, vb = x.get("verse_a") or {}, x.get("verse_b") or {}
                    nm = f"{va.get('ref')} ↔ {vb.get('ref')} ({x.get('shared_rare_lemma_count')} shared rare lemmas)"
                    cite = "silas.db · parse_occurrences · " + ", ".join(str(l.get("occ_id_a")) for l in (x.get("shared_lemmas") or [])[:8])
                    note = ", ".join(str(l.get("lemma")) for l in (x.get("shared_lemmas") or [])[:8])
                add(nid, "silas", "lead", nm[:180], gid, None, cite, tier="CANDIDATE", tier_label=TIER_LABEL["CANDIDATE"],
                    note=(note or "")[:400] or None, lead_id=lid)
                nodes[gid]["children"].append(nid)
                total += 1
        nodes["silas:leads"]["count"] = total

    # ---------------- children lists for corpora & groups ----------------
    for n in list(nodes.values()):
        p = n.get("parent")
        if p and p in nodes and n["corpus"] == nodes[p]["corpus"]:
            if n["kind"] in ("episode",) and p.startswith("conf:phen:"):
                continue
            if p in ("conf:places",) or p.startswith("conf:place:") or p == "conf:weather":
                continue
            if "children" in nodes[p] and n["id"] in nodes[p]["children"]:
                continue
            nodes[p].setdefault("children", [])
            if n["id"] not in nodes[p]["children"]:
                nodes[p]["children"].append(n["id"])

    # ---------------- cross-corpus bridges from L0 snapshot ----------------
    def resolve_ref(ref: str | None, label: str) -> str | None:
        if not ref:
            return None
        head, _, tail = ref.partition(":")
        kind, _, key = tail.partition("/")
        head = head.lower()
        corpus = {"music": "music", "sigil": "sigil", "science": "science", "halflife": "history", "confessionals": "confessionals", "silas": "silas"}.get(head)
        if corpus in ("music", "sigil", "science"):
            k = key.lower()
            for cand in (k, k.replace("_", "-"), k.replace("-", "_")):
                if cand in key_index.get(corpus, {}):
                    return key_index[corpus][cand]
            return corpus
        if corpus == "confessionals":
            p = key.split(" ")[0].strip()
            cid = f"conf:phen:{p}"
            return cid if cid in nodes else "confessionals"
        if corpus == "history":
            return "history"
        if corpus == "silas":
            k = key.lower().replace("-", " ")
            for cand in fx.get("silas", {}).get("solomon_nodes", []) if "solomon" in k else fx.get("silas", {}).get("serpent_nodes", []) if "serpent" in k else []:
                if cand["kind"] == "person":
                    nid = f"silas:node:{cand['node_id']}"
                    if nid not in nodes:
                        add(nid, "silas", cand["kind"], cand["label"], "silas:kind:person" if "silas:kind:person" in nodes else "silas", None,
                            f"silas.db · nodes · {cand['node_id']}")
                        par = nodes.get(nodes[nid]["parent"])
                        if par is not None and nid not in par.setdefault("children", []):
                            par["children"].append(nid)
                    return nid
            # topic/doctrine/text references: attach to matching public theme by keyword
            return "silas"
        return None

    for b in snap["bridges"]:
        a_id = resolve_ref(b.get("from_ref"), b.get("from_label")) or (b["from_corpus"] if b["from_corpus"] in nodes else None)
        b_id = resolve_ref(b.get("to_ref"), b.get("to_label")) or (b["to_corpus"] if b["to_corpus"] in nodes else None)
        if b.get("origin", "").startswith("discovery engine"):
            term = (b.get("from_label") or "").lower()
            a_id = _match_term(nodes, b["from_corpus"], term) or b["from_corpus"]
            b_id = _match_term(nodes, b["to_corpus"], term) or b["to_corpus"]
        if not a_id or not b_id:
            continue
        link(a_id, b_id, "cross", b["tier"], b.get("from_label") if b.get("from_label") == b.get("to_label") else f"{b.get('from_label')} ↔ {b.get('to_label')}",
             b.get("why") or "", [b.get("source")] + [e.get("source") for e in b.get("evidence", []) if e.get("source")],
             "bridge", bridge_ref=b["id"], store_grade=b.get("store_grade"), store_status=b.get("store_status"))

    # ---------------- weather bridges (real rows only) ----------------
    weather_report = {"haarp_found": False, "cloud_seeding_found": False, "chemtrails_found": False, "links": [], "notes": []}
    hist_weather = "history:domain:weather-forecasting"
    sci_spiral = key_index.get("science", {}).get("spiral")
    gov = "conf:phen:government-conspiracy"
    wx_nodes = []
    for eid in weather_eps:
        nid = f"conf:wx:{eid}"
        if nid in nodes:
            wx_nodes.append((eid, nid))
    for eid, nid in wx_nodes:
        terms = mentions.get(eid, {}).get("terms", [])
        e = eps.get(eid, {})
        if hist_weather in nodes:
            link(nid, hist_weather, "cross", "CANDIDATE", "weather",
                 f"Confessionals episode \"{ep_title(e)}\" mentions {', '.join(terms)}. History / Time holds a real 'Weather forecasting' domain "
                 "(GraphCast and DGMR forecasting measurements). Shared subject only — a lead to investigate, not a finding.",
                 [f"conf.db · episodes · id {eid}", "time.db · measurements · domain 'Weather forecasting'"], "weather-bridge")
            weather_report["links"].append(f"{nid} -> {hist_weather}")
    if "conf:weather" in nodes and hist_weather in nodes:
        link("conf:weather", hist_weather, "cross", "CANDIDATE", "weather",
             "Confessionals weather episodes and the History / Time 'Weather forecasting' domain share the weather subject.",
             ["conf.db · episodes", "time.db · measurements · domain 'Weather forecasting'"], "weather-bridge")
    if gov in nodes and hist_weather in nodes and 414 in [e for e, _ in wx_nodes]:
        link(gov, hist_weather, "cross", "CANDIDATE", "Weather Weapons",
             "The Confessionals episode \"Weather Weapons\" is tagged government-conspiracy in conf.db. History / Time holds the 'Weather forecasting' domain. "
             "Proposed connection from the secret-projects / government-conspiracy cell to weather — CANDIDATE — UNGRADED.",
             ["conf.db · episodes · id 414", "conf.db · episode_phenomena · episode 414 → government-conspiracy", "time.db · measurements · domain 'Weather forecasting'"],
             "weather-bridge")
        weather_report["links"].append(f"{gov} -> {hist_weather}")
    if sci_spiral and "conf:weather" in nodes:
        link("conf:weather", sci_spiral, "cross", "CANDIDATE", "hurricane / spiral",
             "Science symbol 'Spiral structure' lists hurricanes among spirals across scales. Confessionals weather episodes mention hurricanes. Weak shared-subject lead.",
             ["science.db · symbols · key 'spiral'", "conf.db · episodes"], "weather-bridge")
    # intake candidates about weather forecasting (corpus_web.db)
    for cnd in fx.get("candidates_weather", []):
        blob = json.dumps(cnd, ensure_ascii=False)
        if FENCED_TEXT_RE.search(blob):
            continue
        m = re.search(r"target_corpus=([A-Za-z_\-]+)", cnd.get("summary") or "")
        tc = m.group(1) if m else None
        nid = f"intake:{cnd['candidate_id']}"
        parent = {"half-life": hist_weather if hist_weather in nodes else "history", "science": "science"}.get(tc, None)
        if not parent:
            continue
        add(nid, nodes[parent]["corpus"], "intake-candidate", (cnd.get("title") or "")[:180], parent, None,
            f"corpus_web.db · web_candidates · {cnd['candidate_id']}", tier="CANDIDATE", tier_label=TIER_LABEL["CANDIDATE"], url=cnd.get("source_url"))
        nodes[parent].setdefault("children", []).append(nid)
    hits = fx.get("conf_weather_term_hits", {})
    weather_report["confessionals_term_hits"] = hits
    weather_report["weather_episodes"] = [{"episode_id": eid, "title": ep_title(eps.get(eid, {})), "phenomena": ep_phen.get(eid),
                                           "terms": mentions.get(eid, {}).get("terms")} for eid, _ in wx_nodes]
    weather_report["history_weather_node"] = hist_weather if hist_weather in nodes else None
    weather_report["science_weather_node"] = sci_spiral
    weather_report["notes"] = [
        "No row in any store mentions HAARP, cloud seeding, or chemtrails." if not any(hits.get(k) for k in ("HAARP", "cloud seeding", "chemtrails")) else "Some HAARP/cloud-seeding/chemtrail mentions exist.",
        "No dedicated 'Weather' node exists in science.db; the closest Science row is the 'Spiral structure' symbol, which lists hurricanes.",
        "History / Time (time.db) holds the real weather node: measurements domain 'Weather forecasting'.",
    ]

    for nid in [n["id"] for n in nodes.values() if n["id"].startswith("science:domain:") and not n.get("children")]:
        par = nodes[nid].get("parent")
        if par in nodes and nid in nodes[par].get("children", []):
            nodes[par]["children"].remove(nid)
        del nodes[nid]

    # ---------------- Nemo verdict promotions ----------------
    promotions = apply_nemo_verdicts(nodes, links, nemo)

    # counts
    depth = {}
    def dep(nid, d=0):
        depth[nid] = d
        for c in nodes[nid].get("children", []):
            if c in nodes and c not in depth:
                dep(c, d + 1)
    for lm in snap["landmasses"]:
        dep(lm["id"], 0)
    cells = sum(1 for n in nodes.values() if n["kind"] in ("topic", "family", "domain", "testament", "lead-group", "place", "sub_corpus", "micro_corpus") )
    cross = [l for l in links if l["scope"] == "cross"]
    return {
        "levels": ["L0 universe (corpora)", "L1 topic cells", "L2 sub-nodes", "L3 node inspector + wormholes"],
        "max_depth": max(depth.values()) if depth else 0,
        "counts": {
            "nodes": len(nodes), "cells": cells, "links": len(links),
            "cross_links": len(cross), "internal_links": len(links) - len(cross),
            "cross_by_tier": {t: sum(1 for l in cross if l["tier"] == t) for t in TIER_LABEL},
            "by_corpus": {lm["id"]: sum(1 for n in nodes.values() if n["corpus"] == lm["id"]) for lm in snap["landmasses"]},
        },
        "nodes": list(nodes.values()),
        "links": links,
        "weather_report": weather_report,
        "nemo": {"verdict_files": nemo.get("files", []), "promotions_applied": promotions},
        "withheld": withheld,
    }


def collections_defaultdict():
    return {}


def _match_term(nodes: dict, corpus: str, term: str) -> str | None:
    term = (term or "").lower().strip()
    if not term:
        return None
    best = None
    for n in nodes.values():
        if n["corpus"] != corpus or n["kind"] in ("corpus", "episode", "claim", "intake-candidate"):
            continue
        nm = n["name"].lower()
        if nm == term or nm == "the " + term or nm.replace("the ", "") == term.replace("the ", ""):
            return n["id"]
        if term in nm and best is None and n["kind"] not in ("topic",):
            best = n["id"]
    return best


def apply_nemo_verdicts(nodes: dict, links: list, nemo: dict) -> list:
    applied = []
    for v in nemo.get("verdicts", []):
        vid = str(v.get("id") or v.get("lead_id") or v.get("bridge_id") or v.get("candidate_id") or "")
        verdict = str(v.get("verdict") or v.get("grade") or v.get("tier") or "").upper()
        tier = next((t for t in ("DOCUMENTED", "ATTESTED", "ASSERTED") if verdict.startswith(t)), None)
        if not vid or not tier:
            continue
        for l in links:
            if vid in (l.get("bridge_ref"), l["id"]) or vid == l.get("lead_id"):
                if l["tier"] != tier:
                    applied.append({"id": l.get("bridge_ref") or l["id"], "from": l["tier"], "to": tier, "file": v.get("_file")})
                    l["tier"], l["tier_label"] = tier, TIER_LABEL[tier]
                    l["nemo_promoted"] = True
        for n in nodes.values():
            if vid in (n.get("lead_id"), n["id"]) and n.get("tier") != tier:
                applied.append({"id": n["id"], "from": n.get("tier") or "CANDIDATE", "to": tier, "file": v.get("_file")})
                n["tier"], n["tier_label"] = tier, TIER_LABEL[tier]
                n["nemo_promoted"] = True
    return applied



# ---------------------------------------------------------------- Nemo verdicts (read-only)
NEMO_INBOX = os.environ.get("CORPUSWEB_NEMO_INBOX", "/Users/eve/workspace/shared/grading-inbox")


def load_nemo_verdicts() -> dict:
    """Read completed Local House Nemo verdicts for discovery batches (read-only)."""
    reader = r'''
import glob, json, os
base = %(inbox)r
out = {"files": [], "verdicts": []}
for d in sorted(glob.glob(os.path.join(base, "*-discovery-*"))):
    p = os.path.join(d, "verdict.json")
    if not os.path.isfile(p):
        continue
    try:
        v = json.load(open(p, encoding="utf-8"))
    except Exception:
        continue
    name = os.path.basename(d) + "/verdict.json"
    out["files"].append(name)
    rows = []
    if isinstance(v, list):
        rows = v
    elif isinstance(v, dict):
        for k in ("verdicts", "grades", "results", "items", "leads", "bridges"):
            if isinstance(v.get(k), list):
                rows = v[k]
                break
    for r in rows:
        if isinstance(r, dict):
            r = dict(r)
            r["_file"] = name
            out["verdicts"].append(r)
print(json.dumps(out, ensure_ascii=False))
''' % {"inbox": NEMO_INBOX}
    try:
        if stores_are_local():
            res = subprocess.run([sys.executable, "-"], input=reader.encode(), stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60)
        else:
            res = subprocess.run(["ssh", *ssh_key_args(), "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", EVE_HOST, "python3 -"],
                                 input=reader.encode(), stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60)
        if res.returncode == 0 and res.stdout.strip():
            return json.loads(res.stdout.decode())
    except Exception:  # noqa: BLE001
        pass
    return {"files": [], "verdicts": []}


# ---------------------------------------------------------------- growth pulse (real snapshot diff)
def _index_items(snap: dict) -> dict:
    items = {}
    for b in snap.get("bridges", []) or []:
        items["bridge:" + b["id"]] = {"kind": "bridge", "label": f"{b.get('from_label')} ↔ {b.get('to_label')}", "tier": b.get("tier")}
    fr = snap.get("fractal") or {}
    for n in fr.get("nodes", []) or []:
        items["node:" + n["id"]] = {"kind": "node", "label": n.get("name"), "tier": n.get("tier"), "corpus": n.get("corpus")}
    for l in fr.get("links", []) or []:
        if l.get("scope") == "cross":
            items["link:" + (l.get("bridge_ref") or f"{l['a']}|{l['b']}|{l.get('label')}")] = {
                "kind": "cross-link", "label": l.get("label"), "tier": l.get("tier")}
    c = snap.get("counters", {})
    items["counter:web_candidates"] = {"kind": "counter", "label": "web_candidates", "value": c.get("web_candidates_total")}
    return items


TIER_RANK = {"CANDIDATE": 0, "ASSERTED": 1, "ATTESTED": 2, "DOCUMENTED": 3}


def compute_growth(prev: dict | None, cur: dict, now_et: datetime) -> dict:
    cur_items = _index_items(cur)
    prev_items = _index_items(prev) if prev else {}
    mutations = []
    new_bridges = new_nodes = promoted = removed = 0
    if prev:
        for k, v in cur_items.items():
            if k not in prev_items:
                if v["kind"] == "node":
                    new_nodes += 1
                elif v["kind"] in ("bridge", "cross-link"):
                    new_bridges += 1
                mutations.append({"change": "NEW", "kind": v["kind"], "id": k, "label": v.get("label"), "tier": v.get("tier"), "value": v.get("value")})
            else:
                p = prev_items[k]
                if v["kind"] == "counter" and v.get("value") != p.get("value"):
                    mutations.append({"change": "COUNT", "kind": "counter", "id": k, "label": v.get("label"),
                                      "from": p.get("value"), "to": v.get("value")})
                elif v.get("tier") and p.get("tier") and v["tier"] != p["tier"]:
                    up = TIER_RANK.get(v["tier"], 0) > TIER_RANK.get(p["tier"], 0)
                    if up:
                        promoted += 1
                    mutations.append({"change": "PROMOTED" if up else "REGRADED", "kind": v["kind"], "id": k, "label": v.get("label"),
                                      "from": p["tier"], "to": v["tier"]})
        for k, p in prev_items.items():
            if k not in cur_items:
                removed += 1
                mutations.append({"change": "REMOVED", "kind": p["kind"], "id": k, "label": p.get("label")})
    # next scheduled: autopublish checks every 30 min (and right after discovery-engine runs at 05:45 & 17:45 ET)
    step = 30
    minute = ((now_et.minute // step) + 1) * step
    nxt_dt = now_et.replace(second=0, microsecond=0)
    if minute >= 60:
        nxt_dt = nxt_dt.replace(minute=0) + timedelta(hours=1)
    else:
        nxt_dt = nxt_dt.replace(minute=minute)
    nxt = nxt_dt.strftime("%Y-%m-%d %I:%M %p ET").replace(" 0", " ")
    fractal_baseline = bool(prev) and not (prev.get("fractal") or {}).get("nodes")
    if fractal_baseline:
        # Previous published map had no nested cells. Report the real added counts, but do not
        # badge every nested cell as NEW and do not treat the missing nested map as removals.
        added_nodes = sum(1 for v in cur_items.values() if v["kind"] == "node")
        added_links = sum(1 for v in cur_items.values() if v["kind"] == "cross-link")
        prev_bridge_ids = {"bridge:" + b["id"] for b in (prev.get("bridges") or [])}
        added_macro = sum(1 for k, v in cur_items.items() if v["kind"] == "bridge" and k not in prev_bridge_ids)
        mutations = [{
            "change": "NEW",
            "kind": "baseline",
            "id": "fractal:baseline",
            "label": f"Nested micro-universe added: {added_nodes} cells/nodes and {added_links} cross-corpus sub-links",
        }]
        new_nodes = added_nodes
        new_bridges = added_links + added_macro
        removed = 0
        promoted = 0
    return {
        "last_pulse_et": now_et.strftime("%Y-%m-%d %I:%M %p ET").replace(" 0", " "),
        "previous_snapshot_et": (prev or {}).get("generated_at_et"),
        "next_scheduled_et": nxt,
        "driven_by": "Bee discovery-engine + Local House Nemo, published by Bee corpusweb-autopublish",
        "baseline": prev is None or fractal_baseline,
        "delta": {
            "new_bridges": new_bridges,
            "new_sub_nodes": new_nodes,
            "nemo_promotions": promoted,
            "removed": removed,
            "total_changes": len(mutations),
            "new_subjects": max(0, ((cur.get("living_doctrine") or {}).get("subjects", 0) + (cur.get("living_doctrine") or {}).get("micro_corpora", 0))
                                - (((prev or {}).get("living_doctrine") or {}).get("subjects", 0) + ((prev or {}).get("living_doctrine") or {}).get("micro_corpora", 0))),
            "micro_corpora_promoted": max(0, (cur.get("living_doctrine") or {}).get("micro_corpora_promoted", 0)
                                          - ((prev or {}).get("living_doctrine") or {}).get("micro_corpora_promoted", 0)),
            "sub_corpora_spawned": max(0, (cur.get("living_doctrine") or {}).get("sub_corpora_spawned", 0)
                                       - ((prev or {}).get("living_doctrine") or {}).get("sub_corpora_spawned", 0)),
            "topic_splits": max(0, (cur.get("living_doctrine") or {}).get("topic_splits", 0)
                                - ((prev or {}).get("living_doctrine") or {}).get("topic_splits", 0)),
            "cross_corpus_edges": max(0, (cur.get("living_doctrine") or {}).get("cross_corpus_edges", 0)
                                      - ((prev or {}).get("living_doctrine") or {}).get("cross_corpus_edges", 0)),
        },
        "recent_mutations": mutations[:60],
        "changed_ids": [] if fractal_baseline else [m["id"] for m in mutations if m["change"] in ("NEW", "PROMOTED")][:400],
        "note": ("Baseline snapshot — no previous snapshot to compare." if prev is None else
                 ("First nested snapshot — the previous published map had no micro-universe cells, so this pulse is the baseline." if fractal_baseline else
                  ("No changes since the previous snapshot." if not mutations else f"{len(mutations)} real change(s) since the previous snapshot."))),
    }


def content_fingerprint(snap: dict) -> str:
    s = {k: v for k, v in snap.items() if k not in ("generated_at_utc", "generated_at_et", "growth")}
    return hashlib.sha256(json.dumps(s, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def build(data: dict, where: str, discovery: dict | None, discovery_where: str) -> dict:
    st = data["stores"]
    now = datetime.now(timezone.utc).replace(microsecond=0)
    now_et = now.astimezone(ET)

    withheld = {"disclosure_edges": 0, "private_edges": 0, "within_corpus_edges": 0, "test_control_rows": 0}
    bridges: list[dict] = []
    for key, store in EDGE_SOURCES:
        for e in st[key]["edges"]:
            a, b = prefix_corpus(e["from_ref"]), prefix_corpus(e["to_ref"])
            refs = f'{e["from_ref"]} {e["to_ref"]}'
            if "disclosure" in refs.lower():
                withheld["disclosure_edges"] += 1
                continue
            if "carteros" in refs.lower() or "house-internal" in (e.get("rationale") or "").lower():
                withheld["private_edges"] += 1
                continue
            if a == b or a is None or b is None:
                withheld["within_corpus_edges"] += 1
                continue
            tier, why = tier_for_edge(e.get("status"), e.get("evidence_grade"))
            prefix = {"conf": "confessionals", "time": "halflife", "pop": "sigil"}.get(key, key)
            bridges.append({
                "id": f"{prefix}:edge/{e['id']}",
                "from_corpus": a, "to_corpus": b,
                "from_ref": e["from_ref"], "to_ref": e["to_ref"].split(" + ")[0],
                "from_label": humanize_ref(e["from_ref"]), "to_label": humanize_ref(e["to_ref"]),
                "kind": e.get("kind"),
                "tier": tier, "tier_label": TIER_LABEL[tier],
                "store_grade": e.get("evidence_grade"), "store_status": e.get("status"),
                "tier_reason": why,
                "why": clean_rationale(e.get("rationale")),
                "source": f"{store} · edges row {e['id']}",
                "touches_silas": "silas" in (a, b),
                "origin": "corpus store edge (read-only)",
            })

    # Named cross-corpus collisions already published in data/edges.json (exact name matches).
    edges_path = Path(__file__).resolve().parent.parent / "data" / "edges.json"
    if edges_path.is_file():
        pub = json.load(open(edges_path, encoding="utf-8"))
        for r in pub.get("edges", []):
            if r.get("edge_class") != "collision":
                continue
            a, b = prefix_corpus(r.get("source")), prefix_corpus(r.get("target"))
            if not a or not b or "disclosure" in (a, b):
                continue
            tier, why = tier_for_edge(r.get("status"), r.get("grade"))
            bridges.append({
                "id": r["id"], "from_corpus": a, "to_corpus": b,
                "from_ref": r["source"], "to_ref": r["target"],
                "from_label": humanize_ref(r["source"]), "to_label": humanize_ref(r["target"]),
                "kind": r.get("kind"), "tier": tier, "tier_label": TIER_LABEL[tier],
                "store_grade": r.get("grade"), "store_status": r.get("status"), "tier_reason": why,
                "why": clean_rationale(r.get("rationale")),
                "source": "corpus_web.db · cross-corpus name collision (public export)",
                "touches_silas": "silas" in (a, b), "origin": "cross-corpus name collision",
            })

    cw = st["corpus_web"]
    # Silas-targeted scout candidates -> candidate bridges into Silas (other end = public web source).
    silas_cands = []
    for cnd in cw.get("silas_targeted_candidates", []):
        blob = json.dumps(cnd, ensure_ascii=False)
        if FENCED_TEXT_RE.search(blob):
            continue
        _row = {
            "id": cnd["candidate_id"], "title": cnd["title"], "url": cnd.get("source_url") or None,
            "tier": "CANDIDATE", "tier_label": TIER_LABEL["CANDIDATE"],
            "ingested_at": cnd.get("ingested_at"),
        }
        if prefilter_public_row(_row, "silas_candidate_leads"):
            continue
        silas_cands.append(_row)

    # Discovery engine (Bee) leads, if it has produced latest.json.
    # Engine output is always CANDIDATE — UNGRADED (requires Local House Nemo grade);
    # its "proposed_tier" is a proposal only and is never displayed as a grade.
    discovery_summary = {"present": bool(discovery), "where": ("present" if discovery else discovery_where if discovery_where.startswith("unreadable") else "not present")}
    engine_added = 0
    engine_dupes = 0
    if discovery:
        discovery_summary["generated_at"] = discovery.get("generated_at")
        discovery_summary["engine"] = (discovery.get("engine") or "").replace("carter-os-", "") or None
        discovery_summary["grade_policy"] = discovery.get("grade_policy")
        dmap = {"pop": "sigil", "conf": "confessionals", "time": "history", "music": "music",
                "science": "science", "silas": "silas"}
        existing_terms = set()
        for b in bridges:
            existing_terms.add((frozenset((b["from_corpus"], b["to_corpus"])), b["from_label"].lower()))
            existing_terms.add((frozenset((b["from_corpus"], b["to_corpus"])), b["to_label"].lower()))
        for br in ((discovery.get("collisions") or {}).get("bridges") or []):
            corps = [dmap.get(c) for c in br.get("corpora", [])]
            if len(corps) != 2 or None in corps or corps[0] == corps[1]:
                continue
            term = (br.get("bridge_term") or "").strip()
            blob = json.dumps(br, ensure_ascii=False)
            if not term or FENCED_TEXT_RE.search(blob):
                continue
            key = (frozenset(corps), term.lower())
            key2 = (frozenset(corps), ("the " + term).lower())
            if key in existing_terms or key2 in existing_terms:
                engine_dupes += 1
                for b in bridges:
                    if frozenset((b["from_corpus"], b["to_corpus"])) == key[0] and term.lower() in (b["from_label"].lower(), b["to_label"].lower(), ("the " + term).lower()):
                        b["also_found_by"] = "Bee discovery engine (shared-name collision)"
                continue
            ev = []
            for e in br.get("evidence", [])[:6]:
                ev.append({
                    "corpus": dmap.get(e.get("corpus"), e.get("corpus")),
                    "source": f'{e.get("db")} · {e.get("table")} · {e.get("row_id")}',
                    "matched_term": e.get("matched_term"),
                })
            a, b2 = corps
            bridges.append({
                "id": br.get("bridge_id") or f"engine:{term}",
                "from_corpus": a, "to_corpus": b2,
                "from_ref": None, "to_ref": None,
                "from_label": term[:1].upper() + term[1:], "to_label": term[:1].upper() + term[1:],
                "kind": "shared-name collision",
                "tier": "CANDIDATE", "tier_label": TIER_LABEL["CANDIDATE"],
                "store_grade": None, "store_status": br.get("status"),
                "tier_reason": "Found by Bee's discovery engine as a shared-name collision; CANDIDATE — UNGRADED until Local House Nemo grades it.",
                "why": (f'"{term[:1].upper() + term[1:]}" appears in both corpora '
                         f'({br.get("total_mentions", len(ev))} matched rows). A shared name is a lead to investigate, '
                         "not proof of a connection."),
                "evidence": ev,
                "collision_score": br.get("collision_score"),
                "source": "Bee discovery engine · latest.json · collisions.bridges",
                "touches_silas": "silas" in corps,
                "origin": "discovery engine shared-name collision",
            })
            engine_added += 1
        sil = discovery.get("silas") or {}
        discovery_summary["silas_open_thematic_leads"] = len(sil.get("open_thematic_edges") or [])
        discovery_summary["silas_rare_lemma_leads"] = len(sil.get("rare_cross_book_lemmas") or [])
        discovery_summary["silas_cooccurrence_leads"] = len(sil.get("multi_rare_lemma_cooccurrences") or [])
        discovery_summary["prescreened_candidates"] = (discovery.get("triage") or {}).get("prescreened_count")
        discovery_summary["engine_bridges_found"] = (discovery.get("collisions") or {}).get("bridges_found")
        discovery_summary["engine_bridges_added"] = engine_added
        discovery_summary["engine_bridges_already_listed"] = engine_dupes

    silas = st["silas"]
    themes_all = silas["themes"]
    public_themes, excluded = [], 0
    for t in themes_all:
        if t.get("status") != "verified":
            continue
        if PERSONAL_THEME_RE.search(f'{t["theme_id"]} {t["name"]}'):
            excluded += 1
            continue
        public_themes.append({"id": t["theme_id"], "name": t["name"], "status": t["status"]})

    # Landmass stats
    def claims_tiers(d: dict) -> dict:
        return {k: v for k, v in sorted(d.items())}

    lm = []
    for spec in LANDMASSES:
        item = dict(spec)
        cid = spec["id"]
        if cid == "silas":
            item["stats"] = [
                {"label": "Nodes", "value": silas["nodes"]},
                {"label": "Edges", "value": silas["edges"]},
                {"label": "Verified edges", "value": silas["edges_by_status"].get("verified", 0)},
                {"label": "Open edges (untested)", "value": silas["edges_by_status"].get("open", 0)},
                {"label": "Hebrew/Greek parses", "value": silas["parse_occurrences"]},
                {"label": "Texts", "value": silas["texts"]},
                {"label": "Research docs", "value": silas["research_docs"]},
                {"label": "Verified themes (all)", "value": sum(1 for t in themes_all if t.get("status") == "verified")},
            ]
            item["detail"] = {
                "parse_by_corpus": silas["parse_by_corpus"],
                "nodes_by_kind": silas["nodes_by_kind"],
                "texts_by_version": silas["texts_by_version"],
                "verified_edges_by_class": silas["verified_edges_by_class"],
                "theme_nodes": silas["theme_nodes"],
            }
        elif cid in ("music", "science"):
            s = st[cid]
            ents = sum(len(s[t]) for t in ("works", "people", "symbols", "traditions", "motifs"))
            item["stats"] = [
                {"label": "Entities", "value": ents},
                {"label": "Works", "value": len(s["works"])},
                {"label": "People", "value": len(s["people"])},
                {"label": "Symbols & motifs", "value": len(s["symbols"]) + len(s["motifs"])},
                {"label": "Claims", "value": sum(s["claims_by_grade"].values())},
            ]
            item["claims_by_grade"] = claims_tiers(s["claims_by_grade"])
            item["sample_entities"] = (s["works"] + s["motifs"] + s["symbols"])[:12]
        elif cid == "sigil":
            s = st["pop"]
            ents = sum(len(s[t]) for t in ("works", "people", "symbols", "traditions", "motifs"))
            item["stats"] = [
                {"label": "Entities", "value": ents},
                {"label": "Works", "value": len(s["works"])},
                {"label": "Symbols", "value": len(s["symbols"])},
                {"label": "Traditions", "value": len(s["traditions"])},
                {"label": "Claims", "value": sum(s["claims_by_grade"].values())},
            ]
            item["claims_by_grade"] = claims_tiers(s["claims_by_grade"])
            item["sample_entities"] = (s["works"] + s["motifs"][:5] + s["symbols"][:4])
        elif cid == "history":
            s = st["time"]
            item["stats"] = [
                {"label": "Measurements", "value": s["measurements"]},
                {"label": "Predictions", "value": s["predictions"]},
                {"label": "Counter-cases", "value": s["counter_cases"]},
            ]
            item["claims_by_grade"] = claims_tiers(s["measurements_by_grade"])
        elif cid == "confessionals":
            s = st["conf"]
            item["stats"] = [{"label": "Episodes", "value": s["episodes"]}]
            item["episodes_by_account"] = s["episodes_by_account"]
        item["bridge_count"] = sum(1 for b in bridges if cid in (b["from_corpus"], b["to_corpus"]))
        tc = cw["web_candidates_by_target_corpus"]
        tmap = {"history": "half-life"}
        item["candidates_targeted"] = tc.get(tmap.get(cid, cid), 0)
        lm.append(item)

    scout = cw["web_scout_facts"]
    scout_public = []
    for f in scout:
        blob = json.dumps(f, ensure_ascii=False)
        if FENCED_TEXT_RE.search(blob):
            continue
        _row = {
            "id": f["candidate_id"], "title": (f.get("title") or "")[:220], "target_corpus": f.get("target_corpus"),
            "graded_outcome": f.get("graded_outcome"), "graded_by": f.get("graded_by"), "graded_at": f.get("graded_at"),
            "status": f.get("status"), "url": f.get("source_url"),
        }
        if prefilter_public_row(_row, "scout_facts"):
            continue
        scout_public.append(_row)

    recent = []
    for cnd in cw.get("recent_candidates", []):
        blob = json.dumps(cnd, ensure_ascii=False)
        if FENCED_TEXT_RE.search(blob) or "decoy" in blob.lower():
            continue
        m = re.search(r"target_corpus=([A-Za-z_\-]+)", cnd.get("summary") or "")
        _row = {
            "id": cnd["candidate_id"], "title": (cnd.get("title") or "")[:200],
            "url": cnd.get("source_url") or None, "channel": cnd.get("source_channel"),
            "target_corpus": (m.group(1) if m and m.group(1) != "None" else None),
            "tier": "CANDIDATE", "tier_label": TIER_LABEL["CANDIDATE"], "ingested_at": cnd.get("ingested_at"),
        }
        if prefilter_public_row(_row, "recent_candidates"):
            continue
        recent.append(_row)
        if len(recent) >= 30:
            break

    es = cw["entity_sources_by_corpus"]
    withheld["test_control_rows"] = sum(v for k, v in es.items() if k.startswith("decoy") or k == "fake_notebook")

    tier_counts = {t: sum(1 for b in bridges if b["tier"] == t) for t in TIER_LABEL}
    experiments = cw.get("web_experiments", [])
    smoke = sum(1 for x in experiments if "smoke" in (x.get("title") or "").lower())

    snap = {
        "schema": "corpusweb.collision-map-snapshot/1",
        "generated_at_utc": now.isoformat().replace("+00:00", "Z"),
        "generated_at_et": now_et.strftime("%Y-%m-%d %I:%M %p ET").replace(" 0", " "),
        "read_mode": "read-only SQLite (mode=ro)" + (" via SSH" if "SSH" in where else " on local stores"),
        "sources_sha256": data["sha256"],
        "landmasses": lm,
        "bridges": bridges,
        "bridge_tier_counts": tier_counts,
        "silas": {
            "sovereign": True,
            "proof_standard": (cw.get("disclosure_boundary") or [{}])[0].get(
                "silas_proof_standard",
                "UNCHANGED — Web edge touching Silas is a finding about a relationship, NEVER an in-corpus promotion"),
            "counts": {
                "texts": silas["texts"], "nodes": silas["nodes"], "edges": silas["edges"],
                "edges_verified": silas["edges_by_status"].get("verified", 0),
                "edges_open": silas["edges_by_status"].get("open", 0),
                "parse_occurrences": silas["parse_occurrences"],
                "parse_oshb_hebrew": silas["parse_by_corpus"].get("OSHB", 0),
                "parse_morphgnt_greek": silas["parse_by_corpus"].get("MorphGNT", 0),
                "research_docs": silas["research_docs"],
                "themes_verified": sum(1 for t in themes_all if t.get("status") == "verified"),
                "themes_public_listed": len(public_themes),
                "themes_withheld_personal_or_internal": excluded,
                "theme_links": silas["theme_links"],
            },
            "public_themes": public_themes,
            "candidate_leads": silas_cands,
        },
        "counters": {
            "web_candidates_total": cw["web_candidates_total"],
            "web_candidates_ungraded": cw["web_candidates_by_status"].get("candidate", 0),
            "web_candidates_by_channel": cw["web_candidates_by_channel"],
            "web_candidates_by_target_corpus": cw["web_candidates_by_target_corpus"],
            "web_candidates_latest_ingest_utc": cw["web_candidates_latest_ingest"],
            "web_scout_facts_total": len(scout),
            "web_scout_facts_graded": sum(1 for f in scout if (f.get("status") or "").lower() not in ("candidate", "")),
            "cross_corpus_bridges": len(bridges),
            "bridges_touching_silas": sum(1 for b in bridges if b["touches_silas"]),
            "silas_candidate_leads": len(silas_cands),
            "landmasses": len(lm),
            "web_experiments_total": len(experiments),
            "web_experiments_smoke_tests": smoke,
            "corpus_web_findings": cw["findings"],
        },
        "scout_facts": scout_public,
        "recent_candidates": recent,
        "discovery_engine": discovery_summary,
        "withheld": withheld,
        "honesty_notes": [
            "Every number is a read-only count from the corpus stores at the snapshot time.",
            "Cross-corpus store edges are unaccepted proposals, never findings; they show as CANDIDATE — UNGRADED until graded.",
            "Silas keeps its own manuscript proof standard; bridges touching Silas never promote anything inside Silas.",
            "Test-control rows, private rows, and Disclosure content are excluded.",
            f"{smoke} of {len(experiments)} recorded web experiments are pipeline smoke tests and are not shown as discoveries.",
        ],
    }
    return snap


# ---------------------------------------------------------------- retire Confessionals as a landmass (Dec 22, 2026)
# Dexter, Dec 21 2026 10:23 AM ET: remove Confessionals as a corpus on the Corpus Web; keep conf.db
# read-only as a saved source archive; route its episodes into the fractal topical corpora.
# The routing of record is Bee's 12-corpus Doctrine backend (corpus_web_doctrine.db, read-only):
# 950 unique episodes routed to topical corpora/subjects, 254 duplicate ("Reloaded") episodes superseded.
# This pass rewrites the built snapshot in place:
#   * drops the Confessionals landmass and its fractal corpus root;
#   * adds the topical corpora (doctrine routed corpora + evening intake corpora with graded scout facts);
#   * moves every routed archive episode under its doctrine subject; drops superseded duplicates;
#   * re-homes phenomenon / place / weather cells under the topical corpus holding most of their episodes;
#   * re-points bridges and links that touched Confessionals at the topical corpus of their archive rows;
#   * adds graded scout facts (status 'graded' only) as drill-down nodes of their topical corpus.
DOCTRINE_DB = os.environ.get("CORPUSWEB_DOCTRINE_DB", "/home/dex/carter-os/data/corpus_web_doctrine.db")
RETIRED_CORPUS = "confessionals"

TOPICAL_LANDMASSES = [
    {"id": "cryptids", "name": "Cryptids", "subtitle": "Bigfoot, Dogman, Skinwalkers, Mothman", "color": "#3fb950",
     "blurb": "Bigfoot/Sasquatch, Dogman, Skinwalkers, Pukwudgies, Mothman, and anomalous creature accounts."},
    {"id": "extraterrestrial-life", "name": "Extraterrestrial Life", "subtitle": "Aliens · UFOs & UAP · Abductions", "color": "#58a6ff",
     "blurb": "UFO/UAP sightings, alien encounters, and abduction testimonies routed into fractal topical subjects."},
    {"id": "paranormal", "name": "Paranormal", "subtitle": "Hauntings, shadow people, NDEs", "color": "#a371f7",
     "blurb": "Hauntings, poltergeists, shadow people, near-death experiences, and psychic phenomena."},
    {"id": "high-strangeness", "name": "High Strangeness", "subtitle": "Portals, time slips, reality glitches", "color": "#79c0ff",
     "blurb": "Interdimensional portals, time slips, missing time, and anomalous reality glitches."},
    {"id": "conspiracy", "name": "Conspiracy & Hidden History", "subtitle": "Secret projects & cover-ups", "color": "#d2a8ff",
     "blurb": "Alleged secret military projects, cover-ups, whistleblowers, and hidden history accounts."},
    {"id": "religion", "name": "Religion", "subtitle": "World religions & religious experience", "color": "#f0883e",
     "blurb": "Ancient, extinct, and living world religious traditions, religious experiences, and Nephilim/giants lore."},
    {"id": "occult", "name": "Occult", "subtitle": "Witchcraft, demonology & esoteric practice", "color": "#ff7b72",
     "blurb": "Occult traditions, witchcraft, demonology, and esoteric/ritual practices."},
    {"id": "consciousness", "name": "Consciousness", "subtitle": "Mind, awareness & altered states", "color": "#f778ba",
     "blurb": "Graded research on consciousness, the mind, and altered states."},
    {"id": "ancient-history", "name": "Ancient History", "subtitle": "Ancient civilizations & records", "color": "#e3b341",
     "blurb": "Graded research on ancient civilizations, sites, and records."},
    {"id": "uap-strangeness", "name": "UAP & Strangeness", "subtitle": "UAP reports & anomalous phenomena", "color": "#56d4dd",
     "blurb": "Graded research on UAP reports and related anomalous phenomena."},
    {"id": "apocrypha-myth", "name": "Apocrypha & Myth", "subtitle": "Apocryphal texts & mythology", "color": "#d29922",
     "blurb": "Graded research on apocryphal writings, myth, and legend."},
    {"id": "sacred-geometry", "name": "Sacred Geometry", "subtitle": "Geometry, proportion & symbolism", "color": "#7ee787",
     "blurb": "Graded research on sacred geometry, proportion, and symbolic structure."},
    {"id": "deep-history", "name": "Deep History", "subtitle": "Deep time & hidden chronologies", "color": "#ffa657",
     "blurb": "Graded research on deep time, lost epochs, and hidden chronologies."},
]
_SCOUT_CORPUS_ALIAS = {"pop": "sigil", "time": "history", "half-life": "history"}
# Graded scout facts still tagged with the retired corpus are routed by subject keyword.
_RETIRED_TAG_RULES = [
    ("music", r"album|song|lyric|music|beyonc|matchbox|video"),
    ("high-strangeness", r"crop circle"),
    ("uap-strangeness", r"\buap\b|ufo"),
    ("ancient-history", r"ancient|egypt"),
]


def load_doctrine_routing(path: str | None = None) -> dict:
    """Read the Confessionals routing of record from the Doctrine DB (read-only)."""
    path = path or DOCTRINE_DB
    c = sqlite3.connect("file:" + path + "?mode=ro", uri=True)
    c.row_factory = sqlite3.Row
    route, superseded = {}, {}
    for r in c.execute("select id, corpus_id, parent_id, meta_json, superseded_by from nodes"):
        rid = r["id"] or ""
        if rid.startswith("conf_extract:row/"):
            try:
                meta = json.loads(r["meta_json"] or "{}")
            except Exception:  # noqa: BLE001
                meta = {}
            orig = str(meta.get("original_node_id") or "")
            eid = orig.split("/", 1)[1] if "/" in orig else rid.split("/", 1)[1]
            route[eid] = {"corpus": r["corpus_id"], "subject": r["parent_id"]}
        if r["superseded_by"]:
            superseded[rid.split("/", 1)[-1]] = str(r["superseded_by"]).split("/", 1)[-1]
    subjects = {
        r["id"]: {
            "name": r["name"],
            "parent": r["parent_id"],
            "corpus": r["corpus_id"],
            "kind": r["kind"],
            "grade": r["grade"],
        }
        for r in c.execute(
            "select id, name, parent_id, corpus_id, kind, grade from nodes "
            "where kind in ('subject','micro_corpus','sub_corpus','corpus') and superseded_by is null"
        )
    }
    scout_parents = {}
    for r in c.execute("select id, parent_id, corpus_id from nodes where id like 'scout_fact:%' and superseded_by is null"):
        cid = r["id"].split("scout_fact:", 1)[1]
        if r["parent_id"]:
            scout_parents[cid] = {"parent": r["parent_id"], "corpus": r["corpus_id"]}
    collision_edges = []
    for r in c.execute(
        "select id, source_id, target_id, kind, grade, is_graded, rationale, evidence_json, corpus_id "
        "from edges where is_collision=1"
    ):
        collision_edges.append(dict(r))
    living_stats = {
        "subjects": sum(1 for v in subjects.values() if v["kind"] == "subject"),
        "micro_corpora": sum(1 for v in subjects.values() if v["kind"] == "micro_corpus"),
        "sub_corpora": sum(1 for v in subjects.values() if v["kind"] == "sub_corpus"),
        "micro_corpora_promoted": c.execute(
            "select count(*) from promotions where to_kind='micro_corpus' and is_seeded=0"
        ).fetchone()[0],
        "sub_corpora_spawned": c.execute(
            "select count(*) from promotions where to_kind='sub_corpus' and is_seeded=0"
        ).fetchone()[0],
        "topic_splits": c.execute(
            "select count(*) from promotions where from_kind='topic_split' and is_seeded=0"
        ).fetchone()[0],
        "cross_corpus_edges": len(collision_edges),
        "cross_corpus_edges_candidate": sum(1 for e in collision_edges if not e["is_graded"]),
        "cross_corpus_edges_graded": sum(1 for e in collision_edges if e["is_graded"]),
        "last_growth_at": (c.execute("select value from meta_kv where key='last_growth_at'").fetchone() or [None])[0],
    }
    c.close()
    if not route:
        raise SystemExit("doctrine routing empty; refusing to publish a snapshot without Confessionals routing")
    return {
        "route": route,
        "superseded": superseded,
        "subjects": subjects,
        "scout_parents": scout_parents,
        "collision_edges": collision_edges,
        "living_stats": living_stats,
    }


def _episode_of(nid: str) -> str | None:
    if nid.startswith("conf:ep:") or nid.startswith("conf:wx:"):
        return nid.split(":")[2]
    if nid.startswith("conf:place-ep:"):
        parts = nid.split(":")
        return parts[3] if len(parts) > 3 else None
    return None


def _majority(corpora: list[str]) -> str | None:
    cnt: dict[str, int] = {}
    for c in corpora:
        cnt[c] = cnt.get(c, 0) + 1
    if not cnt:
        return None
    return sorted(cnt.items(), key=lambda kv: (-kv[1], kv[0]))[0][0]


def retire_confessionals(snap: dict, routing: dict) -> dict:
    route, superseded, subjects = routing["route"], routing["superseded"], routing["subjects"]

    def routed_corpus(eid: str | None) -> str | None:
        if eid is None:
            return None
        eid = str(eid)
        seen = set()
        while eid in superseded and eid not in seen:
            seen.add(eid)
            eid = str(superseded[eid])
        r = route.get(eid)
        return r["corpus"] if r else None

    def canonical_episode(eid: str) -> str:
        seen = set()
        while eid in superseded and eid not in seen:
            seen.add(eid)
            eid = str(superseded[eid])
        return eid

    report = {"routed_episodes": len(route), "superseded_duplicates": len(superseded),
              "duplicate_nodes_removed": 0, "episode_nodes_rerouted": 0}

    # ---- landmasses ----
    old_conf = next((l for l in snap["landmasses"] if l["id"] == RETIRED_CORPUS), None)
    snap["landmasses"] = [l for l in snap["landmasses"] if l["id"] != RETIRED_CORPUS]
    present = {l["id"] for l in snap["landmasses"]}
    for spec in TOPICAL_LANDMASSES:
        if spec["id"] not in present:
            snap["landmasses"].append(dict(spec))
    lm_ids = [l["id"] for l in snap["landmasses"]]

    # ---- graded scout facts by topical corpus (graded rows only) ----
    scout_by_corpus: dict[str, list[dict]] = {}
    for f in snap.get("scout_facts", []) or []:
        tc = (f.get("target_corpus") or "").strip()
        if tc == RETIRED_CORPUS:
            text = (f.get("title") or "").lower()
            tc = next((c for c, p in _RETIRED_TAG_RULES if re.search(p, text)), "high-strangeness")
            f["target_corpus"] = tc
            f["routed_from_retired_corpus"] = True
        tc = _SCOUT_CORPUS_ALIAS.get(tc, tc)
        if (f.get("status") or "").lower() == "graded":
            scout_by_corpus.setdefault(tc, []).append(f)
    for rc in snap.get("recent_candidates", []) or []:
        if (rc.get("target_corpus") or "") == RETIRED_CORPUS:
            text = (rc.get("title") or "").lower()
            rc["target_corpus"] = next((c for c, p in _RETIRED_TAG_RULES if re.search(p, text)), "high-strangeness")
            rc["routed_from_retired_corpus"] = True
    cnt = (snap.get("counters") or {}).get("web_candidates_by_target_corpus")
    if isinstance(cnt, dict) and RETIRED_CORPUS in cnt:
        cnt["retired-source-archive (routed into topical corpora)"] = cnt.pop(RETIRED_CORPUS)

    # ---- bridges ----
    bridge_moves = []
    for b in snap.get("bridges", []) or []:
        for side in ("from", "to"):
            if b.get(side + "_corpus") != RETIRED_CORPUS:
                continue
            target = None
            ref = b.get(side + "_ref") or ""
            phen = None
            m = re.search(r"phenomenon/([a-z0-9\-]+)", ref)
            if m:
                phen = m.group(1)
            ev_ids = []
            for e in b.get("evidence") or []:
                if e.get("corpus") == RETIRED_CORPUS:
                    mm = re.search(r"(\d+)\s*$", e.get("source") or "")
                    if mm:
                        ev_ids.append(mm.group(1))
            if ev_ids:
                target = _majority([c for c in (routed_corpus(i) for i in ev_ids) if c])
            b["_phen"] = phen
            b[side + "_corpus"] = target or RETIRED_CORPUS  # phenomenon resolved after fractal pass
            bridge_moves.append(b)
        for e in b.get("evidence") or []:
            if e.get("corpus") == RETIRED_CORPUS:
                mm = re.search(r"(\d+)\s*$", e.get("source") or "")
                e["corpus"] = (routed_corpus(mm.group(1)) if mm else None) or "archive"

    # ---- fractal ----
    fx = snap["fractal"]
    nodes = {n["id"]: n for n in fx["nodes"]}
    links = fx["links"]

    # corpus roots for topical landmasses
    for spec in snap["landmasses"]:
        if spec["id"] not in nodes:
            nodes[spec["id"]] = {"id": spec["id"], "corpus": spec["id"], "kind": "corpus", "name": spec["name"],
                                 "subtitle": spec.get("subtitle"), "color": spec.get("color")}
            nodes[spec["id"]] = {k: v for k, v in nodes[spec["id"]].items() if v is not None}

    # remove superseded duplicate episode nodes; map them to their canonical episode node
    redirect: dict[str, str] = {}
    for nid in list(nodes):
        eid = _episode_of(nid)
        if eid is None or nodes[nid].get("corpus") != RETIRED_CORPUS:
            continue
        if eid in superseded:
            canon = canonical_episode(eid)
            tgt = "conf:ep:" + canon
            redirect[nid] = tgt
            del nodes[nid]
            report["duplicate_nodes_removed"] += 1

    # reroute remaining archive episode nodes under their doctrine subject
    subject_used: dict[str, dict] = {}
    for nid, n in nodes.items():
        if n.get("corpus") != RETIRED_CORPUS:
            continue
        eid = _episode_of(nid)
        if eid is None:
            continue
        r = route.get(eid)
        if not r:
            continue
        n["corpus"] = r["corpus"]
        n["routed_from_archive"] = True
        report["episode_nodes_rerouted"] += 1
        if nid.startswith("conf:ep:"):
            subj = r["subject"]
            if subj in subjects:
                subject_used[subj] = subjects[subj]
                n["parent"] = subj

    # doctrine subject / sub-corpus cells
    def ensure_subject(sid: str) -> None:
        if sid in nodes or sid not in subjects:
            return
        s = subjects[sid]
        parent = s["parent"] if s["parent"] in subjects and not str(s["parent"]).startswith("corpus:") else s["corpus"]
        if str(s["parent"] or "").startswith("sub_corpus:"):
            parent = s["parent"]
            ensure_subject(parent)
        kind = "sub-corpus" if s["kind"] == "sub_corpus" else "topic"
        nodes[sid] = {"id": sid, "corpus": s["corpus"], "kind": kind, "name": s["name"], "parent": parent,
                      "cite": "Doctrine routing of record (read-only source archive)"}
    for sid in list(subject_used):
        ensure_subject(sid)

    # phenomenon / weather / places cells
    def child_corpora(n: dict) -> list[str]:
        out = []
        for cid in n.get("children", []) or []:
            if cid in redirect:
                cid = redirect[cid]
            cn = nodes.get(cid)
            if cn and cn.get("corpus") != RETIRED_CORPUS:
                out.append(cn["corpus"])
            elif cn and cn.get("kind") == "place":
                out.extend(child_corpora(cn))
        return out

    phen_corpus: dict[str, str] = {}
    for nid, n in list(nodes.items()):
        if n.get("corpus") != RETIRED_CORPUS or n.get("kind") == "corpus":
            continue
        if n.get("kind") == "place":
            tgt = _majority(child_corpora(n)) or "high-strangeness"
            n["corpus"] = tgt
    for nid, n in list(nodes.items()):
        if n.get("corpus") != RETIRED_CORPUS or n.get("kind") == "corpus":
            continue
        tgt = _majority(child_corpora(n)) or "high-strangeness"
        n["corpus"] = tgt
        if n.get("parent") == RETIRED_CORPUS:
            n["parent"] = tgt
        if nid.startswith("conf:phen:"):
            phen_corpus[nid.split(":", 2)[2]] = tgt
    # places group: split per topical corpus
    if "conf:places" in nodes:
        groups: dict[str, list[str]] = {}
        for pid in nodes["conf:places"].get("children", []) or []:
            if pid in nodes:
                groups.setdefault(nodes[pid]["corpus"], []).append(pid)
        del nodes["conf:places"]
        for corp, pids in groups.items():
            gid = f"{corp}:archive-places"
            nodes[gid] = {"id": gid, "corpus": corp, "kind": "topic", "name": "Places mentioned", "parent": corp,
                          "count": len(pids), "cite": "read-only source archive · episode places"}
            for pid in pids:
                nodes[pid]["parent"] = gid
    for nid, n in nodes.items():
        if isinstance(n.get("cite"), str) and n["cite"].startswith("conf.db"):
            n["cite"] = n["cite"].replace("conf.db", "read-only source archive")
    nodes.pop(RETIRED_CORPUS, None)

    # inject living doctrine hierarchy (sub_corpus -> micro_corpus/subject) for nested fractal drill-down
    doc_subjects = routing.get("subjects") or {}
    scout_parents = routing.get("scout_parents") or {}

    def _norm_doc_parent(pid: str | None, corp_id: str) -> str:
        if not pid:
            return corp_id
        if pid.startswith("corpus:"):
            c_slug = _SCOUT_CORPUS_ALIAS.get(pid.split(":", 1)[1], pid.split(":", 1)[1])
            return c_slug if c_slug in nodes else corp_id
        return pid

    living_nodes_added = 0
    for kind_pass in ("sub_corpus", "micro_corpus", "subject"):
        for dnid, dinfo in doc_subjects.items():
            if dinfo.get("kind") != kind_pass:
                continue
            corp_id = _SCOUT_CORPUS_ALIAS.get(dinfo.get("corpus") or "", dinfo.get("corpus") or "")
            if corp_id not in nodes or corp_id not in lm_ids:
                continue
            if dnid in nodes:
                # Keep upgraded kind & parent hierarchy from living doctrine DB
                nodes[dnid]["kind"] = kind_pass if kind_pass in ("sub_corpus", "micro_corpus") else nodes[dnid].get("kind", "topic")
                np = _norm_doc_parent(dinfo.get("parent"), corp_id)
                if np in nodes and np != dnid:
                    nodes[dnid]["parent"] = np
                continue
            np = _norm_doc_parent(dinfo.get("parent"), corp_id)
            if np not in nodes:
                np = corp_id
            nodes[dnid] = {
                "id": dnid,
                "corpus": corp_id,
                "kind": kind_pass if kind_pass in ("sub_corpus", "micro_corpus") else "topic",
                "name": (dinfo.get("name") or dnid)[:160],
                "parent": np,
                "grade": dinfo.get("grade") or "ATTESTED",
                "cite": "corpus_web_doctrine.db · nodes · " + dnid,
            }
            living_nodes_added += 1
    report["living_doctrine_nodes_added"] = living_nodes_added

    # graded scout fact nodes (nested under their living doctrine topic/micro-corpus/sub-corpus!)
    added_scout = 0
    nested_scout = 0
    for corp, facts in scout_by_corpus.items():
        if corp not in nodes or corp not in lm_ids:
            continue
        for f in facts:
            fid = str(f["id"])
            sid = "scout:" + fid
            if sid in nodes:
                continue
            blob = json.dumps(f, ensure_ascii=False)
            if FENCED_TEXT_RE.search(blob):
                continue
            sp_info = scout_parents.get(fid)
            parent_id = corp
            if sp_info:
                cand_parent = _norm_doc_parent(sp_info.get("parent"), corp)
                if cand_parent in nodes and nodes[cand_parent].get("corpus") == corp:
                    parent_id = cand_parent
                    nested_scout += 1
            _node = {"id": sid, "corpus": corp, "kind": "scout-fact", "name": (f.get("title") or "")[:180],
                     "parent": parent_id, "graded_outcome": f.get("graded_outcome"), "status": "graded",
                     "cite": "corpus_web.db · web_scout_facts · " + fid}
            if f.get("url"):
                _node["url"] = f["url"]
            if prefilter_public_row(_node, "fractal_scout_fact_nodes"):
                continue
            nodes[sid] = _node
            added_scout += 1
    report["graded_scout_fact_nodes_added"] = added_scout
    report["graded_scout_fact_nodes_nested"] = nested_scout

    # export doctrine cross-corpus collision edges into fractal.links (strictly preserving CANDIDATE vs ATTESTED)
    existing_link_pairs = {(l.get("a"), l.get("b")) for l in links}
    doc_links_added = 0
    for ce in routing.get("collision_edges") or []:
        a = _norm_doc_parent(ce.get("source_id"), "")
        b = _norm_doc_parent(ce.get("target_id"), "")
        if a not in nodes or b not in nodes or a == b:
            continue
        if nodes[a].get("corpus") == nodes[b].get("corpus"):
            continue
        if (a, b) in existing_link_pairs or (b, a) in existing_link_pairs:
            continue
        raw_grade = (ce.get("grade") or "CANDIDATE").upper()
        tier = raw_grade if raw_grade in TIER_LABEL else "CANDIDATE"
        if not ce.get("is_graded"):
            tier = "CANDIDATE"
        ev = {}
        try:
            ev = json.loads(ce.get("evidence_json") or "{}")
        except Exception:
            ev = {}
        fact_ids = ev.get("web_scout_fact_ids") or []
        sources = ["corpus_web_doctrine.db · edges · " + str(ce["id"])]
        for fid in fact_ids[:5]:
            sources.append("corpus_web.db · web_scout_facts · " + str(fid))
        links.append({
            "id": f"L{len(links) + 1}",
            "a": a,
            "b": b,
            "scope": "cross",
            "tier": tier,
            "tier_label": TIER_LABEL[tier],
            "label": "cross-corpus collision",
            "why": (ce.get("rationale") or "Cross-corpus collision edge from living doctrine DB.")[:260],
            "sources": sources,
            "fact_count": ev.get("fact_count", len(fact_ids)),
        })
        existing_link_pairs.add((a, b))
        doc_links_added += 1
    report["living_collision_links_added"] = doc_links_added
    if routing.get("living_stats"):
        snap["living_doctrine"] = routing["living_stats"]

    # rebuild children from parents (archive episode nodes list under subjects; cells keep surviving children)
    for n in nodes.values():
        if "children" in n:
            kept = []
            for cid in n["children"]:
                cid2 = redirect.get(cid, cid)
                if cid2 in nodes and cid2 not in kept:
                    # keep multi-membership lists (phenomenon / place cells) but follow parent for archive episodes
                    if cid2.startswith("conf:ep:") and nodes[cid2].get("parent") != n["id"] and n["kind"] in ("topic",) \
                            and not (n["id"].startswith("conf:phen:") or n["id"].startswith("conf:weather")):
                        continue
                    kept.append(cid2)
            n["children"] = kept
    for n in list(nodes.values()):
        p = n.get("parent")
        if p and p in nodes and n["id"] not in nodes[p].setdefault("children", []):
            nodes[p]["children"].append(n["id"])
    for n in nodes.values():
        if n.get("parent") and n["parent"] not in nodes:
            n["parent"] = n["corpus"] if n["corpus"] in nodes else None
            if n["parent"] is None:
                n.pop("parent", None)

    for nid, n in nodes.items():
        if nid.startswith("conf:phen:") or nid in ("conf:weather",) or nid.endswith(":archive-places"):
            n["count"] = len(n.get("children", []) or [])
        if nid.startswith("conf:place:") and n.get("kind") == "place":
            n["count"] = len(n.get("children", []) or [])

    # links
    new_links = []
    for l in links:
        for end in ("a", "b"):
            if l[end] == RETIRED_CORPUS:
                l[end] = None
            elif l[end] in redirect:
                l[end] = redirect[l[end]]
        if l.get("bridge_ref"):
            br = next((b for b in snap.get("bridges", []) if b["id"] == l["bridge_ref"]), None)
        if l["a"] is None or l["b"] is None or l["a"] not in nodes or l["b"] not in nodes or l["a"] == l["b"]:
            continue
        if isinstance(l.get("bridge_ref"), str) and l["bridge_ref"].startswith("confessionals:"):
            l["bridge_ref"] = "archive:" + l["bridge_ref"].split(":", 1)[1]
        if isinstance(l.get("why"), str) and "confessionals" in l["why"].lower():
            l["why"] = re.sub(r"\bThe Confessionals corpus\b", "The source archive", l["why"])
            l["why"] = re.sub(r"\bConfessionals\b", "source archive", l["why"])
            l["why"] = re.sub(r"\bconfessionals\b", "source archive", l["why"])
        new_links.append(l)
    fx["links"] = new_links

    # resolve phenomenon bridges now that phenomenon cells have topical corpora
    for b in bridge_moves:
        for side in ("from", "to"):
            if b.get(side + "_corpus") == RETIRED_CORPUS:
                phen = b.get("_phen")
                b[side + "_corpus"] = (phen_corpus.get(phen) if phen else None) or "high-strangeness"
    for b in snap.get("bridges", []) or []:
        b.pop("_phen", None)
        for k in ("id", "from_ref", "to_ref"):
            if isinstance(b.get(k), str) and b[k].startswith("confessionals:"):
                b[k] = "archive:" + b[k].split(":", 1)[1]
        if isinstance(b.get("why"), str):
            b["why"] = b["why"].replace("Confessionals", "source archive")
    for b in snap.get("bridges", []) or []:
        b["touches_silas"] = "silas" in (b.get("from_corpus"), b.get("to_corpus"))
        b["bridge_count"] = b.get("bridge_count")
        if b.get("bridge_count") is None:
            b.pop("bridge_count", None)

    # landmass stats
    routed_by_corpus: dict[str, int] = {}
    for r in route.values():
        routed_by_corpus[r["corpus"]] = routed_by_corpus.get(r["corpus"], 0) + 1
    for lm in snap["landmasses"]:
        cid = lm["id"]
        lm["bridge_count"] = sum(1 for b in snap["bridges"] if cid in (b["from_corpus"], b["to_corpus"]))
        if any(s["id"] == cid for s in TOPICAL_LANDMASSES):
            stats = []
            if routed_by_corpus.get(cid):
                stats.append({"label": "Archive episodes routed here", "value": routed_by_corpus[cid]})
            stats.append({"label": "Graded scout facts", "value": len(scout_by_corpus.get(cid, []))})
            stats.append({"label": "Drill-down nodes", "value": sum(1 for n in nodes.values() if n["corpus"] == cid)})
            lm["stats"] = stats
            tc = (snap.get("counters") or {}).get("web_candidates_by_target_corpus") or {}
            lm["candidates_targeted"] = tc.get(cid, 0)
    snap["counters"]["landmasses"] = len(snap["landmasses"])
    snap["counters"]["cross_corpus_bridges"] = len(snap["bridges"])
    snap["counters"]["bridges_touching_silas"] = sum(1 for b in snap["bridges"] if b["touches_silas"])
    snap["bridge_tier_counts"] = {t: sum(1 for b in snap["bridges"] if b["tier"] == t) for t in TIER_LABEL}

    # fractal counts / depth
    fx["nodes"] = list(nodes.values())
    depth: dict[str, int] = {}

    def dep(nid, d=0):
        depth[nid] = d
        for ch in nodes[nid].get("children", []) or []:
            if ch in nodes and ch not in depth:
                dep(ch, d + 1)
    for lid in lm_ids:
        if lid in nodes:
            dep(lid, 0)
    cross = [l for l in fx["links"] if l["scope"] == "cross"]
    fx["counts"] = {
        "nodes": len(nodes),
        "cells": sum(1 for n in nodes.values() if n["kind"] in ("topic", "family", "domain", "testament", "lead-group", "place", "sub-corpus")),
        "links": len(fx["links"]),
        "cross_links": len(cross), "internal_links": len(fx["links"]) - len(cross),
        "cross_by_tier": {t: sum(1 for l in cross if l["tier"] == t) for t in TIER_LABEL},
        "by_corpus": {lid: sum(1 for n in nodes.values() if n["corpus"] == lid) for lid in lm_ids},
    }
    fx["max_depth"] = max(depth.values()) if depth else 0
    wr = fx.get("weather_report")
    if isinstance(wr, dict) and "confessionals_term_hits" in wr:
        wr["archive_weather_term_hits"] = wr.pop("confessionals_term_hits")
    report["retired_landmass_present_before"] = old_conf is not None
    snap["corpus_retirement"] = {
        "retired_corpus": "Confessionals (retired as a corpus; conf.db kept as a read-only source archive)",
        "routing_of_record": "Corpus Web Doctrine backend (12 topical corpora, source archive routed)",
        **report,
    }
    notes = snap.setdefault("honesty_notes", [])
    note = ("Confessionals is retired as a corpus: its read-only source archive episodes are routed into topical corpora, "
            "and duplicate rebroadcast episodes are superseded.")
    if note not in notes:
        notes.append(note)
    return snap


# Public-safety scrub: internal fleet hostnames must never appear in the public snapshot.
_HOST_SCRUB = [
    (re.compile(r"\bBee discovery engine\b"), "Discovery engine"),
    (re.compile(r"\bBee discovery-engine\b"), "Discovery engine"),
    (re.compile(r"\bBee's discovery engine\b"), "the discovery engine"),
    (re.compile(r"\bBee corpusweb-autopublish\b"), "corpusweb autopublish"),
    (re.compile(r"\bBee\b"), "the discovery host"),
    (re.compile(r"(?<![A-Za-z])bee(?=[-_])|(?<=[-_])bee(?![A-Za-z])"), "host"),
]


def scrub_internal_hostnames(obj):
    if isinstance(obj, dict):
        return {k: scrub_internal_hostnames(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [scrub_internal_hostnames(v) for v in obj]
    if isinstance(obj, str) and (re.search(r"\bBee\b", obj) or re.search(r"(?<![A-Za-z])bee(?=[-_])|(?<=[-_])bee(?![A-Za-z])", obj)):
        for rx, repl in _HOST_SCRUB:
            obj = rx.sub(repl, obj)
        return obj
    return obj


def audit(snap: dict) -> list[str]:
    problems = []
    txt = json.dumps(snap, ensure_ascii=False)
    for pat in [r"decoy", r"fake_notebook", r"house-internal", r"carteros:", r"disclosure:", r"ancestry",
                r"\bDexter\b", r"\bDanielle\b", r"/Users/", r"/home/dex", r"\.ts\.net", r"100\.\d+\.\d+\.\d+", r"192\.168\."]:
        if re.search(pat, txt, re.I):
            problems.append(f"forbidden pattern present: {pat}")
    for t in snap["silas"]["public_themes"]:
        if PERSONAL_THEME_RE.search(t["id"] + " " + t["name"]):
            problems.append("personal theme leaked: " + t["id"])
    for b in snap["bridges"]:
        if b["tier"] not in TIER_LABEL:
            problems.append("bad tier " + b["id"])
        if RETIRED_CORPUS in (b.get("from_corpus"), b.get("to_corpus")):
            problems.append("retired corpus on bridge " + b["id"])
    if any(l["id"] == RETIRED_CORPUS for l in snap["landmasses"]):
        problems.append("retired corpus still a landmass")
    for n in (snap.get("fractal") or {}).get("nodes", []):
        if n.get("corpus") == RETIRED_CORPUS or n.get("id") == RETIRED_CORPUS:
            problems.append("retired corpus still a fractal corpus: " + n["id"])
            break
    if re.search(r"\bBee\b", json.dumps(snap, ensure_ascii=False)) or re.search(r"(?<![A-Za-z])bee(?=[-_])|(?<=[-_])bee(?![A-Za-z])", json.dumps(snap, ensure_ascii=False)):
        problems.append("internal hostname present")
    return problems


def main() -> None:
    ap = argparse.ArgumentParser()
    default_out = Path(__file__).resolve().parent.parent / "data" / "corpus-map-snapshot.json"
    ap.add_argument("--out", default=str(default_out))
    ap.add_argument("--check", action="store_true", help="build and audit without writing")
    ap.add_argument("--prev", default=None, help="previous snapshot to diff against (default: existing --out)")
    ap.add_argument("--fingerprint", action="store_true", help="print content fingerprint (ignores timestamps/growth)")
    args = ap.parse_args()

    data, where = extract()
    disc, dwhere = load_discovery_latest()
    nemo = load_nemo_verdicts()
    snap = build(data, where, disc, dwhere)
    snap["fractal"] = build_fractal(data, snap, disc, nemo)
    snap = retire_confessionals(snap, load_doctrine_routing())
    snap["schema"] = "corpusweb.collision-map-snapshot/2"
    prev = None
    prev_path = Path(args.prev) if args.prev else Path(args.out)
    if prev_path.is_file():
        try:
            prev = json.loads(prev_path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            prev = None
    now_et = datetime.now(timezone.utc).astimezone(ET)
    snap["growth"] = compute_growth(prev, snap, now_et)
    snap["growth"]["nemo_verdict_files"] = nemo.get("files", [])
    snap = scrub_internal_hostnames(snap)
    if PREFILTER_SKIPPED:
        print("prefilter: omitted %d public preview row(s) matching audit forbidden patterns (%s)" % (
            sum(PREFILTER_SKIPPED.values()),
            ", ".join("%s=%d" % kv for kv in sorted(PREFILTER_SKIPPED.items()))), file=sys.stderr)
    problems = audit(snap)
    summary = {
        "generated_at_et": snap["generated_at_et"],
        "landmasses": [l["id"] for l in snap["landmasses"]],
        "bridges": len(snap["bridges"]),
        "bridge_tier_counts": snap["bridge_tier_counts"],
        "silas_public_themes": snap["silas"]["counts"]["themes_public_listed"],
        "counters": snap["counters"],
        "discovery_engine": snap["discovery_engine"],
        "withheld": snap["withheld"],
        "audit": "PASS" if not problems else problems,
    }
    if problems:
        print(json.dumps(summary, indent=2, ensure_ascii=False))
        raise SystemExit("audit failed; snapshot not written")
    summary["fractal"] = snap["fractal"]["counts"]
    summary["fractal_max_depth"] = snap["fractal"]["max_depth"]
    summary["weather_report"] = snap["fractal"]["weather_report"]
    summary["growth"] = {k: snap["growth"][k] for k in ("baseline", "delta", "note", "previous_snapshot_et")}
    summary["fingerprint"] = content_fingerprint(snap)
    if not args.check:
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(snap, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        os.replace(tmp, out)
        summary["written"] = str(out)
        summary["sha256"] = hashlib.sha256(out.read_bytes()).hexdigest()
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
