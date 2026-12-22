import copy, importlib.util, json, os, sys, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("refresh_snapshot", os.path.join(HERE, "refresh_snapshot.py"))
rs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rs)

ROUTING = {
    "route": {
        "1": {"corpus": "cryptids", "subject": "subject:bigfoot-sasquatch"},
        "2": {"corpus": "extraterrestrial-life", "subject": "subject:abductions"},
        "3": {"corpus": "occult", "subject": "subject:demonology-exorcism"},
    },
    "superseded": {"4": "1"},
    "subjects": {
        "subject:bigfoot-sasquatch": {"name": "Bigfoot & Sasquatch", "parent": "corpus:cryptids", "corpus": "cryptids", "kind": "subject"},
        "subject:abductions": {"name": "Abductions", "parent": "sub_corpus:aliens", "corpus": "extraterrestrial-life", "kind": "subject"},
        "sub_corpus:aliens": {"name": "Aliens", "parent": "corpus:extraterrestrial-life", "corpus": "extraterrestrial-life", "kind": "sub_corpus"},
        "subject:demonology-exorcism": {"name": "Demonology & Exorcism", "parent": "corpus:occult", "corpus": "occult", "kind": "subject"},
    },
}


def fixture():
    nodes = [
        {"id": "silas", "corpus": "silas", "kind": "corpus", "name": "Silas", "children": []},
        {"id": "confessionals", "corpus": "confessionals", "kind": "corpus", "name": "Confessionals",
         "children": ["conf:phen:sasquatch", "conf:places"]},
        {"id": "conf:phen:sasquatch", "corpus": "confessionals", "kind": "topic", "name": "Sasquatch", "parent": "confessionals",
         "count": 2, "children": ["conf:ep:1", "conf:ep:4"]},
        {"id": "conf:ep:1", "corpus": "confessionals", "kind": "episode", "name": "Ep 1", "parent": "conf:phen:sasquatch", "cite": "conf.db · episodes · id 1"},
        {"id": "conf:ep:4", "corpus": "confessionals", "kind": "episode", "name": "RELOADED Ep 1", "parent": "conf:phen:sasquatch"},
        {"id": "conf:ep:2", "corpus": "confessionals", "kind": "episode", "name": "Ep 2", "parent": "conf:phen:sasquatch"},
        {"id": "conf:ep:3", "corpus": "confessionals", "kind": "episode", "name": "Ep 3", "parent": "conf:phen:sasquatch"},
        {"id": "conf:places", "corpus": "confessionals", "kind": "topic", "name": "Places mentioned", "parent": "confessionals", "children": ["conf:place:x"]},
        {"id": "conf:place:x", "corpus": "confessionals", "kind": "place", "name": "X", "parent": "conf:places", "children": ["conf:place-ep:x:2"]},
        {"id": "conf:place-ep:x:2", "corpus": "confessionals", "kind": "episode", "name": "Ep 2", "parent": "conf:place:x"},
    ]
    return {
        "landmasses": [{"id": "silas", "name": "Silas"},
                       {"id": "confessionals", "name": "Confessionals", "stats": [{"label": "Episodes", "value": 4}]}],
        "bridges": [
            {"id": "confessionals:edge/1", "from_corpus": "confessionals", "to_corpus": "silas",
             "from_ref": "confessionals:phenomenon/sasquatch (2 eps)", "to_ref": "silas:topic/x", "tier": "CANDIDATE",
             "why": "Confessionals phenomenon", "touches_silas": True},
            {"id": "bridge-x", "from_corpus": "confessionals", "to_corpus": "silas", "from_ref": None, "to_ref": None,
             "tier": "ATTESTED", "why": "", "touches_silas": True,
             "evidence": [{"corpus": "confessionals", "source": "conf.db · episode_places · 2"}]},
        ],
        "bridge_tier_counts": {},
        "counters": {"landmasses": 2, "web_candidates_by_target_corpus": {"confessionals": 5, "music": 1}},
        "scout_facts": [
            {"id": "s1", "title": "Consciousness fact", "target_corpus": "consciousness", "status": "graded", "graded_outcome": "CORPUS_FACT"},
            {"id": "s2", "title": "Ungraded", "target_corpus": "consciousness", "status": "candidate"},
            {"id": "s3", "title": "Crop circle confession", "target_corpus": "confessionals", "status": "graded"},
            {"id": "s4", "title": "Pop fact", "target_corpus": "pop", "status": "graded"},
        ],
        "recent_candidates": [{"id": "c1", "title": "AARO UAP report", "target_corpus": "confessionals"}],
        "honesty_notes": [],
        "fractal": {"nodes": nodes, "links": [
            {"id": "L1", "a": "conf:ep:4", "b": "silas", "scope": "cross", "tier": "CANDIDATE", "why": "Confessionals episode x", "bridge_ref": "confessionals:edge/1"},
            {"id": "L2", "a": "conf:phen:sasquatch", "b": "silas", "scope": "cross", "tier": "CANDIDATE", "why": "ok"},
        ], "counts": {}, "weather_report": {"confessionals_term_hits": {"weather": 1}}},
    }


