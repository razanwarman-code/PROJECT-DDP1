"""Server web sederhana (pustaka standar Python, tanpa install apa pun).

    python3 server.py            -> buka http://127.0.0.1:8000

API:
    GET  /api/topics
    GET  /api/questions?topic=pecahan&count=10&difficulty=normal
         count 1-100 (bilangan bulat), difficulty easy | normal | hard (kosong: naik bertahap 1 -> 3)
         nilai di luar aturan -> 400
    GET  /api/minigame?topic=pecahan&count=10   soal pilihan ganda untuk mini-game (minigame_soal.py)
    GET  /api/leaderboard                               -> peringkat akun terdaftar (poin terbanyak di atas, permanen)
    POST /api/check   {"id": "...", "answer": "1/2"}   (pilihan ganda: answer = nomor opsi)
    POST /api/reveal  {"id": "..."}   waktu habis: kirim kunci jawaban, soal ditutup

Akun (lihat auth.py), semua POST berbody JSON:
    GET  /api/me                                        -> {"user": null} atau data akun + progres + statistik
    POST /api/auth/register {name, email, password}     -> kirim kode verifikasi ke email
    POST /api/auth/verify   {email, code}               -> verifikasi + login
    POST /api/auth/resend   {email}                     -> kirim ulang kode verifikasi
    POST /api/auth/login    {email, password}
    POST /api/auth/google   {credential}                -> login/daftar dengan Google (butuh GOOGLE_CLIENT_ID)
    POST /api/auth/logout
    POST /api/auth/forgot   {email}                     -> kirim kode reset password
    POST /api/auth/reset    {email, code, password}
    GET  /api/game  /  POST /api/game {rewards, quests}  -> progres koin, streak, quest milik akun (per akun, lintas perangkat)
    POST /api/progress      {done: ["id", ...]}         -> simpan langkah Map Belajar yang selesai
    POST /api/progress/reset
    POST /api/history       {topic, difficulty, mode, correct, total}
    POST /api/data/reset                                -> hapus progres + riwayat akun ("Hapus data")

Kunci jawaban disimpan di server (memori), tidak pernah dikirim ke browser
sebelum siswa menjawab.
"""
import json
import os
import random
import re
import secrets
import threading
from collections import OrderedDict
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import auth
import generator
import minigame_soal  # soal pilihan ganda untuk mini-game

STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
STORE = OrderedDict()  # id soal -> soal lengkap (dengan kunci jawaban)
LOCK = threading.Lock()
BUILD = "login-google v3 (cookie g_state diperbaiki)"
COOKIE = "mq_session"
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "") == "1"   # set 1 kalau situs dilayani lewat HTTPS
ACCOUNT_POSTS = ("/api/auth/", "/api/progress", "/api/history", "/api/data/", "/api/game")
MAX_STORE = 10000  # sesi 100 soal memakai 100 slot, jadi cukup untuk ~100 sesi sekaligus


def remember(q):
    qid = secrets.token_hex(8)
    with LOCK:
        STORE[qid] = q
        while len(STORE) > MAX_STORE:
            STORE.popitem(last=False)
    return qid


