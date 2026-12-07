"""Unit test untuk minigame_soal.py (Orang 3).   Jalankan: python -m unittest -v"""
import json
import random
import re
import threading
import unittest
import urllib.error
import urllib.request
from fractions import Fraction
from http.server import ThreadingHTTPServer

import generator as g
import minigame_soal as mg
import test_generator  # oracle topik baru (persentase, keliling-luas, statistika)


def nilai_opsi(teks):
    """Teks opsi ("3", "−5", "{3/4}", "−{1/2}") -> Fraction, dibaca ulang dengan cara sendiri."""
    t = teks.replace("−", "-")
    m = re.fullmatch(r"(-?)\{(\d+)/(\d+)\}", t)
    if m:
        v = Fraction(int(m.group(2)), int(m.group(3)))
        return -v if m.group(1) else v
    if re.fullmatch(r"-?\d+", t):
        return Fraction(int(t))
    raise AssertionError(f"format opsi tidak dikenal: {teks!r}")


def kunci_ulang(meta):
    """Menghitung ulang kunci dari meta soal asli (oracle yang tidak memakai kode minigame_soal)."""
    if "expr" in meta:
        return Fraction(eval(meta["expr"], {"Fraction": Fraction}))  # ekspresi buatan generator sendiri
    if meta.get("kind") == "linear":
        (a, b), (c, d) = meta["lhs"], meta["rhs"]
        return Fraction(d - b, a - c)
    raise AssertionError(f"meta tidak dikenal: {meta}")


class MinigameSoalTests(unittest.TestCase):
    def test_semua_topik_banyak_seed(self):
        oracle = test_generator.GeneratorTests()
        for topic in g.TOPICS:
            for seed in range(200):
                qs = mg.buat_soal_minigame(topic, 10, random.Random(seed))
                self.assertEqual(len(qs), 10)
                self.assertEqual(len({q["prompt"] for q in qs}), 10, f"{topic}/{seed}: soal kembar")
                for i, q in enumerate(qs):
                    tag = f"{topic}/seed{seed}/#{i}: {q['prompt']}"
                    self.assertEqual(q["type"], "choice", tag)
                    if not g.TOPICS[topic].get("hidden") and topic not in mg.TOPIK_SOAL_CERITA:   # topik yang tampil di mini-game: soal pendek
                        self.assertLessEqual(len(q["prompt"]), mg.PANJANG_MAKS, tag)
                    opsi = q["options"]
                    self.assertEqual(len(opsi), 4, tag)
                    self.assertEqual(len(set(opsi)), 4, f"{tag}: opsi kembar {opsi}")
                    self.assertEqual(q["answer_text"], opsi[q["answer"]], tag)
                    # pengecek jawaban server tetap dipakai apa adanya
                    self.assertEqual(g.check_answer(q, q["answer"]), "correct", tag)
                    for j in range(4):
                        if j != q["answer"]:
                            self.assertEqual(g.check_answer(q, j), "wrong", tag)

                    if q["meta"]["asal"] == "input":
                        nilai = [nilai_opsi(o) for o in opsi]
                        if q["meta"].get("kind") in ("pct", "geo", "stat"):
                            # oracle dari test_generator memeriksa kunci dengan substitusi balik
                            kunci = nilai[q["answer"]]
                            getattr(oracle, "oracle_" + q["meta"]["kind"])(tag, q["meta"], kunci)
                        else:
                            kunci = kunci_ulang(q["meta"])
                        self.assertEqual(nilai[q["answer"]], kunci, f"{tag}: kunci salah")
                        self.assertEqual(len(set(nilai)), 4, f"{tag}: ada pengecoh yang senilai {opsi}")
                        if topic not in mg.TOPIK_BOLEH_NEGATIF and kunci >= 0:
                            self.assertTrue(all(v >= 0 for v in nilai), f"{tag}: pengecoh negatif {opsi}")

    def test_pertidaksamaan_tetap_pakai_opsi_generator(self):
        rng = random.Random(3)
        asli = g.q_inequality(rng, 3)
        q = mg.ke_pilihan_ganda(asli, random.Random(1))
        self.assertEqual(q["options"], asli["options"])
        self.assertEqual(q["answer"], asli["answer"])

    def test_pengecoh_bilangan_bulat(self):
        for kunci in [0, 1, 7, -3, 48, -120]:
            for seed in range(50):
                p = mg.buat_pengecoh(Fraction(kunci), random.Random(seed))
                self.assertEqual(len(p), 3)
                self.assertNotIn(Fraction(kunci), p)
                self.assertEqual(len(set(p)), 3)
        for seed in range(50):
            p = mg.buat_pengecoh(Fraction(1), random.Random(seed), boleh_negatif=False)
            self.assertTrue(all(x >= 0 for x in p), p)

    def test_pengecoh_pecahan(self):
        for kunci in [Fraction(1, 2), Fraction(3, 4), Fraction(7, 3), Fraction(1, 12), Fraction(-2, 5)]:
            for seed in range(50):
                p = mg.buat_pengecoh(kunci, random.Random(seed))
                self.assertEqual(len(p), 3, kunci)
                self.assertNotIn(kunci, p)
                self.assertEqual(len(set(p)), 3)

    def test_teks_nilai(self):
        self.assertEqual(mg.teks_nilai(Fraction(3)), "3")
        self.assertEqual(mg.teks_nilai(Fraction(-5)), "−5")
        self.assertEqual(mg.teks_nilai(Fraction(6, 8)), "{3/4}")
        self.assertEqual(mg.teks_nilai(Fraction(-1, 2)), "−{1/2}")

    def test_ringkas_prompt(self):
        self.assertEqual(mg.ringkas_prompt("Hitunglah: 3 + (−5)"), "3 + (−5) = ?")
        self.assertEqual(mg.ringkas_prompt("Tentukan nilai x: 2x + 3 = 7"), "2x + 3 = 7, x = ?")
        self.assertEqual(mg.ringkas_prompt("Sederhanakan pecahan {6/8}"), "Sederhanakan {6/8}")
        self.assertEqual(mg.ringkas_prompt("Soal lain"), "Soal lain")

    def test_public_view_tidak_membocorkan_kunci(self):
        for topic in g.TOPICS:
            q = mg.buat_soal_minigame(topic, 1, random.Random(1))[0]
            view = g.public_view(q, "abc")
            self.assertEqual(set(view), {"id", "type", "prompt", "options"})

    def test_api_minigame(self):
        disimpan = []

        def remember(q):
            disimpan.append(q)
            return f"id{len(disimpan)}"

        data, status = mg.api_minigame({"topic": ["pecahan"], "count": ["5"]}, remember)
        self.assertEqual(status, 200)
        self.assertEqual(len(data["questions"]), 5)
        self.assertEqual(len(disimpan), 5)
        self.assertTrue(all("answer" not in q for q in data["questions"]))

        data, status = mg.api_minigame({"topic": ["tidak-ada"]}, remember)
        self.assertEqual(status, 404)
        data, _ = mg.api_minigame({"topic": ["pecahan"], "count": ["999"]}, remember)
        self.assertEqual(len(data["questions"]), mg.MAKS_SOAL)
        data, _ = mg.api_minigame({"topic": ["pecahan"], "count": ["abc"]}, remember)
        self.assertEqual(len(data["questions"]), 10)