class RetireConfessionals(unittest.TestCase):
    def setUp(self):
        self.snap = rs.retire_confessionals(fixture(), copy.deepcopy(ROUTING))
        self.nodes = {n["id"]: n for n in self.snap["fractal"]["nodes"]}

    def test_landmass_retired_and_topical_added(self):
        ids = [l["id"] for l in self.snap["landmasses"]]
        self.assertNotIn("confessionals", ids)
        for c in ("silas", "cryptids", "extraterrestrial-life", "paranormal", "high-strangeness", "conspiracy",
                  "religion", "occult", "consciousness", "ancient-history", "uap-strangeness", "apocrypha-myth",
                  "sacred-geometry", "deep-history"):
            self.assertIn(c, ids)
        self.assertEqual(self.snap["counters"]["landmasses"], len(ids))

    def test_no_fractal_node_in_retired_corpus(self):
        self.assertNotIn("confessionals", self.nodes)
        self.assertFalse([n for n in self.nodes.values() if n.get("corpus") == "confessionals"])

    def test_routed_episodes_under_doctrine_subjects(self):
        self.assertEqual(self.nodes["conf:ep:1"]["corpus"], "cryptids")
        self.assertEqual(self.nodes["conf:ep:1"]["parent"], "subject:bigfoot-sasquatch")
        self.assertEqual(self.nodes["conf:ep:2"]["parent"], "subject:abductions")
        self.assertEqual(self.nodes["subject:abductions"]["parent"], "sub_corpus:aliens")
        self.assertEqual(self.nodes["sub_corpus:aliens"]["parent"], "extraterrestrial-life")
        self.assertIn("conf:ep:1", self.nodes["subject:bigfoot-sasquatch"]["children"])

    def test_superseded_duplicates_removed_and_links_redirected(self):
        self.assertNotIn("conf:ep:4", self.nodes)
        self.assertNotIn("conf:place-ep:x:4", self.nodes)
        l1 = [l for l in self.snap["fractal"]["links"] if l["id"] == "L1"][0]
        self.assertEqual(l1["a"], "conf:ep:1")
        self.assertEqual(l1["bridge_ref"], "archive:edge/1")

    def test_places_split_by_topical_corpus(self):
        self.assertNotIn("conf:places", self.nodes)
        self.assertEqual(self.nodes["conf:place:x"]["corpus"], "extraterrestrial-life")
        self.assertEqual(self.nodes["conf:place:x"]["parent"], "extraterrestrial-life:archive-places")

    def test_bridges_repointed(self):
        b = {x["id"]: x for x in self.snap["bridges"]}
        self.assertNotIn("confessionals:edge/1", b)
        self.assertEqual(b["archive:edge/1"]["from_corpus"], "cryptids")
        self.assertEqual(b["bridge-x"]["from_corpus"], "extraterrestrial-life")
        self.assertEqual(b["bridge-x"]["evidence"][0]["corpus"], "extraterrestrial-life")
        for x in self.snap["bridges"]:
            self.assertNotIn("confessionals", (x["from_corpus"], x["to_corpus"]))

    def test_scout_facts_graded_only_and_tags_routed(self):
        self.assertIn("scout:s1", self.nodes)
        self.assertEqual(self.nodes["scout:s1"]["corpus"], "consciousness")
        self.assertNotIn("scout:s2", self.nodes)  # ungraded scout row never becomes a node
        sf = {f["id"]: f for f in self.snap["scout_facts"]}
        self.assertEqual(sf["s3"]["target_corpus"], "high-strangeness")
        self.assertEqual(self.snap["recent_candidates"][0]["target_corpus"], "uap-strangeness")
        self.assertNotIn("scout:s4", self.nodes)  # sigil is not a topical landmass root? fixture has no sigil landmass

    def test_counter_key_relabelled(self):
        tc = self.snap["counters"]["web_candidates_by_target_corpus"]
        self.assertNotIn("confessionals", tc)
        self.assertEqual(tc["retired-source-archive (routed into topical corpora)"], 5)

    def test_referential_integrity(self):
        for n in self.nodes.values():
            for c in n.get("children", []):
                self.assertIn(c, self.nodes)
            if n.get("parent"):
                self.assertIn(n["parent"], self.nodes)
        for l in self.snap["fractal"]["links"]:
            self.assertIn(l["a"], self.nodes)
            self.assertIn(l["b"], self.nodes)

    def test_audit_flags_retired_corpus(self):
        snap = fixture()
        snap["silas"] = {"public_themes": []}
        probs = rs.audit(snap)
        self.assertTrue(any("retired corpus" in p for p in probs))
        ok = copy.deepcopy(self.snap)
        ok["silas"] = {"public_themes": []}
        self.assertFalse([p for p in rs.audit(ok) if "retired corpus" in p])

    def test_schema_keys_preserved(self):
        for k in ("landmasses", "bridges", "counters", "scout_facts", "recent_candidates", "fractal"):
            self.assertIn(k, self.snap)
        for k in ("nodes", "links", "counts", "max_depth"):
            self.assertIn(k, self.snap["fractal"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
