"""Test akun: python3 -m unittest -v test_auth"""
import json
import os
import socketserver
import tempfile
import threading
import unittest

os.environ.setdefault("DB_PATH", os.path.join(tempfile.gettempdir(), "mq_test_import.db"))  # jangan sentuh data/ asli saat import
import auth


class AuthCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["DB_PATH"] = os.path.join(self.tmp.name, "t.db")
        os.environ.pop("SMTP_HOST", None)
        os.environ["EMAIL_VERIFY"] = "on"   # test lama menguji alur dengan verifikasi
        auth.rate_clear("login:ip:a@b.co")
        self.sent = []
        self._orig = auth.deliver
        auth.deliver = lambda email, purpose, code: self.sent.append((email, purpose, code))
        auth.CODE_COOLDOWN = 0
        auth.init_db()

    def tearDown(self):
        auth.deliver = self._orig
        os.environ.pop("EMAIL_VERIFY", None)
        auth.CODE_COOLDOWN = 60
        self.tmp.cleanup()

    def signup(self, email="a@b.co", pw="rahasia123"):
        auth.register("Budi", email, pw)
        return auth.verify_email(email, self.sent[-1][2])

    def test_register_verify_login(self):
        token = self.signup()
        user = auth.user_from_token(token)
        self.assertEqual((user["email"], user["name"]), ("a@b.co", "Budi"))
        auth.end_session(token)
        self.assertIsNone(auth.user_from_token(token))
        self.assertTrue(auth.user_from_token(auth.login("A@B.co ", "rahasia123", "ip")))

    def test_instant_signup_when_verification_off(self):
        os.environ["EMAIL_VERIFY"] = "off"
        try:
            token = auth.register("Budi", "a@b.co", "rahasia123")["token"]
            self.assertEqual(auth.user_from_token(token)["email"], "a@b.co")
            self.assertEqual(self.sent, [])   # tidak ada email/kode
            self.assertTrue(auth.login("a@b.co", "rahasia123", "ip"))
            self.assertFalse(auth.me_payload(auth.user_from_token(token))["email_verify"])
        finally:
            os.environ.pop("EMAIL_VERIFY")

    def test_unverified_cannot_login_or_use_session(self):
        auth.register("Budi", "a@b.co", "rahasia123")
        with self.assertRaises(auth.AuthError) as cm:
            auth.login("a@b.co", "rahasia123", "ip")
        self.assertEqual(cm.exception.status, 403)
        self.assertTrue(cm.exception.extra["needs_verify"])

    def test_wrong_password_and_unknown_email_same_message(self):
        self.signup()
        msgs = set()
        for email, pw in (("a@b.co", "salahsalah"), ("x@y.co", "rahasia123")):
            with self.assertRaises(auth.AuthError) as cm:
                auth.login(email, pw, "ip")
            msgs.add((cm.exception.status, cm.exception.message))
        self.assertEqual(len(msgs), 1)

    def test_login_rate_limit(self):
        self.signup()
        for _ in range(8):
            with self.assertRaises(auth.AuthError):
                auth.login("a@b.co", "salahsalah", "ip")
        with self.assertRaises(auth.AuthError) as cm:
            auth.login("a@b.co", "rahasia123", "ip")   # benar pun ditolak saat diblokir
        self.assertEqual(cm.exception.status, 429)

    def test_code_limits(self):
        auth.register("Budi", "a@b.co", "rahasia123")
        real = self.sent[-1][2]
        wrong = "000000" if real != "000000" else "111111"
        for _ in range(auth.CODE_MAX_TRIES):
            with self.assertRaises(auth.AuthError):
                auth.verify_email("a@b.co", wrong)
        with self.assertRaises(auth.AuthError):
            auth.verify_email("a@b.co", real)   # sudah terlalu banyak salah: kode lama tidak berlaku

    def test_duplicate_email_and_validation(self):
        self.signup()
        with self.assertRaises(auth.AuthError) as cm:
            auth.register("Lain", "a@b.co", "rahasia123")
        self.assertEqual(cm.exception.status, 409)
        for email, pw in (("bukan-email", "rahasia123"), ("c@d.co", "pendek")):
            with self.assertRaises(auth.AuthError):
                auth.register("X", email, pw)

    def test_reset_password_ends_old_sessions(self):
        old = self.signup()
        auth.forgot_password("a@b.co", "ip")
        self.assertEqual(self.sent[-1][1], "reset")
        new = auth.reset_password("a@b.co", self.sent[-1][2], "passwordbaru1")
        self.assertIsNone(auth.user_from_token(old))
        self.assertTrue(auth.user_from_token(new))
        auth.login("a@b.co", "passwordbaru1", "ip")

    def test_forgot_unknown_email_sends_nothing(self):
        auth.forgot_password("tidak@ada.co", "ip")
        self.assertEqual(self.sent, [])

    def test_data_isolated_per_account(self):
        u1 = auth.user_from_token(self.signup("a@b.co"))
        u2 = auth.user_from_token(self.signup("c@d.co"))
        auth.add_progress(u1["id"], ["bb-materi", "bb-tambah"])
        auth.add_progress(u1["id"], ["bb-tambah"])   # duplikat diabaikan
        auth.add_history(u1["id"], "Pecahan", "normal", "practice", 7, 10)
        self.assertEqual(sorted(auth.get_progress(u1["id"])), ["bb-materi", "bb-tambah"])
        self.assertEqual(auth.get_progress(u2["id"]), [])
        me = auth.me_payload(u1)
        self.assertEqual(me["stats"], {"sessions": 1, "correct": 7, "total": 10})
        self.assertEqual(auth.me_payload(u2)["stats"]["sessions"], 0)
        auth.reset_progress(u1["id"])
        self.assertEqual(auth.get_progress(u1["id"]), [])

    def test_reset_data_also_clears_game_and_points(self):
        u = auth.user_from_token(self.signup())
        other = auth.user_from_token(self.signup("c@d.co"))
        quests = json.dumps({"poin": {"2026-12": 20}})
        for who in (u, other):
            auth.add_progress(who["id"], ["bb-materi"])
            auth.add_history(who["id"], "Pecahan", "normal", "practice", 7, 10)
            auth.set_game(who["id"], {"rewards": json.dumps({"koin": 50}), "quests": quests})
        self.assertEqual(auth.me_payload(u)["user"]["points"], 20)
        auth.reset_data(u["id"])
        self.assertEqual(auth.get_progress(u["id"]), [])
        self.assertEqual(auth.me_payload(u)["stats"]["sessions"], 0)
        self.assertIsNone(auth.get_game(u["id"]))                  # koin, streak, quest kembali ke 0
        self.assertEqual(auth.me_payload(u)["user"]["points"], 0)  # poin peringkat ikut 0
        # setelah reset, poin quest bisa dikumpulkan lagi dari awal
        auth.set_game(u["id"], {"quests": json.dumps({"poin": {"2026-12": 5}})})
        self.assertEqual(auth.me_payload(u)["user"]["points"], 5)
        # akun lain tidak tersentuh
        self.assertIsNotNone(auth.get_game(other["id"]))
        self.assertEqual(auth.me_payload(other)["user"]["points"], 20)

    def test_bad_progress_and_history_rejected(self):
        u = auth.user_from_token(self.signup())
        for bad in ("x", ["../etc"], ["A"], [1], ["a"] * 301):
            with self.assertRaises(auth.AuthError):
                auth.add_progress(u["id"], bad)
        for args in (("T", None, "practice", 11, 10), ("T", None, "hack", 1, 2), ("", None, "map", 1, 2), ("T", "x", "map", 1, 2), ("T", None, "map", True, 2)):
            with self.assertRaises(auth.AuthError):
                auth.add_history(u["id"], *args)


