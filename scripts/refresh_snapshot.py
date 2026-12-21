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
from datetime import datetime, timezone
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
        silas_cands.append({
            "id": cnd["candidate_id"], "title": cnd["title"], "url": cnd.get("source_url") or None,
            "tier": "CANDIDATE", "tier_label": TIER_LABEL["CANDIDATE"],
            "ingested_at": cnd.get("ingested_at"),
        })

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
        scout_public.append({
            "id": f["candidate_id"], "title": (f.get("title") or "")[:220], "target_corpus": f.get("target_corpus"),
            "graded_outcome": f.get("graded_outcome"), "graded_by": f.get("graded_by"), "graded_at": f.get("graded_at"),
            "status": f.get("status"), "url": f.get("source_url"),
        })

    recent = []
    for cnd in cw.get("recent_candidates", []):
        blob = json.dumps(cnd, ensure_ascii=False)
        if FENCED_TEXT_RE.search(blob) or "decoy" in blob.lower():
            continue
        m = re.search(r"target_corpus=([A-Za-z_\-]+)", cnd.get("summary") or "")
        recent.append({
            "id": cnd["candidate_id"], "title": (cnd.get("title") or "")[:200],
            "url": cnd.get("source_url") or None, "channel": cnd.get("source_channel"),
            "target_corpus": (m.group(1) if m and m.group(1) != "None" else None),
            "tier": "CANDIDATE", "tier_label": TIER_LABEL["CANDIDATE"], "ingested_at": cnd.get("ingested_at"),
        })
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
    return problems


def main() -> None:
    ap = argparse.ArgumentParser()
    default_out = Path(__file__).resolve().parent.parent / "data" / "corpus-map-snapshot.json"
    ap.add_argument("--out", default=str(default_out))
    ap.add_argument("--check", action="store_true", help="build and audit without writing")
    args = ap.parse_args()

    data, where = extract()
    disc, dwhere = load_discovery_latest()
    snap = build(data, where, disc, dwhere)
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