def session_from_cookie_header(header):
    """Ambil nilai cookie sesi dari header Cookie. Dibaca manual karena SimpleCookie berhenti di cookie aneh
    (mis. g_state={"i_l":0} dari Google Sign-In) sehingga cookie sesi sesudahnya hilang."""
    for part in (header or "").split(";"):
        name, sep, value = part.strip().partition("=")
        if sep and name == COOKIE and value:
            return value.strip('"')
    return None


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=STATIC_DIR, **kwargs)

    def end_headers(self):
        # File statis selalu diperiksa ulang ke server, supaya setelah update browser tidak memakai versi lama dari cache
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _json(self, data, status=200, cookie=None):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        self.wfile.write(body)

    # ---- akun ----
    def _token(self):
        return session_from_cookie_header(self.headers.get("Cookie", ""))

    @staticmethod
    def _session_cookie(token, max_age=auth.SESSION_TTL):
        c = f"{COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}"
        return c + "; Secure" if COOKIE_SECURE else c

    def _login_reply(self, token):
        user = auth.user_from_token(token)
        return self._json(auth.me_payload(user), cookie=self._session_cookie(token))

    def _same_origin(self):
        origin = self.headers.get("Origin")
        return not origin or urlparse(origin).netloc == self.headers.get("Host")

    def _account_post(self, path):
        if not self._same_origin() or "application/json" not in self.headers.get("Content-Type", ""):
            return self._json({"error": "Permintaan ditolak."}, 403)
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 <= length <= (300_000 if path == "/api/game" else 20_000):
                raise ValueError
            body = json.loads(self.rfile.read(length) or b"{}")
            if not isinstance(body, dict):
                raise ValueError
        except (ValueError, TypeError):
            return self._json({"error": "Permintaan tidak valid"}, 400)
        ip = self.client_address[0]
        try:
            if path == "/api/auth/register":
                r = auth.register(body.get("name"), body.get("email"), body.get("password"))
                if "token" in r:   # verifikasi email dimatikan: langsung login
                    return self._login_reply(r["token"])
                return self._json(r)
            if path == "/api/auth/verify":
                return self._login_reply(auth.verify_email(body.get("email"), body.get("code")))
            if path == "/api/auth/resend":
                return self._json(auth.resend_code(body.get("email"), "verify"))
            if path == "/api/auth/login":
                return self._login_reply(auth.login(body.get("email"), body.get("password"), ip))
            if path == "/api/auth/forgot":
                return self._json(auth.forgot_password(body.get("email"), ip))
            if path == "/api/auth/reset":
                return self._login_reply(auth.reset_password(body.get("email"), body.get("code"), body.get("password")))
            if path == "/api/auth/google":
                return self._login_reply(auth.login_google(body.get("credential"), ip))
            if path == "/api/auth/logout":
                auth.end_session(self._token())
                return self._json({"ok": True}, cookie=self._session_cookie("", 0))

            user = auth.user_from_token(self._token())   # sisanya wajib login
            if not user:
                tok = self._token()
                why = ("browser TIDAK mengirim cookie mq_session" if not tok
                       else "cookie mq_session ada tapi tidak dikenal/kedaluwarsa di database " + auth.db_path())
                print(f"[401] {path}: {why}", flush=True)
                return self._json({"error": "Silakan login dulu."}, 401)
            if path == "/api/progress":
                return self._json({"progress": auth.add_progress(user["id"], body.get("done"))})
            if path == "/api/game":
                if body.get("akun") != user["id"]:   # data milik akun lain (sesi sudah berganti): jangan disimpan
                    return self._json({"error": "Akun tidak cocok."}, 409)
                auth.set_game(user["id"], body)
                return self._json({"ok": True})
            if path == "/api/progress/reset":
                auth.reset_progress(user["id"])
                return self._json({"progress": []})
            if path == "/api/data/reset":
                auth.reset_data(user["id"])
                return self._json(auth.me_payload(user))
            if path == "/api/history":
                auth.add_history(user["id"], body.get("topic"), body.get("difficulty"), body.get("mode"),
                                 body.get("correct"), body.get("total"))
                return self._json({"ok": True})
        except auth.AuthError as e:
            return self._json({"error": e.message, **e.extra}, e.status)
        return self._json({"error": "Tidak ditemukan"}, 404)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/api/topics":
            return self._json({"topics": generator.list_topics()})

        if url.path == "/api/game":   # koin/streak/quest milik akun yang login
            user = auth.user_from_token(self._token())
            if not user:
                return self._json({"error": "Silakan login dulu."}, 401)
            return self._json({"data": auth.get_game(user["id"])})

        if url.path == "/api/leaderboard":
            user = auth.user_from_token(self._token())
            return self._json(auth.leaderboard(user["id"] if user else None))

        if url.path == "/api/minigame":
            return self._json(*minigame_soal.api_minigame(parse_qs(url.query), remember))

        if url.path == "/api/me":
            user = auth.user_from_token(self._token())
            return self._json(auth.me_payload(user) if user else {"user": None, "email_verify": auth.verify_required(),
                                                                "google_client_id": auth.google_client_id()})

        if url.path == "/api/questions":
            params = parse_qs(url.query)
            topic = params.get("topic", [""])[0]
            if topic not in generator.TOPICS:
                return self._json({"error": "Topik tidak ditemukan"}, 404)
            raw_count = params.get("count", ["10"])[0].strip()
            if not re.fullmatch(r"[0-9]{1,3}", raw_count) or not 1 <= int(raw_count) <= generator.MAX_COUNT:
                return self._json({"error": f"Jumlah soal harus bilangan bulat 1-{generator.MAX_COUNT}."}, 400)
            count = int(raw_count)
            difficulty = params.get("difficulty", [None])[0]   # kosong = naik bertahap (Map Belajar)
            if difficulty is not None and difficulty not in generator.DIFFICULTY:
                return self._json({"error": "Tingkat kesulitan harus easy, normal, atau hard."}, 400)
            questions = generator.generate_set(topic, count, random.Random(), difficulty=difficulty)
            return self._json({
                "topic": topic,
                "questions": [generator.public_view(q, remember(q)) for q in questions],
            })

        return super().do_GET()  # file statis (index.html, style.css, app.js)

    def do_POST(self):
        path = urlparse(self.path).path
        if path.startswith(ACCOUNT_POSTS):
            return self._account_post(path)
        if path not in ("/api/check", "/api/reveal"):
            return self._json({"error": "Tidak ditemukan"}, 404)
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 10_000:
                raise ValueError
            payload = json.loads(self.rfile.read(length))
            qid = payload["id"]
            answer = None if path == "/api/reveal" else payload["answer"]
        except (ValueError, KeyError, TypeError):
            return self._json({"error": "Permintaan tidak valid"}, 400)

        with LOCK:
            q = STORE.get(qid)
        if q is None:
            return self._json({"error": "Soal sudah kedaluwarsa, muat ulang halaman."}, 404)

        # Waktu habis: tampilkan kunci jawaban & tutup soal (tidak bisa dijawab lagi)
        if path == "/api/reveal":
            with LOCK:
                q["closed"] = True
            resp = {"answer_text": q["answer_text"], "steps": q["steps"]}
            if q["type"] == "choice":
                resp["correct_index"] = q["answer"]
            return self._json(resp)

        if q.get("closed"):
            return self._json({"error": "Waktu untuk soal ini sudah habis."}, 409)

        status = generator.check_answer(q, answer)
        resp = {"status": status, "correct": status == "correct"}
        # Poin leaderboard: hanya akun login, tiap soal cuma sekali, dan hanya kalau jawaban pertamanya benar
        # (soal yang pernah dijawab salah tidak memberi poin, supaya pilihan ganda tidak bisa ditebak satu per satu).
        if status == "wrong":
            with LOCK:
                q["failed"] = True
        if status == "correct" and not q.get("failed"):
            user = auth.user_from_token(session_from_cookie_header(self.headers.get("Cookie", "")))
            with LOCK:
                first = not q.get("scored")
                q["scored"] = True
            if user and first:
                gain = auth.POINTS_BY_LEVEL.get(q.get("level"), 10)
                resp["points_gained"] = gain
                resp["points"] = auth.add_points(user["id"], gain)
        if status in ("correct", "wrong"):
            resp["answer_text"] = q["answer_text"]
            resp["steps"] = q["steps"]
            if q["type"] == "choice":
                resp["correct_index"] = q["answer"]  # supaya browser bisa menandai opsi yang benar
        return self._json(resp)


def main():
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    server = ThreadingHTTPServer((host, port), Handler)
    shown = "localhost" if host in ("127.0.0.1", "::1") else host   # "localhost" = alamat yang didaftarkan di Google
    print(f"Server jalan di http://{shown}:{port}  (Ctrl+C untuk berhenti)")
    if auth.google_client_id() and shown == "localhost" and port != 8000:
        print(f"PERHATIAN: Login Google hanya terdaftar untuk http://localhost:8000, bukan port {port}.")
    print(f"Versi: {BUILD}")
    print("Login Google: " + ("aktif" if auth.google_client_id() else "belum disetel (isi GOOGLE_CLIENT_ID di .env)"))
    if auth.smtp_configured():
        print(f"Email: SMTP aktif ({os.environ['SMTP_HOST']}) - kode verifikasi dikirim ke email asli.")
    else:
        mode = "wajib" if auth.verify_required() else "TIDAK diwajibkan (daftar langsung jadi)"
        print(f"Email: SMTP belum disetel. Verifikasi email {mode}. Lihat README untuk mengaktifkan email asli.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nBerhenti.")


if __name__ == "__main__":
    main()