class GoogleCase(unittest.TestCase):
    CID = "abc123.apps.googleusercontent.com"
    TOKEN = "x" * 40

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["DB_PATH"] = os.path.join(self.tmp.name, "g.db")
        os.environ["GOOGLE_CLIENT_ID"] = self.CID
        os.environ["EMAIL_VERIFY"] = "on"
        auth.init_db()
        self.claims = {"aud": self.CID, "iss": "https://accounts.google.com", "exp": str(int(__import__("time").time()) + 600),
                       "email": "Sari@Gmail.com", "email_verified": "true", "sub": "1001", "name": "Sari Dewi"}
        self._orig = auth._fetch_tokeninfo
        self._deliver = auth.deliver
        auth._fetch_tokeninfo = lambda t: dict(self.claims)
        auth.rate_clear("google:ip")

    def tearDown(self):
        auth._fetch_tokeninfo = self._orig
        auth.deliver = self._deliver
        os.environ.pop("GOOGLE_CLIENT_ID", None)
        os.environ.pop("EMAIL_VERIFY", None)
        self.tmp.cleanup()

    def test_creates_account_and_logs_in(self):
        token = auth.login_google(self.TOKEN, "ip")
        user = auth.user_from_token(token)
        self.assertEqual((user["email"], user["name"]), ("sari@gmail.com", "Sari Dewi"))
        token2 = auth.login_google(self.TOKEN, "ip")   # login kedua: akun yang sama, tidak dobel
        self.assertEqual(auth.user_from_token(token2)["id"], user["id"])
        with auth.db() as c:
            self.assertEqual(c.execute("SELECT COUNT(*) n FROM users").fetchone()["n"], 1)

    def test_google_account_cannot_login_with_password(self):
        auth.login_google(self.TOKEN, "ip")
        for pw in ("", "google$", "rahasia123"):
            with self.assertRaises(auth.AuthError):
                auth.login("sari@gmail.com", pw, "ip2")

    def test_links_existing_verified_password_account(self):
        os.environ["EMAIL_VERIFY"] = "off"
        uid = auth.user_from_token(auth.register("Sari", "sari@gmail.com", "rahasia123")["token"])["id"]
        self.assertEqual(auth.user_from_token(auth.login_google(self.TOKEN, "ip"))["id"], uid)
        self.assertTrue(auth.login("sari@gmail.com", "rahasia123", "ip"))   # password lama tetap jalan

    def test_pending_unverified_signup_loses_attacker_password(self):
        auth.deliver = lambda *a: None
        auth.register("Penyerang", "sari@gmail.com", "passwordpenyerang")   # belum verifikasi
        token = auth.login_google(self.TOKEN, "ip")
        self.assertTrue(auth.user_from_token(token))
        with self.assertRaises(auth.AuthError):
            auth.login("sari@gmail.com", "passwordpenyerang", "ip3")

    def test_rejects_bad_tokens(self):
        bad = [
            {"aud": "orang-lain.apps.googleusercontent.com"},
            {"iss": "https://evil.example"},
            {"exp": "1"},
            {"email_verified": "false"},
            {"sub": ""},
            {"email": "bukan-email"},
        ]
        for patch in bad:
            self.claims = {**self.claims, **patch}
            with self.assertRaises(auth.AuthError, msg=str(patch)):
                auth.login_google(self.TOKEN, "ip")
            self.claims = {"aud": self.CID, "iss": "accounts.google.com", "exp": str(int(__import__("time").time()) + 600),
                           "email": "sari@gmail.com", "email_verified": "true", "sub": "1001", "name": "Sari"}
        for credential in ("", None, "pendek", "x" * 40 + " ; drop", 123):
            with self.assertRaises(auth.AuthError):
                auth.login_google(credential, "ip")

    def test_disabled_without_client_id(self):
        os.environ.pop("GOOGLE_CLIENT_ID")
        with self.assertRaises(auth.AuthError) as cm:
            auth.login_google(self.TOKEN, "ip")
        self.assertEqual(cm.exception.status, 503)
        self.assertEqual(auth.me_payload({"id": 1, "name": "x", "email": "x@y.co"})["google_client_id"], "")

    def test_other_google_user_same_email_rejected(self):
        auth.login_google(self.TOKEN, "ip")
        self.claims["sub"] = "2002"
        with self.assertRaises(auth.AuthError) as cm:
            auth.login_google(self.TOKEN, "ip")
        self.assertEqual(cm.exception.status, 409)

    def test_old_database_gets_google_column(self):
        import sqlite3
        path = os.path.join(self.tmp.name, "lama.db")
        con = sqlite3.connect(path)
        con.execute("CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, pw_hash TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)")
        con.execute("INSERT INTO users(email,name,pw_hash,verified,created_at) VALUES('a@b.co','A','x',1,1)")
        con.commit(); con.close()
        os.environ["DB_PATH"] = path
        auth.init_db()
        with auth.db() as c:
            self.assertIn("google_sub", {r["name"] for r in c.execute("PRAGMA table_info(users)")})
            self.assertEqual(c.execute("SELECT COUNT(*) n FROM users").fetchone()["n"], 1)


