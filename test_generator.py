"""Unit test untuk generator.py.   Jalankan: python3 -m unittest -v"""
import math
import operator
import random
import re
import statistics
import unittest
from fractions import Fraction
from unittest import mock

import generator as g

OPS = {"<": operator.lt, ">": operator.gt, "≤": operator.le, "≥": operator.ge}
XS = [Fraction(i, 2) for i in range(-80, 81)]  # titik uji pertidaksamaan


def parse_option(opt):
    m = re.fullmatch(r"x (<|>|≤|≥) (−?\d+)", opt)
    assert m, opt
    return m.group(1), int(m.group(2).replace("−", "-"))


def answer_to_text(fr):
    return str(fr.numerator) if fr.denominator == 1 else f"{fr.numerator}/{fr.denominator}"


# ---- oracle geometri: bangun digambar ulang lewat koordinat titik sudut, luasnya dihitung
# dengan rumus tali sepatu (shoelace) -- sengaja BUKAN rumus yang dipakai generator.
def geo_vertices(shape, d):
    F = Fraction
    if shape == "square":
        a = d["side"]
        return [(0, 0), (a, 0), (a, a), (0, a)]
    if shape == "rect":
        return [(0, 0), (d["length"], 0), (d["length"], d["width"]), (0, d["width"])]
    if shape == "tri_bh":  # titik puncak sengaja digeser (x=1): luas tidak bergantung padanya
        return [(0, 0), (d["base"], 0), (1, d["height"])]
    if shape == "para":  # sisi atas digeser 2 satuan: luas tidak bergantung pada sisi miring
        a, h = d["base"], d["height"]
        return [(0, 0), (a, 0), (a + 2, h), (2, h)]
    if shape == "trap":
        a, b, h = d["a"], d["b"], d["height"]
        x = F(b - a, 2)
        return [(0, 0), (b, 0), (x + a, h), (x, h)]
    if shape == "lshape":  # persegi panjang W x H, pojok kanan-atas (cw x ch) dipotong
        W, H, cw, ch = d["W"], d["H"], d["cw"], d["ch"]
        return [(0, 0), (W, 0), (W, H - ch), (W - cw, H - ch), (W - cw, H), (0, H)]
    if shape == "tri_sides":  # segitiga dari tiga sisi (hukum kosinus); gagal jika tak valid
        a, b, c = d["a"], d["b"], d["c"]
        x = (b * b + c * c - a * a) / (2 * c)
        y2 = b * b - x * x
        if y2 <= 1e-9:
            raise ValueError(f"segitiga tidak valid: {a},{b},{c}")
        return [(0, 0), (c, 0), (x, math.sqrt(y2))]
    raise ValueError(shape)


def geo_measure(shape, d, ask):
    vs = geo_vertices(shape, d)
    pairs = list(zip(vs, vs[1:] + vs[:1]))
    if ask == "area":
        return abs(Fraction(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in pairs))) / 2
    return sum(math.dist(p, q) for p, q in pairs)


# Angka yang harus muncul di teks soal (tidak kurang, tidak lebih), per template.
PCT_SHOWN = {
    "pct_of": lambda m: {m["p"], m["n"]},
    "pct_of_word": lambda m: {m["p"], m["n"]},
    "pct_which": lambda m: {m["part"], m["whole"]},
    "pct_whole": lambda m: {m["p"], m["part"]},
    "pct_discount": lambda m: {m["price"], m["p"]},
    "pct_trade": lambda m: {m["buy"], m["p"]},
    "pct_trade_pct": lambda m: {m["buy"], m["sell"]},
    "pct_original": lambda m: {m["p"], m["paid"]},
}
STAT_SHOWN = {
    "stat_mean": lambda m: set(m["data"]),
    "stat_mode": lambda m: set(m["data"]),
    "stat_range": lambda m: set(m["data"]),
    "stat_median": lambda m: set(m["data"]),
    "stat_missing": lambda m: set(m["known"]) | {m["n"], m["n"] - 1, m["mean"]},
    "stat_newmean": lambda m: {m["n"], m["m"], m["m2"]},
    "stat_combined": lambda m: {m["n1"], m["m1"], m["n2"], m["m2"]},
}