class ServerMinigameTests(unittest.TestCase):
    """Menjalankan server.py sungguhan di port acak, lalu memanggil endpoint lewat HTTP."""

    @classmethod
    def setUpClass(cls):
        import server

        class Senyap(server.Handler):
            def log_message(self, *args):  # jangan penuhi output test dengan log request
                pass

        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Senyap)
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def _get(self, path):
        with urllib.request.urlopen(self.base + path, timeout=5) as r:
            return json.loads(r.read())

    def _post(self, path, data):
        req = urllib.request.Request(self.base + path, data=json.dumps(data).encode(),
                                     headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=5) as r:
            return json.loads(r.read())

    def test_alur_minigame_lewat_http(self):
        data = self._get("/api/minigame?topic=bilangan-bulat&count=4")
        self.assertEqual(len(data["questions"]), 4)
        q = data["questions"][0]
        self.assertEqual(q["type"], "choice")
        hasil = [self._post("/api/check", {"id": q["id"], "answer": i}) for i in range(4)]
        self.assertEqual(sum(h["correct"] for h in hasil), 1)
        benar = next(i for i, h in enumerate(hasil) if h["correct"])
        self.assertEqual(hasil[0]["answer_text"], q["options"][benar])

    def test_topik_salah_404(self):
        with self.assertRaises(urllib.error.HTTPError) as e:
            self._get("/api/minigame?topic=xyz")
        self.assertEqual(e.exception.code, 404)

    def test_endpoint_lama_tetap_jalan(self):
        self.assertIn("topics", self._get("/api/topics"))
        self.assertEqual(len(self._get("/api/questions?topic=pecahan&count=3")["questions"]), 3)


if __name__ == "__main__":
    unittest.main()