class CookieCase(unittest.TestCase):
    def test_session_survives_google_g_state_cookie(self):
        import server
        hdr = 'g_state={"i_l":0,"i_ll":1796486000000,"i_b":"x y"}; mq_session=TOK_en-1; lain=1'
        self.assertEqual(server.session_from_cookie_header(hdr), "TOK_en-1")
        self.assertEqual(server.session_from_cookie_header("mq_session=abc"), "abc")
        for bad in ("", None, "g_state={}", "mq_session=", "xmq_session=a"):
            self.assertIsNone(server.session_from_cookie_header(bad))


class FakeSMTP(socketserver.StreamRequestHandler):
    """SMTP minimal untuk menguji jalur kirim email sungguhan (tanpa login/TLS)."""
    def handle(self):
        w = lambda s: self.wfile.write((s + "\r\n").encode())
        w("220 fake ESMTP")
        data, in_data = [], False
        for raw in self.rfile:
            line = raw.decode().rstrip("\r\n")
            if in_data:
                if line == ".":
                    in_data = False
                    self.server.messages.append("\n".join(data))
                    w("250 OK")
                else:
                    data.append(line)
                continue
            cmd = line.upper()
            if cmd.startswith("EHLO") or cmd.startswith("HELO"):
                w("250 fake")
            elif cmd.startswith("DATA"):
                in_data = True
                w("354 go")
            elif cmd.startswith("QUIT"):
                w("221 bye")
                return
            else:
                w("250 OK")