# Template yang HARUS muncul di tiap level (dan tidak boleh ada yang lain).
NEW_TOPICS = {
    "persentase": (g.q_percent, {
        1: {"pct_of", "pct_which"},
        2: {"pct_of", "pct_which", "pct_whole", "pct_of_word", "pct_discount"},
        3: {"pct_discount", "pct_trade", "pct_trade_pct", "pct_original"},
    }),
    "keliling-luas": (g.q_geometry, {
        1: {"geo_square", "geo_rect"},
        2: {"geo_square", "geo_rect", "geo_tri_area", "geo_tri_perim", "geo_para"},
        3: {"geo_trap", "geo_missing", "geo_cut", "geo_para"},
    }),
    "statistika": (g.q_statistics, {
        1: {"stat_mean", "stat_mode", "stat_range"},
        2: {"stat_mean", "stat_mode", "stat_range", "stat_median"},
        3: {"stat_median", "stat_missing", "stat_newmean", "stat_combined"},
    }),
}
MISSING_VARIANTS = {"rect_area", "rect_perim", "square_area", "square_perim", "tri_area"}


class GeneratorTests(unittest.TestCase):
    def verify(self, tag, q):
        self.assertTrue(len(q["prompt"]) > 8, tag)
        self.assertFalse(re.search(r"\b(None|nan|inf)\b|\?\?", q["prompt"]), f"{tag}: {q['prompt']}")
        self.assertTrue(q["steps"], tag)
        meta = q["meta"]

        if q["type"] == "input":
            # Oracle independen: hitung ulang dari ekspresi/persamaan
            if "expr" in meta:
                val = eval(meta["expr"], {"Fraction": Fraction})  # ekspresi buatan sendiri
                self.assertAlmostEqual(float(val), float(q["answer"]), places=9, msg=f"{tag}: {q['prompt']}")
            elif meta["kind"] == "linear":
                (a, b), (c, d) = meta["lhs"], meta["rhs"]
                x = q["answer"]
                self.assertEqual(a * x + b, c * x + d, f"{tag}: {q['prompt']}")
                self.assertEqual(x.denominator, 1, tag)
            elif meta["kind"] in ("pct", "geo", "stat"):
                getattr(self, f"oracle_{meta['kind']}")(tag, meta, q["answer"])
                self.check_teks_topik_baru(tag, q)
            else:
                self.fail(f"meta tidak dikenal: {meta}")

            # kunci diterima, jawaban salah ditolak
            ok = answer_to_text(q["answer"])
            self.assertEqual(g.check_answer(q, ok), "correct", f"{tag}: {ok}")
            bad = answer_to_text(q["answer"] + 1)
            self.assertEqual(g.check_answer(q, bad), "wrong", tag)

        else:  # pilihan ganda (pertidaksamaan)
            opts = q["options"]
            self.assertEqual(len(opts), 4, tag)
            self.assertEqual(len(set(opts)), 4, f"{tag}: opsi kembar")
            self.assertTrue(0 <= q["answer"] < 4, tag)
            a, b, sym, c = meta["a"], meta["b"], meta["sym"], meta["c"]

            def original(x):
                return OPS[sym](a * x + b, c)

            def option_truth(opt, x):
                s, k = parse_option(opt)
                return OPS[s](x, k)

            # opsi benar ekuivalen dengan pertidaksamaan asli
            for x in XS:
                self.assertEqual(original(x), option_truth(opts[q["answer"]], x), f"{tag}: {q['prompt']} x={x}")
            # setiap opsi salah memang berbeda penyelesaiannya
            for i, opt in enumerate(opts):
                if i != q["answer"]:
                    self.assertTrue(any(original(x) != option_truth(opt, x) for x in XS),
                                    f"{tag}: distraktor ekuivalen {opt}")
            self.assertEqual(g.check_answer(q, q["answer"]), "correct")
            self.assertEqual(g.check_answer(q, (q["answer"] + 1) % 4), "wrong")

    # ---- oracle topik baru: hitung ulang dari meta dengan cara lain / substitusi balik
    def oracle_pct(self, tag, m, ans):
        F, t = Fraction, m["tpl"]
        self.assertEqual(F(ans).denominator, 1, tag)
        if t in ("pct_of", "pct_of_word"):
            self.assertEqual(F(m["p"], 100) * m["n"], ans, tag)
        elif t == "pct_which":
            self.assertEqual(F(m["part"], m["whole"]) * 100, ans, tag)
            self.assertEqual(ans / 100 * m["whole"], m["part"], tag)  # substitusi balik
        elif t == "pct_whole":
            self.assertEqual(ans * F(m["p"], 100), m["part"], tag)
        elif t == "pct_discount":
            rate = F(m["p"], 100)
            self.assertIn(m["ask"], ("pay", "cut"), tag)
            self.assertEqual(m["price"] * (1 - rate) if m["ask"] == "pay" else m["price"] * rate, ans, tag)
        elif t == "pct_trade":
            rate = F(m["p"], 100)
            self.assertIn(m["side"], ("untung", "rugi"), tag)
            self.assertEqual(m["buy"] * (1 + rate if m["side"] == "untung" else 1 - rate), ans, tag)
        elif t == "pct_trade_pct":
            self.assertIn(m["side"], ("untung", "rugi"), tag)
            rate = ans / 100
            self.assertEqual(m["buy"] * (1 + rate if m["side"] == "untung" else 1 - rate), m["sell"], tag)
        elif t == "pct_original":
            self.assertEqual(ans * (1 - F(m["p"], 100)), m["paid"], tag)
        else:
            self.fail(f"{tag}: template persen tidak dikenal {t}")

    def oracle_geo(self, tag, m, ans):
        dims = dict(m["dims"])
        self.assertTrue(all(isinstance(v, int) and v > 0 for v in dims.values()), f"{tag}: {dims}")
        if m["unknown"]:  # ukuran hilang: masukkan jawaban, luas/keliling harus sama dengan 'target'
            dims[m["unknown"]] = ans
            expect = m["target"]
        else:
            expect = ans
        self.assertEqual(Fraction(ans).denominator, 1, tag)
        got = geo_measure(m["shape"], dims, m["ask"])
        self.assertAlmostEqual(float(got), float(expect), places=9, msg=f"{tag}: {m}")
        if "slant" in dims:  # sisi miring jajar genjang harus lebih panjang dari tingginya
            self.assertGreater(dims["slant"], dims["height"], tag)
        if m["shape"] == "lshape":
            self.assertTrue(dims["cw"] < dims["W"] and dims["ch"] < dims["H"], tag)

    def oracle_stat(self, tag, m, ans):
        F, t = Fraction, m["tpl"]
        self.assertEqual(F(ans).denominator, 1, tag)
        if t == "stat_mean":
            self.assertEqual(F(statistics.mean(m["data"])), ans, tag)
        elif t == "stat_mode":
            self.assertEqual(statistics.multimode(m["data"]), [ans], f"{tag}: modus tidak tunggal")
        elif t == "stat_range":
            self.assertEqual(max(m["data"]) - min(m["data"]), ans, tag)
        elif t == "stat_median":
            self.assertEqual(F(statistics.median(m["data"])), ans, tag)
        elif t == "stat_missing":
            self.assertEqual(len(m["known"]) + 1, m["n"], tag)
            self.assertEqual(F(statistics.mean(m["known"] + [int(ans)])), m["mean"], tag)
        elif t == "stat_newmean":
            self.assertEqual(F(statistics.mean([m["m"]] * m["n"] + [int(ans)])), m["m2"], tag)
        elif t == "stat_combined":
            data = [m["m1"]] * m["n1"] + [m["m2"]] * m["n2"]
            self.assertEqual(F(statistics.mean(data)), ans, tag)
        else:
            self.fail(f"{tag}: template statistika tidak dikenal {t}")

    def check_teks_topik_baru(self, tag, q):
        """Angka & kata kunci di teks soal harus cocok dengan meta (jangan sampai soal dan kunci beda)."""
        m, prompt = q["meta"], q["prompt"]
        nums = {int(x) for x in re.findall(r"\d+", prompt)}
        if m["kind"] == "geo":
            shown = set(m["dims"].values()) | ({m["target"]} if m["target"] is not None else set())
            word, other = ("luas", "keliling") if m["ask"] == "area" else ("keliling", "luas")
            self.assertIn(word, prompt.lower(), f"{tag}: {prompt}")
            self.assertNotIn(other, prompt.lower(), f"{tag}: {prompt}")
            self.assertEqual("²" in prompt, m["ask"] == "area", f"{tag}: {prompt}")
        elif m["kind"] == "pct":
            shown = PCT_SHOWN[m["tpl"]](m)
        else:
            shown = STAT_SHOWN[m["tpl"]](m)
        self.assertEqual(nums, shown, f"{tag}: {prompt}")
        self.assertTrue(q["meta"]["positive"], tag)
        self.assertGreater(q["answer"], 0, tag)

    def test_semua_topik(self):
        for topic in g.TOPICS:
            for seed in range(300):
                qs = g.generate_set(topic, 10, random.Random(seed), choice_rate=0)
                self.assertEqual(len(qs), 10)
                self.assertEqual(len({q["prompt"] for q in qs}), 10, f"{topic}/seed{seed}: soal kembar")
                for i, q in enumerate(qs):
                    self.verify(f"{topic}/seed{seed}/#{i}", q)

    def test_konversi_pilihan_ganda(self):
        """Semua soal isian yang diubah jadi pilihan ganda: 4 opsi berbeda, tepat 1 benar."""
        n_choice = 0
        for topic in g.TOPICS:
            for seed in range(200):
                qs = g.generate_set(topic, 10, random.Random(seed), choice_rate=1)
                for i, q in enumerate(qs):
                    tag = f"{topic}/seed{seed}/#{i}"
                    n_choice += 1
                    self.assertEqual(q["type"], "choice", tag)
                    self.assertEqual(len(q["options"]), 4, tag)
                    self.assertEqual(len(set(q["options"])), 4, f"{tag}: opsi kembar {q['options']}")
                    # opsi benar = teks kunci (tanpa tambahan bentuk campuran "(= 1 {1/4})")
                    self.assertEqual(q["options"][q["answer"]], q["answer_text"].split(" (")[0], tag)
                    self.assertEqual(g.check_answer(q, q["answer"]), "correct", tag)
                    for j in range(4):
                        if j != q["answer"]:
                            self.assertEqual(g.check_answer(q, j), "wrong", tag)
                    view = g.public_view(q, "id")
                    self.assertNotIn("answer", view)
        self.assertGreater(n_choice, 1000)

    def test_format_soal_tanpa_hitunglah(self):
        for topic in g.TOPICS:
            for q in g.generate_set(topic, 10, random.Random(3)):
                self.assertNotIn("Hitunglah", q["prompt"])
                self.assertNotIn("Tentukan nilai", q["prompt"])
        q = g.generate_set("bilangan-bulat", 1, random.Random(1), choice_rate=0)[0]
        self.assertTrue(q["prompt"].endswith(" = ?"), q["prompt"])

    def test_seed_sama_hasil_sama(self):
        for topic in g.TOPICS:
            a = [q["prompt"] for q in g.generate_set(topic, 10, random.Random(5))]
            b = [q["prompt"] for q in g.generate_set(topic, 10, random.Random(5))]
            self.assertEqual(a, b)

    def test_public_view_tidak_membocorkan_kunci(self):
        for topic in g.TOPICS:
            q = g.generate_set(topic, 1, random.Random(1))[0]
            view = g.public_view(q, "abc")
            self.assertEqual(set(view) - {"options", "placeholder"}, {"id", "type", "prompt"})

    def test_parse_number(self):
        P = g.parse_number
        self.assertEqual(P("3"), (Fraction(3), "integer", True))
        self.assertEqual(P("-5"), (Fraction(-5), "integer", True))
        self.assertEqual(P("−5"), (Fraction(-5), "integer", True))   # tanda minus asli
        self.assertEqual(P("x = 4"), (Fraction(4), "integer", True))
        self.assertEqual(P("1/2"), (Fraction(1, 2), "fraction", True))
        self.assertEqual(P(" 2 / 4 "), (Fraction(1, 2), "fraction", False))
        self.assertEqual(P("0,5"), (Fraction(1, 2), "decimal", True))
        self.assertEqual(P("1 1/2"), (Fraction(3, 2), "mixed", True))
        for bad in ["", "abc", "1/0", "1 1/0", "3x", "--2", None, 5, "1/2/3"]:
            self.assertIsNone(P(bad), bad)

    def test_check_answer_status(self):
        q = {"type": "input", "answer": Fraction(1, 2), "require_simplest": True}
        self.assertEqual(g.check_answer(q, "1/2"), "correct")
        self.assertEqual(g.check_answer(q, "0,5"), "correct")
        self.assertEqual(g.check_answer(q, "2/4"), "not_simplified")
        self.assertEqual(g.check_answer(q, "1/3"), "wrong")
        self.assertEqual(g.check_answer(q, "halo"), "invalid")
        q["require_simplest"] = False
        self.assertEqual(g.check_answer(q, "2/4"), "correct")

        m = {"type": "input", "answer": Fraction(5, 4), "require_simplest": True}
        self.assertEqual(g.check_answer(m, "1 1/4"), "correct")
        self.assertEqual(g.check_answer(m, "5/4"), "correct")

        c = {"type": "choice", "options": list("abcd"), "answer": 2}
        self.assertEqual(g.check_answer(c, 2), "correct")
        self.assertEqual(g.check_answer(c, 1), "wrong")
        self.assertEqual(g.check_answer(c, 9), "invalid")
        self.assertEqual(g.check_answer(c, "2"), "invalid")
        self.assertEqual(g.check_answer(c, True), "invalid")

    # ================================================================ topik baru
    def test_topik_baru_terdaftar(self):
        ids = [t["id"] for t in g.list_topics()]
        for tid, (fn, _) in NEW_TOPICS.items():
            self.assertIs(g.TOPICS[tid]["fn"], fn)
            self.assertEqual(ids.count(tid), 1)
            self.assertTrue(g.TOPICS[tid]["title"] and g.TOPICS[tid]["desc"])

    def test_template_baru_tercakup_per_level(self):
        """Tiap level hanya memakai template yang semestinya, dan SEMUA template muncul + lolos oracle."""
        for topic, (fn, expected) in NEW_TOPICS.items():
            for level, tpls in expected.items():
                seen, variants = set(), set()
                for seed in range(400):
                    q = fn(random.Random(seed), level)
                    self.verify(f"{topic}/L{level}/seed{seed}", q)
                    seen.add(q["meta"]["tpl"])
                    if q["meta"]["tpl"] == "geo_missing":
                        variants.add(q["meta"]["variant"])
                self.assertEqual(seen, tpls, f"{topic}/L{level}")
                if topic == "keliling-luas" and level == 3:
                    self.assertEqual(variants, MISSING_VARIANTS)

    def test_oracle_geometri_kasus_tangan(self):
        """Oracle diuji dengan nilai yang dihitung manual, supaya oracle sendiri tidak salah."""
        cases = [
            ("rect", {"length": 8, "width": 5}, "area", 40),
            ("rect", {"length": 8, "width": 5}, "perimeter", 26),
            ("square", {"side": 7}, "area", 49),
            ("square", {"side": 7}, "perimeter", 28),
            ("tri_bh", {"base": 7, "height": 6}, "area", 21),
            ("para", {"base": 9, "height": 4}, "area", 36),
            ("trap", {"a": 6, "b": 10, "height": 4}, "area", 32),
            ("tri_sides", {"a": 3, "b": 4, "c": 5}, "perimeter", 12),
            ("tri_sides", {"a": 7, "b": 9, "c": 12}, "perimeter", 28),
            ("lshape", {"W": 10, "H": 8, "cw": 3, "ch": 2}, "area", 74),
            ("lshape", {"W": 10, "H": 8, "cw": 3, "ch": 2}, "perimeter", 36),  # keliling tak berubah
        ]
        for shape, d, ask, exp in cases:
            self.assertAlmostEqual(float(geo_measure(shape, d, ask)), exp, places=9, msg=f"{shape} {ask}")
        for bad in ({"a": 1, "b": 2, "c": 5}, {"a": 1, "b": 2, "c": 3}):  # tidak memenuhi syarat segitiga
            with self.assertRaises(ValueError):
                geo_measure("tri_sides", bad, "perimeter")

    def test_oracle_menolak_kunci_salah(self):
        """Untuk tiap template: kunci hitungan manual lolos, kunci lain (+1) ditolak."""
        F = Fraction
        pct = [  # (meta, jawaban benar)
            ({"tpl": "pct_of", "p": 25, "n": 80}, 20),
            ({"tpl": "pct_of_word", "p": 15, "n": 240}, 36),
            ({"tpl": "pct_which", "part": 15, "whole": 60}, 25),
            ({"tpl": "pct_whole", "p": 30, "part": 45}, 150),
            ({"tpl": "pct_discount", "price": 200, "p": 15, "ask": "pay"}, 170),
            ({"tpl": "pct_discount", "price": 200, "p": 15, "ask": "cut"}, 30),
            ({"tpl": "pct_trade", "buy": 80, "p": 25, "side": "untung"}, 100),
            ({"tpl": "pct_trade", "buy": 80, "p": 25, "side": "rugi"}, 60),
            ({"tpl": "pct_trade_pct", "buy": 80, "sell": 100, "side": "untung"}, 25),
            ({"tpl": "pct_trade_pct", "buy": 80, "sell": 60, "side": "rugi"}, 25),
            ({"tpl": "pct_original", "p": 20, "paid": 160}, 200),
        ]
        geo = [
            ({"shape": "rect", "dims": {"width": 5}, "ask": "area", "unknown": "length", "target": 50}, 10),
            ({"shape": "rect", "dims": {"length": 14}, "ask": "perimeter", "unknown": "width", "target": 50}, 11),
            ({"shape": "square", "dims": {}, "ask": "area", "unknown": "side", "target": 25}, 5),
            ({"shape": "square", "dims": {}, "ask": "perimeter", "unknown": "side", "target": 44}, 11),
            ({"shape": "tri_bh", "dims": {"base": 19}, "ask": "area", "unknown": "height", "target": 133}, 14),
            ({"shape": "trap", "dims": {"a": 6, "b": 10, "height": 4}, "ask": "area",
              "unknown": None, "target": None}, 32),
            ({"shape": "lshape", "dims": {"W": 10, "H": 8, "cw": 3, "ch": 2}, "ask": "perimeter",
              "unknown": None, "target": None}, 36),
        ]
        stat = [
            ({"tpl": "stat_mean", "data": [6, 8, 7, 9, 5]}, 7),
            ({"tpl": "stat_mode", "data": [3, 5, 3, 7, 3, 9]}, 3),
            ({"tpl": "stat_range", "data": [12, 5, 9, 20, 7]}, 15),
            ({"tpl": "stat_median", "data": [9, 3, 7, 1, 5]}, 5),
            ({"tpl": "stat_median", "data": [10, 4, 8, 2, 6, 12]}, 7),
            ({"tpl": "stat_missing", "known": [70, 85, 90, 75], "n": 5, "mean": 80}, 80),
            ({"tpl": "stat_newmean", "n": 4, "m": 78, "m2": 80}, 88),
            ({"tpl": "stat_combined", "n1": 4, "m1": 70, "n2": 6, "m2": 80}, 76),
        ]
        for oracle, cases in ((self.oracle_pct, pct), (self.oracle_geo, geo), (self.oracle_stat, stat)):
            for meta, ans in cases:
                oracle("manual", meta, F(ans))
                with self.assertRaises(AssertionError, msg=f"kunci salah lolos: {meta}"):
                    oracle("manual", meta, F(ans + 1))

    def test_batas_level_topik_baru(self):
        """Ukuran angka & jenis soal sesuai tingkat kesulitan."""
        for seed in range(300):
            m = g.q_percent(random.Random(seed), 1)
            p = int(m["answer"]) if m["meta"]["tpl"] == "pct_which" else m["meta"]["p"]
            n = m["meta"].get("n", m["meta"].get("whole"))
            self.assertIn(p, (10, 20, 25, 50, 75))  # persen "mudah" saja
            self.assertLessEqual(n, 200)

            m = g.q_geometry(random.Random(seed), 1)["meta"]  # hanya persegi / persegi panjang, sisi kecil
            self.assertIn(m["shape"], ("square", "rect"))
            self.assertLessEqual(max(m["dims"].values()), 12)
            self.assertIsNone(m["unknown"])

            m = g.q_geometry(random.Random(seed), 2)["meta"]  # belum ada trapesium, bangun L, ukuran hilang
            self.assertNotIn(m["shape"], ("trap", "lshape"))
            self.assertIsNone(m["unknown"])
            self.assertNotIn("slant", m["dims"])

            m = g.q_statistics(random.Random(seed), 1)["meta"]  # data pendek, angka kecil
            self.assertLessEqual(len(m["data"]), 6)
            self.assertLessEqual(max(m["data"]), 20)

            m = g.q_statistics(random.Random(seed), 2)["meta"]  # median level 2: banyak data ganjil
            if m["tpl"] == "stat_median":
                self.assertEqual(len(m["data"]) % 2, 1)
            m = g.q_statistics(random.Random(seed), 3)["meta"]  # median level 3: genap, tengah berjumlah genap
            if m["tpl"] == "stat_median":
                d = sorted(m["data"])
                self.assertEqual(len(d) % 2, 0)
                self.assertEqual((d[len(d) // 2 - 1] + d[len(d) // 2]) % 2, 0)

    def test_variasi_soal_topik_baru(self):
        for topic, (fn, expected) in NEW_TOPICS.items():
            for level in expected:
                prompts = {fn(random.Random(seed), level)["prompt"] for seed in range(200)}
                self.assertGreater(len(prompts), 40, f"{topic}/L{level}: variasi terlalu sedikit")

    def test_set_20_soal_topik_baru_tidak_kembar(self):
        for topic in NEW_TOPICS:
            for seed in range(100):
                qs = g.generate_set(topic, 20, random.Random(seed), choice_rate=0)
                self.assertEqual(len({q["prompt"] for q in qs}), 20, f"{topic}/seed{seed}")

    def test_pilihan_ganda_topik_baru_tanpa_opsi_negatif(self):
        """Jawaban luas/persen/rata-rata selalu positif: pengecoh juga tidak boleh nol/negatif."""
        for topic in NEW_TOPICS:
            for seed in range(150):
                for q in g.generate_set(topic, 10, random.Random(seed), choice_rate=1):
                    for opt in q["options"]:
                        self.assertTrue(opt.isdigit() and int(opt) > 0, f"{topic}/seed{seed}: {q['options']}")



class TestTopikBonus(unittest.TestCase):
    """Topik bonus dibuka dengan koin di browser; server hanya menyebut harganya."""

    def test_daftar_topik_memuat_harga(self):
        bonus = {x["id"]: x["bonus"]["harga"] for x in g.list_topics() if "bonus" in x}
        self.assertEqual(bonus, {"perkalian-cepat": 30, "pola-bilangan": 60, "fpb-kpk": 100})
        for harga in bonus.values():
            self.assertTrue(30 <= harga <= 100)
        biasa = [x for x in g.list_topics() if "bonus" not in x]
        self.assertEqual(len(biasa), 7)

    def test_semua_level_menghasilkan_soal_berbeda(self):
        for topic in ("perkalian-cepat", "pola-bilangan", "fpb-kpk"):
            for level in g.DIFFICULTY:
                for seed in range(100):
                    qs = g.generate_set(topic, 10, random.Random(seed), choice_rate=0, difficulty=level)
                    self.assertEqual(len({q["prompt"] for q in qs}), 10, f"{topic}/{level}/{seed}")
                    for q in qs:
                        self.assertGreater(q["answer"], 0)
                        self.assertEqual(q["answer"].denominator, 1)


class TestDifficultyDanJumlah(unittest.TestCase):
    """Pilihan Easy/Normal/Hard dan jumlah soal 1-100 dari menu web."""

    def test_difficulty_mengunci_level(self):
        for topic in g.TOPICS:
            orig = g.TOPICS[topic]["fn"]
            for name, level in g.DIFFICULTY.items():
                seen = []

                def spy(rng, lv, orig=orig, seen=seen):
                    seen.append(lv)
                    return orig(rng, lv)

                with mock.patch.dict(g.TOPICS[topic], {"fn": spy}):
                    g.generate_set(topic, 25, random.Random(1), difficulty=name)
                self.assertEqual(set(seen), {level}, f"{topic}/{name}")

    def test_tanpa_difficulty_tetap_bertahap(self):
        seen = []
        orig = g.TOPICS["pecahan"]["fn"]

        def spy(rng, lv):
            seen.append(lv)
            return orig(rng, lv)

        with mock.patch.dict(g.TOPICS["pecahan"], {"fn": spy}):
            g.generate_set("pecahan", 30, random.Random(1))
        self.assertEqual(set(seen), {1, 2, 3})

    def test_difficulty_tidak_dikenal(self):
        with self.assertRaises(KeyError):
            g.generate_set("pecahan", 5, random.Random(1), difficulty="mustahil")

    def test_batas_jumlah_soal(self):
        for topic in g.TOPICS:
            for name in g.DIFFICULTY:
                for n in (1, g.MAX_COUNT):
                    qs = g.generate_set(topic, n, random.Random(7), difficulty=name)
                    self.assertEqual(len(qs), n, f"{topic}/{name}/{n}")


    def test_latihan_per_operasi(self):
        """Topik tersembunyi Map Belajar: hanya satu operasi per soal, dan tidak tampil di menu."""
        ids = [x["id"] for x in g.list_topics()]
        for topic, op in [("bb-tambah", "+"), ("bb-kurang", "\u2212"), ("bb-kali", "\u00d7"), ("bb-bagi", "\u00f7")]:
            self.assertNotIn(topic, ids)
            for seed in range(50):
                for q in g.generate_set(topic, 10, random.Random(seed)):
                    others = [o for o in "+\u00d7\u00f7" if o != op]  # \u2212 juga muncul sebagai tanda bilangan negatif
                    body = q["prompt"].split("=")[0]
                    self.assertIn(op, body)
                    if op != "\u2212":
                        self.assertFalse(any(o in body for o in others), q["prompt"])


    def test_topik_map_belajar_valid(self):
        """Semua topik tersembunyi menghasilkan 10 soal yang kuncinya diterima pengecek."""
        hidden = [k for k, v in g.TOPICS.items() if v.get("hidden")]
        self.assertEqual(len(hidden), 36)
        for topic in hidden:
            for seed in range(30):
                qs = g.generate_set(topic, 10, random.Random(seed))
                self.assertEqual(len(qs), 10)
                for q in qs:
                    if q["type"] == "choice":
                        self.assertEqual(g.check_answer(q, q["answer"]), "correct")
                    else:
                        self.assertEqual(g.check_answer(q, q["answer_text"].split(" (")[0].replace("x = ", "").replace("{", "").replace("}", "").replace("\u2212", "-")), "correct", (topic, q["prompt"]))
        for seed in range(30):  # pertidaksamaan: -/+ koefisien sesuai topik
            for q in g.generate_set("pt-balik", 10, random.Random(seed)):
                self.assertLess(q["meta"]["a"], 0)
            for q in g.generate_set("pt-dasar", 10, random.Random(seed)):
                self.assertGreater(q["meta"]["a"], 0)


    def test_bilangan_hilang(self):
        """Jawaban membuat kalimat "a op ? = c" benar, dan operasinya sesuai topik."""
        for topic, op in [("bb-hilang-tambah", "+"), ("bb-hilang-kurang", "\u2212"),
                          ("bb-hilang-kali", "\u00d7"), ("bb-hilang-bagi", "\u00f7")]:
            for seed in range(100):
                for q in g.generate_set(topic, 10, random.Random(seed), choice_rate=0):
                    p = q["prompt"]
                    self.assertEqual(p.count("?"), 1, p)
                    x = int(q["answer"])
                    self.assertNotEqual(x, 0, p)
                    py = p.replace("?", f"({x})").replace(g.MINUS, "-").replace("\u00d7", "*").replace("\u00f7", "/")
                    left, right = py.split("=")
                    self.assertAlmostEqual(eval(left), eval(right), places=9, msg=p)
                    ops_in = [o for o in "+\u2212\u00d7\u00f7" if o in re.sub("(^|\\()" + g.MINUS, r"\1", p.split("=")[0])]
                    self.assertEqual(ops_in, [op], p)


if __name__ == "__main__":
    unittest.main()
