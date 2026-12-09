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
    """Poin peringkat = total poin quest yang dilaporkan lewat /api/game (dengan batas naik per hari WIB)."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["DB_PATH"] = os.path.join(self.tmp.name, "t.db")
        os.environ["EMAIL_VERIFY"] = "off"
        auth.init_db()
        self.users = {n: make_user(n, f"{n.lower()}@x.co") for n in ("Raz", "Thera")}
        self.srv = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.port = self.srv.server_address[1]

    def tearDown(self):
        self.srv.shutdown(); self.srv.server_close()
        auth.deliver = _REAL_DELIVER
        os.environ.pop("EMAIL_VERIFY", None)
        self.tmp.cleanup()

    def call(self, method, path, body=None, who="Raz"):
        c = http.client.HTTPConnection("127.0.0.1", self.port)
        h = {"Content-Type": "application/json"}
        if who:
            h["Cookie"] = f"{server.COOKIE}={self.users[who][1]}"
        c.request(method, path, json.dumps(body) if body is not None else None, h)
        r = c.getresponse()
        return json.loads(r.read())

    def lapor(self, who, total, bulan="2026-12"):
        """Browser melaporkan total poin quest akun ini."""
        return self.call("POST", "/api/game", {"akun": self.users[who][0]["id"], "quests": json.dumps({"poin": {bulan: total}})}, who=who)

    def poin(self, who):
        return self.call("GET", "/api/leaderboard", who=who)["me"]["points"]

    def test_urutan_mengikuti_poin_quest(self):
        """Kasus nyata: Raz baru 1 quest (5 poin), Thera sudah 2 quest (15 poin) -> Thera juara 1."""
        self.lapor("Raz", 5)
        self.lapor("Thera", 15)
        top = self.call("GET", "/api/leaderboard")["top"]
        self.assertEqual([(r["name"], r["points"]) for r in top], [("Thera", 15), ("Raz", 5)])

    def test_jawaban_benar_tidak_menambah_poin_peringkat(self):
        for _ in range(30):
            qs = self.call("GET", "/api/questions?topic=pecahan&count=20&difficulty=easy")["questions"]
            q = next((x for x in qs if x["type"] == "choice"), None)
            if q:
                break
        r = self.call("POST", "/api/check", {"id": q["id"], "answer": server.STORE[q["id"]]["answer"]})
        self.assertTrue(r["correct"])
        self.assertNotIn("points_gained", r)
        self.assertEqual(self.poin("Raz"), 0)
        self.assertEqual(self.call("GET", "/api/leaderboard")["top"], [])

    def test_batas_naik_per_hari(self):
        self.lapor("Raz", 100)                       # satu hari tidak mungkin lebih dari 25 poin quest
        self.assertEqual(self.poin("Raz"), auth.QUEST_POIN_MAKS_HARI)
        self.lapor("Raz", 100)                       # dilaporkan lagi di hari yang sama: tidak bertambah
        self.assertEqual(self.poin("Raz"), auth.QUEST_POIN_MAKS_HARI)

    def test_hari_berikutnya_boleh_naik_lagi(self):
        class Besok:
            @staticmethod
            def now(tz=None):
                import datetime as d
                return d.datetime.now(tz) + d.timedelta(days=1)
        self.lapor("Raz", 100)
        asli = auth.datetime
        auth.datetime = Besok
        try:
            self.lapor("Raz", 100)
        finally:
            auth.datetime = asli
        self.assertEqual(self.poin("Raz"), 2 * auth.QUEST_POIN_MAKS_HARI)

    def test_poin_tidak_turun_dan_tidak_dihitung_dua_kali(self):
        self.lapor("Raz", 15)
        self.lapor("Raz", 0)                         # data quest di-reset / perangkat lama melapor total lebih kecil
        self.assertEqual(self.poin("Raz"), 15)
        self.lapor("Raz", 5)
        self.lapor("Raz", 15)                        # kembali ke 15: bukan poin baru
        self.assertEqual(self.poin("Raz"), 15)

    def test_total_dari_beberapa_bulan_dijumlah_dan_data_aneh_diabaikan(self):
        self.assertEqual(auth.quest_total(json.dumps({"poin": {"2026-11": 10, "2026-12": 5}})), 15)
        for aneh in (None, "bukan json", "[]", json.dumps({"poin": {"a": "x", "b": -5, "c": True, "d": 2.5}}), json.dumps({"poin": 7})):
            self.assertEqual(auth.quest_total(aneh), 0, aneh)


class MigrasiCase(unittest.TestCase):
    def test_poin_lama_diganti_total_poin_quest(self):
        import sqlite3
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "lama.db")
            os.environ["DB_PATH"] = path
            c = sqlite3.connect(path)
            c.executescript("""CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
                pw_hash TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
                google_sub TEXT, points INTEGER NOT NULL DEFAULT 0, points_at INTEGER NOT NULL DEFAULT 0, game TEXT);""")
            c.execute("INSERT INTO users(email,name,pw_hash,verified,created_at,points,game) VALUES('r@x.co','Raz','x',1,1,15,?)",
                      (json.dumps({"quests": json.dumps({"poin": {"2026-12": 5}})}),))
            c.execute("INSERT INTO users(email,name,pw_hash,verified,created_at,points) VALUES('t@x.co','Thera','x',1,1,40)")
            c.commit(); c.close()
            auth.init_db()
            with auth.db() as c:
                got = {r["name"]: r["points"] for r in c.execute("SELECT name, points FROM users")}
            self.assertEqual(got, {"Raz": 5, "Thera": 0})   # poin dari jawaban dihapus; yang dihitung hanya poin quest


if __name__ == "__main__":
    unittest.main()