class SmtpCase(unittest.TestCase):
    def test_real_smtp_path_sends_code_email(self):
        srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), FakeSMTP)
        srv.daemon_threads = True
        srv.messages = []
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        env = {"SMTP_HOST": "127.0.0.1", "SMTP_PORT": str(srv.server_address[1]), "SMTP_SECURITY": "none",
               "SMTP_FROM": "noreply@contoh.id"}
        os.environ.update(env)
        try:
            auth.deliver("murid@contoh.id", "verify", "123456")
        finally:
            for k in env:
                os.environ.pop(k)
            srv.shutdown()
            srv.server_close()
        self.assertEqual(len(srv.messages), 1)
        msg = srv.messages[0]
        self.assertIn("To: murid@contoh.id", msg)
        self.assertIn("From: Latihan Matematika <noreply@contoh.id>", msg)
        self.assertIn("123456", msg)

    def test_smtp_failure_reports_error(self):
        os.environ.update({"SMTP_HOST": "127.0.0.1", "SMTP_PORT": "1", "SMTP_SECURITY": "none"})
        try:
            with self.assertRaises(auth.AuthError) as cm:
                auth.deliver("murid@contoh.id", "verify", "123456")
        finally:
            os.environ.pop("SMTP_HOST"); os.environ.pop("SMTP_PORT"); os.environ.pop("SMTP_SECURITY")
        self.assertEqual(cm.exception.status, 503)


if __name__ == "__main__":
    unittest.main()
