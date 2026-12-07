"""Test progres game (koin/streak/quest) per akun: python3 -m unittest -v test_game"""
import http.client
import json
import os
import tempfile
import threading
import unittest

import auth
import server

_REAL_DELIVER = auth.deliver


class GameCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["DB_PATH"] = os.path.join(self.tmp.name, "t.db")
        os.environ["EMAIL_VERIFY"] = "off"
        auth.deliver = lambda *a: None
        auth.init_db()
        self.tok = {}
        for n in ("Ani", "Budi"):
            self.tok[n] = auth.register(n, f"{n.lower()}@x.co", "rahasia123")["token"]
        self.srv = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.port = self.srv.server_address[1]

    def tearDown(self):
        self.srv.shutdown(); self.srv.server_close()
        auth.deliver = _REAL_DELIVER
        os.environ.pop("EMAIL_VERIFY", None)
        self.tmp.cleanup()

    def call(self, method, path, body=None, who="Ani"):
        c = http.client.HTTPConnection("127.0.0.1", self.port)
        h = {"Content-Type": "application/json"}
        if who:
            h["Cookie"] = f"{server.COOKIE}={self.tok[who]}"
        c.request(method, path, json.dumps(body) if body is not None else None, h)
        r = c.getresponse()
        return r.status, json.loads(r.read())

    def test_akun_baru_belum_punya_data(self):
        self.assertEqual(self.call("GET", "/api/game"), (200, {"data": None}))

    def test_simpan_dan_baca_per_akun(self):
        st, _ = self.call("POST", "/api/game", {"akun": 1, "rewards": '{"koin":12}', "quests": '{"hari":{}}'}, who="Ani")
        self.assertEqual(st, 200)
        self.assertEqual(self.call("GET", "/api/game", who="Ani")[1]["data"]["rewards"], '{"koin":12}')
        self.assertIsNone(self.call("GET", "/api/game", who="Budi")[1]["data"])   # Budi tetap mulai dari 0

    def test_data_akun_lain_tidak_boleh_masuk(self):
        """Browser masih ingat akun lama (id 1) padahal sesi sudah akun Budi (id 2): ditolak, data Budi tetap bersih."""
        st, _ = self.call("POST", "/api/game", {"akun": 1, "rewards": '{"koin":40}'}, who="Budi")
        self.assertEqual(st, 409)
        self.assertIsNone(self.call("GET", "/api/game", who="Budi")[1]["data"])
        self.assertEqual(self.call("POST", "/api/game", {"rewards": "{}"}, who="Budi")[0], 409)   # tanpa penanda akun juga ditolak

    def test_harus_login(self):
        self.assertEqual(self.call("GET", "/api/game", who=None)[0], 401)
        self.assertEqual(self.call("POST", "/api/game", {"akun": 1, "rewards": "{}"}, who=None)[0], 401)

    def test_data_tidak_valid_ditolak(self):
        for bad in ({"akun": 1, "rewards": 5}, {"akun": 1, "rewards": "bukan json"}, {"akun": 1, "rewards": "[1]"},
                    {"akun": 1, "quests": "x" * 130_000}):
            self.assertEqual(self.call("POST", "/api/game", bad)[0], 400, bad)
        self.assertIsNone(self.call("GET", "/api/game")[1]["data"])

    def test_kunci_asing_dibuang(self):
        self.call("POST", "/api/game", {"akun": 1, "rewards": "{}", "points": "999999", "x": "y"})
        self.assertEqual(set(self.call("GET", "/api/game")[1]["data"]), {"rewards"})


if __name__ == "__main__":
    unittest.main()
