"""Test leaderboard: python3 -m unittest -v test_leaderboard"""
import http.client
import json
import os
import tempfile
import threading
import unittest

os.environ.setdefault("DB_PATH", os.path.join(tempfile.gettempdir(), "mq_test_import.db"))
import auth
import generator
import server


_REAL_DELIVER = auth.deliver


def make_user(name, email):
    auth.deliver = lambda *a: None   # jangan kirim email sungguhan; dikembalikan di tearDown
    r = auth.register(name, email, "rahasia123")
    if "token" in r:
        return auth.user_from_token(r["token"]), r["token"]
    raise AssertionError("verifikasi email aktif di lingkungan test")


class BoardCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["DB_PATH"] = os.path.join(self.tmp.name, "t.db")
        os.environ["EMAIL_VERIFY"] = "off"
        auth.init_db()
        self.users = {n: make_user(n, f"{n.lower()}@x.co") for n in ("Ani", "Budi", "Cici")}

    def tearDown(self):
        auth.deliver = _REAL_DELIVER
        os.environ.pop("EMAIL_VERIFY", None)
        self.tmp.cleanup()

    def uid(self, n):
        return self.users[n][0]["id"]

    def test_urut_poin_terbanyak_di_atas(self):
        auth.add_points(self.uid("Budi"), 30)
        auth.add_points(self.uid("Ani"), 10)
        auth.add_points(self.uid("Cici"), 20)
        top = auth.leaderboard()["top"]
        self.assertEqual([r["name"] for r in top], ["Budi", "Cici", "Ani"])
        self.assertEqual([r["rank"] for r in top], [1, 2, 3])

    def test_poin_sama_yang_lebih_dulu_menang(self):
        auth.add_points(self.uid("Cici"), 20)
        with auth.db() as c:   # Cici mencapai 20 lebih dulu
            c.execute("UPDATE users SET points_at = points_at - 100 WHERE id=?", (self.uid("Cici"),))
        auth.add_points(self.uid("Ani"), 20)
        self.assertEqual([r["name"] for r in auth.leaderboard()["top"]][:2], ["Cici", "Ani"])

    def test_peringkat_sendiri_di_luar_top(self):
        old = auth.LEADERBOARD_SIZE
        auth.LEADERBOARD_SIZE = 1
        try:
            auth.add_points(self.uid("Budi"), 50)
            auth.add_points(self.uid("Ani"), 20)
            lb = auth.leaderboard(self.uid("Ani"))
        finally:
            auth.LEADERBOARD_SIZE = old
        self.assertEqual(len(lb["top"]), 1)
        self.assertEqual((lb["me"]["rank"], lb["me"]["points"]), (2, 20))
        self.assertEqual(lb["total"], 2)   # Cici 0 poin tidak dihitung

    def test_akun_dengan_0_poin_tidak_ditampilkan(self):
        auth.add_points(self.uid("Budi"), 10)
        lb = auth.leaderboard(self.uid("Ani"))          # Ani punya akun tapi 0 poin
        self.assertEqual([r["name"] for r in lb["top"]], ["Budi"])
        self.assertEqual(lb["total"], 1)
        self.assertEqual(lb["me"], {"rank": None, "name": "Ani", "points": 0, "me": True})
        self.assertEqual(auth.leaderboard()["top"][0]["name"], "Budi")

    def test_papan_kosong_kalau_belum_ada_poin(self):
        lb = auth.leaderboard(self.uid("Ani"))
        self.assertEqual((lb["top"], lb["total"]), ([], 0))

    def test_guest_tidak_punya_peringkat_dan_email_tidak_bocor(self):
        lb = auth.leaderboard(None)
        self.assertIsNone(lb["me"])
        self.assertNotIn("@", json.dumps(lb))

    def test_poin_tidak_valid_ditolak(self):
        for bad in (0, -5, 101, True, "10", None):
            self.assertIsNone(auth.add_points(self.uid("Ani"), bad))
        self.assertEqual(auth.leaderboard(self.uid("Ani"))["me"]["points"], 0)


class ApiCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["DB_PATH"] = os.path.join(self.tmp.name, "t.db")
        os.environ["EMAIL_VERIFY"] = "off"
        auth.init_db()
        self.user, self.token = make_user("Ani", "ani@x.co")
        self.srv = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.port = self.srv.server_address[1]

    def tearDown(self):
        self.srv.shutdown(); self.srv.server_close()
        auth.deliver = _REAL_DELIVER
        os.environ.pop("EMAIL_VERIFY", None)
        self.tmp.cleanup()

    def call(self, method, path, body=None, login=True):
        c = http.client.HTTPConnection("127.0.0.1", self.port)
        h = {"Content-Type": "application/json"}
        if login:
            h["Cookie"] = f"{server.COOKIE}={self.token}"
        c.request(method, path, json.dumps(body) if body is not None else None, h)
        r = c.getresponse()
        return json.loads(r.read())

    def soal_pilgan(self, level="hard"):
        for _ in range(30):
            qs = self.call("GET", f"/api/questions?topic=pecahan&count=20&difficulty={level}")["questions"]
            for q in qs:
                if q["type"] == "choice":
                    return q["id"], server.STORE[q["id"]]
        self.fail("tidak ada soal pilihan ganda")

    def test_jawaban_benar_menambah_poin_sekali(self):
        qid, q = self.soal_pilgan("hard")
        r = self.call("POST", "/api/check", {"id": qid, "answer": q["answer"]})
        self.assertEqual((r["correct"], r["points_gained"], r["points"]), (True, 20, 20))
        r = self.call("POST", "/api/check", {"id": qid, "answer": q["answer"]})   # dikirim ulang: tidak menambah lagi
        self.assertNotIn("points_gained", r)
        self.assertEqual(self.call("GET", "/api/leaderboard")["me"]["points"], 20)

    def test_pernah_salah_tidak_dapat_poin(self):
        qid, q = self.soal_pilgan("easy")
        salah = next(i for i in range(len(q["options"])) if i != q["answer"])
        self.assertFalse(self.call("POST", "/api/check", {"id": qid, "answer": salah})["correct"])
        r = self.call("POST", "/api/check", {"id": qid, "answer": q["answer"]})
        self.assertTrue(r["correct"])
        self.assertNotIn("points_gained", r)

    def test_guest_boleh_menjawab_tapi_tanpa_poin(self):
        qid, q = self.soal_pilgan("easy")
        r = self.call("POST", "/api/check", {"id": qid, "answer": q["answer"]}, login=False)
        self.assertTrue(r["correct"])
        self.assertNotIn("points_gained", r)
        self.assertEqual(self.call("GET", "/api/leaderboard", login=False)["me"], None)

    def test_level_menentukan_poin(self):
        for level, poin in (("easy", 10), ("normal", 15)):
            qid, q = self.soal_pilgan(level)
            r = self.call("POST", "/api/check", {"id": qid, "answer": q["answer"]})
            self.assertEqual(r["points_gained"], poin)


if __name__ == "__main__":
    unittest.main()
