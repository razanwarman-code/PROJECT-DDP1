"""Akun pengguna: SQLite + hash password (scrypt) + sesi cookie + kode verifikasi lewat email (SMTP)
+ Login dengan Google (opsional, aktif kalau GOOGLE_CLIENT_ID diisi).

Hanya memakai pustaka standar Python.

Email asli dikirim lewat SMTP kalau SMTP_HOST diisi (lihat .env.example).
Kalau tidak diisi, server jalan dalam "mode dev": kode dicetak di terminal server, tidak ada email terkirim.
"""
import hashlib
import hmac
import json
import os
import re
import secrets
import smtplib
import sqlite3
import ssl
import threading
import time
from datetime import datetime, timedelta, timezone
import urllib.error
import urllib.parse
import urllib.request
from contextlib import contextmanager
from email.message import EmailMessage
from email.utils import formataddr

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# ---------------------------------------------------------------- konfigurasi


def load_dotenv(path=None):
    """Baca file .env sederhana (KEY=VALUE). Variabel yang sudah ada di environment tidak ditimpa."""
    path = path or os.path.join(BASE_DIR, ".env")
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, _, value = line.partition("=")
                value = value.strip()
                if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
                    value = value[1:-1]
                os.environ.setdefault(key.strip(), value)
    except OSError:
        pass


load_dotenv()

CODE_TTL = 15 * 60            # kode verifikasi berlaku 15 menit
CODE_COOLDOWN = 60            # jeda minimal kirim ulang kode (detik)
CODE_MAX_TRIES = 5            # salah memasukkan kode 5x -> kode dibatalkan
SESSION_TTL = 30 * 24 * 3600  # login bertahan 30 hari
MIN_PASSWORD, MAX_PASSWORD = 8, 128
MAX_HISTORY = 200
EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")
ID_RE = re.compile(r"^[a-z0-9-]{1,40}$")


def db_path():
    return os.environ.get("DB_PATH") or os.path.join(BASE_DIR, "data", "app.db")


def smtp_configured():
    return bool(os.environ.get("SMTP_HOST"))


def google_client_id():
    """Client ID OAuth Google (publik). Kosong = tombol "Masuk dengan Google" tidak ditampilkan."""
    return (os.environ.get("GOOGLE_CLIENT_ID") or "").strip()


def verify_required():
    """Wajib verifikasi email? EMAIL_VERIFY=on/off; kosong (auto) = wajib hanya kalau SMTP sudah disetel."""
    v = os.environ.get("EMAIL_VERIFY", "auto").strip().lower()
    if v in ("on", "1", "true", "yes"):
        return True
    if v in ("off", "0", "false", "no"):
        return False
    return smtp_configured()


class AuthError(Exception):
    def __init__(self, message, status=400, **extra):
        super().__init__(message)
        self.message, self.status, self.extra = message, status, extra


# ---------------------------------------------------------------- database
SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  pw_hash TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS codes (
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  salt TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  sent_at INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (email, purpose)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  done_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, node_id)
);
CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  difficulty TEXT,
  mode TEXT NOT NULL,
  correct INTEGER NOT NULL,
  total INTEGER NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS history_user ON history(user_id, id);
"""

GOOGLE_PW = "google$"   # pengganti pw_hash untuk akun yang dibuat lewat Google (bukan format scrypt: tak bisa dipakai login password)


@contextmanager
def db():
    path = db_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    conn = sqlite3.connect(path, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    finally:
        conn.close()


_INIT_DONE = set()
_INIT_LOCK = threading.Lock()


def init_db():
    path = db_path()
    with _INIT_LOCK:
        if path in _INIT_DONE:
            return
        with db() as c:
            c.executescript(SCHEMA)
            cols = {r["name"] for r in c.execute("PRAGMA table_info(users)")}
            if "google_sub" not in cols:   # database lama (sebelum Login Google): tambah kolomnya
                c.execute("ALTER TABLE users ADD COLUMN google_sub TEXT")
            if "points" not in cols:       # leaderboard: poin permanen per akun
                c.execute("ALTER TABLE users ADD COLUMN points INTEGER NOT NULL DEFAULT 0")
            if "points_at" not in cols:    # kapan poin terakhir bertambah (penentu urutan kalau poin sama)
                c.execute("ALTER TABLE users ADD COLUMN points_at INTEGER NOT NULL DEFAULT 0")
            if "game" not in cols:         # progres koin/streak/quest per akun (JSON; dikirim browser, dipakai lintas perangkat)
                c.execute("ALTER TABLE users ADD COLUMN game TEXT")
            if "pts_seen" not in cols:     # poin peringkat = total poin quest; kolom ini mencatat total quest yang sudah dihitung
                c.execute("ALTER TABLE users ADD COLUMN pts_seen INTEGER NOT NULL DEFAULT 0")
                c.execute("ALTER TABLE users ADD COLUMN pts_day TEXT")
                c.execute("ALTER TABLE users ADD COLUMN pts_today INTEGER NOT NULL DEFAULT 0")
                # migrasi: poin lama (dari jawaban) diganti total poin quest akun masing-masing
                for r in c.execute("SELECT id, game FROM users WHERE game IS NOT NULL").fetchall():
                    try:
                        total = quest_total(json.loads(r["game"]).get("quests"))
                    except (ValueError, AttributeError):
                        total = 0
                    c.execute("UPDATE users SET points=?, pts_seen=?, points_at=? WHERE id=?",
                              (total, total, int(time.time()) if total else 0, r["id"]))
                c.execute("UPDATE users SET points=0, pts_seen=0, points_at=0 WHERE game IS NULL")
            c.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_google ON users(google_sub) WHERE google_sub IS NOT NULL")
        _INIT_DONE.add(path)


# ---------------------------------------------------------------- password & rate limit
def hash_password(password):
    salt = os.urandom(16)
    h = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2 ** 14, r=8, p=1, dklen=32)
    return f"scrypt${salt.hex()}${h.hex()}"


def verify_password(password, stored):
    try:
        scheme, salt, expected = stored.split("$")
        if scheme != "scrypt":
            return False
        h = hashlib.scrypt(password.encode("utf-8"), salt=bytes.fromhex(salt), n=2 ** 14, r=8, p=1, dklen=32)
        return hmac.compare_digest(h.hex(), expected)
    except (ValueError, TypeError):
        return False


DUMMY_HASH = hash_password("password-palsu")  # supaya waktu login email tak dikenal ~ sama dengan email dikenal

_RATE = {}
_RATE_LOCK = threading.Lock()


def _recent(key, window):
    now = time.time()
    items = [t for t in _RATE.get(key, []) if now - t < window]
    if items:
        _RATE[key] = items
    else:
        _RATE.pop(key, None)
    return items


def rate_blocked(key, limit, window):
    with _RATE_LOCK:
        return len(_recent(key, window)) >= limit


def rate_add(key, window=3600):
    with _RATE_LOCK:
        if len(_RATE) > 20000:   # cegah memori membengkak
            for k in list(_RATE):
                _recent(k, window)
        _RATE.setdefault(key, []).append(time.time())


def rate_clear(key):
    with _RATE_LOCK:
        _RATE.pop(key, None)


# ---------------------------------------------------------------- validasi
def clean_email(raw):
    email = str(raw or "").strip().lower()
    if len(email) > 254 or not EMAIL_RE.match(email):
        raise AuthError("Format email tidak valid.")
    return email


def clean_password(raw):
    pw = str(raw or "")
    if not MIN_PASSWORD <= len(pw) <= MAX_PASSWORD:
        raise AuthError(f"Password harus {MIN_PASSWORD}-{MAX_PASSWORD} karakter.")
    return pw


def clean_name(raw, email):
    name = " ".join(str(raw or "").split())[:40]
    return name or email.split("@")[0][:40]


# ---------------------------------------------------------------- email
def deliver(email, purpose, code):
    """Kirim kode lewat SMTP; tanpa SMTP_HOST (mode dev) kode hanya dicetak di terminal server."""
    if not smtp_configured():
        print(f"[MODE DEV] Kode {purpose} untuk {email}: {code}   (SMTP belum disetel, email tidak dikirim)", flush=True)
        return
    host = os.environ["SMTP_HOST"]
    port = int(os.environ.get("SMTP_PORT") or 587)
    user = os.environ.get("SMTP_USER", "")
    password = os.environ.get("SMTP_PASSWORD", "")
    sender = os.environ.get("SMTP_FROM") or user
    sender_name = os.environ.get("SMTP_FROM_NAME", "Latihan Matematika")
    security = (os.environ.get("SMTP_SECURITY") or ("ssl" if port == 465 else "starttls")).lower()

    judul = "memverifikasi emailmu" if purpose == "verify" else "mereset passwordmu"
    msg = EmailMessage()
    msg["Subject"] = f"Kode {code} untuk {judul}"
    msg["From"] = formataddr((sender_name, sender))
    msg["To"] = email
    msg.set_content(
        f"Halo!\n\nKode untuk {judul} di Latihan Matematika:\n\n    {code}\n\n"
        f"Kode berlaku {CODE_TTL // 60} menit. Kalau kamu tidak merasa memintanya, abaikan saja email ini.\n"
    )
    msg.add_alternative(
        f"""<div style="font-family:system-ui,sans-serif;max-width:420px;margin:auto;padding:24px;color:#1f2937">
  <h2 style="margin:0 0 8px">Latihan Matematika</h2>
  <p>Kode untuk {judul}:</p>
  <p style="font-size:34px;letter-spacing:8px;font-weight:700;background:#eef2ff;border-radius:12px;padding:14px;text-align:center;color:#3b82f6">{code}</p>
  <p style="color:#6b7280;font-size:14px">Kode berlaku {CODE_TTL // 60} menit. Kalau kamu tidak merasa memintanya, abaikan saja email ini.</p>
</div>""",
        subtype="html",
    )
    try:
        if security == "ssl":
            smtp = smtplib.SMTP_SSL(host, port, timeout=15, context=ssl.create_default_context())
        else:
            smtp = smtplib.SMTP(host, port, timeout=15)
        with smtp:
            if security == "starttls":
                smtp.starttls(context=ssl.create_default_context())
            if user:
                smtp.login(user, password)
            smtp.send_message(msg)
    except (OSError, smtplib.SMTPException) as e:
        print(f"[EMAIL GAGAL] {type(e).__name__}: {e}", flush=True)
        raise AuthError("Email belum berhasil dikirim. Coba lagi sebentar lagi.", 503)


def _code_hash(salt, email, purpose, code):
    return hashlib.sha256(f"{salt}:{email}:{purpose}:{code}".encode()).hexdigest()


def send_code(email, purpose):
    now = int(time.time())
    with db() as c:
        row = c.execute("SELECT sent_at FROM codes WHERE email=? AND purpose=?", (email, purpose)).fetchone()
        if row and now - row["sent_at"] < CODE_COOLDOWN:
            wait = CODE_COOLDOWN - (now - row["sent_at"])
            raise AuthError(f"Tunggu {wait} detik sebelum meminta kode lagi.", 429)
        code = f"{secrets.randbelow(10 ** 6):06d}"
        salt = secrets.token_hex(8)
        c.execute(
            "INSERT OR REPLACE INTO codes(email,purpose,salt,code_hash,expires_at,sent_at,tries) VALUES(?,?,?,?,?,?,0)",
            (email, purpose, salt, _code_hash(salt, email, purpose, code), now + CODE_TTL, now),
        )
    try:
        deliver(email, purpose, code)
    except AuthError:
        with db() as c:   # email gagal terkirim: jangan tahan jeda kirim ulang
            c.execute("DELETE FROM codes WHERE email=? AND purpose=?", (email, purpose))
        raise


def check_code(email, purpose, code):
    code = re.sub(r"\D", "", str(code or ""))
    bad = AuthError("Kode salah atau sudah kedaluwarsa.")
    with db() as c:
        row = c.execute("SELECT * FROM codes WHERE email=? AND purpose=?", (email, purpose)).fetchone()
        if not row or row["expires_at"] < time.time():
            raise bad
        if row["tries"] >= CODE_MAX_TRIES:
            c.execute("DELETE FROM codes WHERE email=? AND purpose=?", (email, purpose))
            c.commit()
            raise AuthError("Terlalu banyak salah. Minta kode baru.", 429)
        if not hmac.compare_digest(row["code_hash"], _code_hash(row["salt"], email, purpose, code)):
            c.execute("UPDATE codes SET tries = tries + 1 WHERE email=? AND purpose=?", (email, purpose))
            c.commit()
            raise bad
        c.execute("DELETE FROM codes WHERE email=? AND purpose=?", (email, purpose))


# ---------------------------------------------------------------- sesi
def _token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(user_id):
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    with db() as c:
        c.execute("DELETE FROM sessions WHERE expires_at < ?", (now,))
        c.execute("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)",
                  (_token_hash(token), user_id, now + SESSION_TTL))
    return token


def user_from_token(token):
    if not token:
        return None
    with db() as c:
        row = c.execute(
            "SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id "
            "WHERE s.token_hash=? AND s.expires_at > ? AND u.verified = 1",
            (_token_hash(token), int(time.time())),
        ).fetchone()
    return dict(row) if row else None


def end_session(token):
    if token:
        with db() as c:
            c.execute("DELETE FROM sessions WHERE token_hash=?", (_token_hash(token),))


# ---------------------------------------------------------------- alur akun
def register(name, email, password):
    email = clean_email(email)
    password = clean_password(password)
    name = clean_name(name, email)
    with db() as c:
        row = c.execute("SELECT verified FROM users WHERE email=?", (email,)).fetchone()
        if row and row["verified"]:
            raise AuthError("Email ini sudah terdaftar. Silakan login.", 409)
        pw = hash_password(password)
        instant = 0 if verify_required() else 1   # tanpa verifikasi email: akun langsung aktif
        if row:   # pernah daftar tapi belum verifikasi: perbarui data
            c.execute("UPDATE users SET name=?, pw_hash=?, verified=? WHERE email=?", (name, pw, instant, email))
        else:
            c.execute("INSERT INTO users(email,name,pw_hash,verified,created_at) VALUES(?,?,?,?,?)",
                      (email, name, pw, instant, int(time.time())))
        uid = c.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()["id"]
    if instant:
        return {"token": create_session(uid)}
    send_code(email, "verify")
    return {"email": email, "dev_mode": not smtp_configured()}


def verify_email(email, code):
    email = clean_email(email)
    key = f"verify:{email}"
    check_code(email, "verify", code)
    rate_clear(key)
    with db() as c:
        row = c.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()
        if not row:
            raise AuthError("Akun tidak ditemukan. Daftar dulu ya.", 404)
        c.execute("UPDATE users SET verified=1 WHERE id=?", (row["id"],))
    return create_session(row["id"])


def resend_code(email, purpose="verify"):
    email = clean_email(email)
    with db() as c:
        row = c.execute("SELECT verified FROM users WHERE email=?", (email,)).fetchone()
    if purpose == "verify" and row and not row["verified"]:
        send_code(email, "verify")
    elif purpose == "reset" and row and row["verified"]:
        send_code(email, "reset")
    return {"dev_mode": not smtp_configured()}   # email tak dikenal: balasan sama (tidak membocorkan)


def login(email, password, ip):
    email = clean_email(email)
    key = f"login:{ip}:{email}"
    if rate_blocked(key, 8, 900):
        raise AuthError("Terlalu banyak percobaan. Coba lagi 15 menit lagi.", 429)
    with db() as c:
        row = c.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    ok = verify_password(str(password or ""), row["pw_hash"] if row else DUMMY_HASH)
    if not row or not ok:
        rate_add(key, 900)
        raise AuthError("Email atau password salah.", 401)
    rate_clear(key)
    if not row["verified"] and not verify_required():   # akun lama yang belum sempat verifikasi
        with db() as c:
            c.execute("UPDATE users SET verified=1 WHERE id=?", (row["id"],))
        return create_session(row["id"])
    if not row["verified"]:
        try:
            send_code(email, "verify")
        except AuthError as e:
            if e.status != 429:   # 429 = kode baru saja dikirim, cukup arahkan ke layar verifikasi
                raise
        raise AuthError("Email belum diverifikasi. Kami kirim kode ke emailmu.", 403,
                        needs_verify=True, dev_mode=not smtp_configured())
    return create_session(row["id"])


def forgot_password(email, ip):
    email = clean_email(email)
    key = f"forgot:{ip}"
    if rate_blocked(key, 10, 3600):
        raise AuthError("Terlalu banyak permintaan. Coba lagi nanti.", 429)
    rate_add(key)
    try:
        resend_code(email, "reset")
    except AuthError as e:
        if e.status != 429:
            raise
    return {"dev_mode": not smtp_configured()}


def reset_password(email, code, password):
    email = clean_email(email)
    password = clean_password(password)
    check_code(email, "reset", code)
    with db() as c:
        row = c.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()
        if not row:
            raise AuthError("Akun tidak ditemukan.", 404)
        c.execute("UPDATE users SET pw_hash=?, verified=1 WHERE id=?", (hash_password(password), row["id"]))
        c.execute("DELETE FROM sessions WHERE user_id=?", (row["id"],))   # keluarkan semua perangkat lama
    return create_session(row["id"])


# ---------------------------------------------------------------- Login dengan Google
TOKEN_RE = re.compile(r"^[A-Za-z0-9._-]{20,4096}$")
GOOGLE_ISS = ("accounts.google.com", "https://accounts.google.com")


def _fetch_tokeninfo(id_token):
    """Minta Google memeriksa tanda tangan ID token (tanpa pustaka tambahan). Mengembalikan dict klaim."""
    url = "https://oauth2.googleapis.com/tokeninfo?" + urllib.parse.urlencode({"id_token": id_token})
    try:
        with urllib.request.urlopen(url, timeout=10, context=ssl.create_default_context()) as r:
            return json.loads(r.read(20_000))
    except urllib.error.HTTPError:
        raise AuthError("Login Google ditolak. Coba lagi.", 401)
    except (OSError, ValueError) as e:
        print(f"[GOOGLE GAGAL] {type(e).__name__}: {e}", flush=True)
        raise AuthError("Tidak bisa menghubungi Google. Coba lagi sebentar lagi.", 503)


def verify_google_token(credential):
    """Periksa ID token Google: milik aplikasi ini (aud), diterbitkan Google (iss), belum kedaluwarsa, email terverifikasi."""
    client_id = google_client_id()
    if not client_id:
        raise AuthError("Login Google belum diaktifkan di server ini.", 503)
    if not isinstance(credential, str) or not TOKEN_RE.match(credential):
        raise AuthError("Token Google tidak valid.", 400)
    info = _fetch_tokeninfo(credential)
    try:
        ok = (
            info.get("aud") == client_id
            and info.get("iss") in GOOGLE_ISS
            and int(info.get("exp", 0)) > time.time()
            and str(info.get("email_verified")).lower() == "true"
            and str(info.get("sub") or "").strip() != ""
        )
    except (TypeError, ValueError, AttributeError):
        ok = False
    if not ok:
        raise AuthError("Login Google ditolak. Coba lagi.", 401)
    return {"sub": str(info["sub"])[:64], "email": clean_email(info.get("email")), "name": info.get("name")}


def login_google(credential, ip):
    key = f"google:{ip}"
    if rate_blocked(key, 20, 900):
        raise AuthError("Terlalu banyak percobaan. Coba lagi 15 menit lagi.", 429)
    rate_add(key, 900)
    g = verify_google_token(credential)
    with db() as c:
        row = c.execute("SELECT id, verified, google_sub FROM users WHERE google_sub=?", (g["sub"],)).fetchone()
        if not row:
            row = c.execute("SELECT id, verified, google_sub FROM users WHERE email=?", (g["email"],)).fetchone()
            if row and row["google_sub"] and row["google_sub"] != g["sub"]:
                raise AuthError("Email ini sudah terhubung ke akun Google lain.", 409)
            if row:   # email yang sama: Google sudah membuktikan pemiliknya, hubungkan ke akun yang ada
                if row["verified"]:
                    c.execute("UPDATE users SET google_sub=? WHERE id=?", (g["sub"], row["id"]))
                else:   # daftar manual yang belum diverifikasi: buang password-nya (bisa saja dipasang orang lain)
                    c.execute("UPDATE users SET google_sub=?, verified=1, pw_hash=? WHERE id=?", (g["sub"], GOOGLE_PW, row["id"]))
            else:
                c.execute("INSERT INTO users(email,name,pw_hash,verified,google_sub,created_at) VALUES(?,?,?,1,?,?)",
                          (g["email"], clean_name(g["name"], g["email"]), GOOGLE_PW, g["sub"], int(time.time())))
                row = c.execute("SELECT id FROM users WHERE email=?", (g["email"],)).fetchone()
    rate_clear(key)
    return create_session(row["id"])


# ---------------------------------------------------------------- data per akun
def get_progress(user_id):
    with db() as c:
        return [r["node_id"] for r in c.execute("SELECT node_id FROM progress WHERE user_id=?", (user_id,))]


def add_progress(user_id, ids):
    if not isinstance(ids, list) or len(ids) > 300 or not all(isinstance(i, str) and ID_RE.match(i) for i in ids):
        raise AuthError("Data progres tidak valid.")
    now = int(time.time())
    with db() as c:
        c.executemany("INSERT OR IGNORE INTO progress(user_id,node_id,done_at) VALUES(?,?,?)",
                      [(user_id, i, now) for i in set(ids)])
    return get_progress(user_id)


def reset_progress(user_id):
    with db() as c:
        c.execute("DELETE FROM progress WHERE user_id=?", (user_id,))


def reset_data(user_id):
    """Hapus progres Map Belajar + riwayat latihan + data game (koin, streak, quest) dan poin peringkat.
    Akunnya sendiri tetap ada. Batas poin harian (pts_day/pts_today) sengaja tidak di-nol-kan, supaya
    hapus-data tidak bisa dipakai untuk mengulang quest demi poin lebih dari batas harian."""
    with db() as c:
        c.execute("DELETE FROM progress WHERE user_id=?", (user_id,))
        c.execute("DELETE FROM history WHERE user_id=?", (user_id,))
        c.execute("UPDATE users SET game=NULL, points=0, points_at=0, pts_seen=0 WHERE id=?", (user_id,))


def add_history(user_id, topic, difficulty, mode, correct, total):
    topic = " ".join(str(topic or "").split())[:60]
    ok = (
        topic and mode in ("practice", "map", "review") and difficulty in (None, "easy", "normal", "hard")
        and all(isinstance(n, int) and not isinstance(n, bool) for n in (correct, total))
        and 1 <= total <= 100 and 0 <= correct <= total
    )
    if not ok:
        raise AuthError("Data riwayat tidak valid.")
    with db() as c:
        c.execute("INSERT INTO history(user_id,topic,difficulty,mode,correct,total,at) VALUES(?,?,?,?,?,?,?)",
                  (user_id, topic, difficulty, mode, correct, total, int(time.time())))
        c.execute("DELETE FROM history WHERE user_id=? AND id NOT IN "
                  "(SELECT id FROM history WHERE user_id=? ORDER BY id DESC LIMIT ?)", (user_id, user_id, MAX_HISTORY))


# ---------------------------------------------------------------- progres game per akun (koin, streak, quest)
GAME_KEYS = ("rewards", "quests")
GAME_MAX_CHARS = 120_000   # per bagian


def get_game(user_id):
    """Data game akun, atau None kalau akun ini belum pernah menyimpan (artinya mulai dari 0)."""
    with db() as c:
        row = c.execute("SELECT game FROM users WHERE id=?", (user_id,)).fetchone()
    if not row or not row["game"]:
        return None
    try:
        return json.loads(row["game"])
    except ValueError:
        return None


# Poin peringkat = total poin quest (yang diambil di layar Quest), seumur akun. Quest dihitung di browser, jadi server
# membatasi kenaikannya: paling banyak QUEST_POIN_MAKS_HARI per hari WIB (1 quest api 5 + 2 quest lain 10 = 25).
QUEST_POIN_MAKS_HARI = 25
_WIB = timezone(timedelta(hours=7))


def quest_total(quests_json):
    """Jumlah semua poin quest bulanan dari data quest ({"poin": {"2026-12": 25, ...}})."""
    try:
        d = json.loads(quests_json) if isinstance(quests_json, str) else quests_json
        poin = d.get("poin", {}) if isinstance(d, dict) else {}
        return sum(max(0, min(1_000_000, v)) for v in poin.values() if isinstance(v, int) and not isinstance(v, bool))
    except (ValueError, AttributeError):
        return 0


def _sync_points(c, user_id, total):
    """Naikkan poin peringkat sebesar kenaikan total quest (dibatasi per hari WIB). Poin tidak pernah turun."""
    u = c.execute("SELECT points, pts_seen, pts_day, pts_today FROM users WHERE id=?", (user_id,)).fetchone()
    if not u or total <= u["pts_seen"]:
        return
    today = datetime.now(_WIB).strftime("%Y-%m-%d")
    used = u["pts_today"] if u["pts_day"] == today else 0
    gain = min(total - u["pts_seen"], max(0, QUEST_POIN_MAKS_HARI - used))
    if gain <= 0:
        return
    c.execute("UPDATE users SET points = points + ?, points_at = ?, pts_seen = pts_seen + ?, pts_day = ?, pts_today = ? WHERE id=?",
              (gain, int(time.time()), gain, today, used + gain, user_id))


def set_game(user_id, data):
    if not isinstance(data, dict):
        raise AuthError("Data tidak valid.")
    clean = {}
    for k in GAME_KEYS:
        v = data.get(k)
        if v is None:
            continue
        if not isinstance(v, str) or len(v) > GAME_MAX_CHARS:
            raise AuthError("Data tidak valid.")
        try:
            if not isinstance(json.loads(v), dict):
                raise ValueError
        except ValueError:
            raise AuthError("Data tidak valid.")
        clean[k] = v
    with db() as c:
        c.execute("UPDATE users SET game=? WHERE id=?", (json.dumps(clean), user_id))
        if "quests" in clean:
            _sync_points(c, user_id, quest_total(clean["quests"]))
    return clean


# ---------------------------------------------------------------- leaderboard (permanen, bukan harian/mingguan)
LEADERBOARD_SIZE = 50


def add_points(user_id, n):
    """Tambah poin akun secara langsung (dipakai tes dan perawatan). Poin peringkat normalnya datang dari quest lewat _sync_points."""
    if not isinstance(n, int) or isinstance(n, bool) or not 0 < n <= 100:
        return None
    with db() as c:
        c.execute("UPDATE users SET points = points + ?, points_at = ? WHERE id=?", (n, int(time.time()), user_id))
        return c.execute("SELECT points FROM users WHERE id=?", (user_id,)).fetchone()["points"]


# Urutan: poin terbanyak dulu; kalau sama, yang lebih dulu mencapainya (points_at kecil), lalu id akun.
_ORDER = "points DESC, points_at ASC, id ASC"


def leaderboard(user_id=None):
    """Papan peringkat akun terdaftar yang punya poin (poin 0 tidak ditampilkan; guest tidak punya akun jadi tidak ikut).
    Hanya nama & poin yang dikirim. "me" berisi rank=None kalau akun yang login belum punya poin."""
    with db() as c:
        rows = c.execute(f"SELECT id, name, points FROM users WHERE verified=1 AND points > 0 ORDER BY {_ORDER} LIMIT ?",
                         (LEADERBOARD_SIZE,)).fetchall()
        total = c.execute("SELECT COUNT(*) n FROM users WHERE verified=1 AND points > 0").fetchone()["n"]
        top = [{"rank": i + 1, "name": r["name"], "points": r["points"], "me": r["id"] == user_id} for i, r in enumerate(rows)]
        me = next((r for r in top if r["me"]), None)
        if user_id and not me:
            u = c.execute("SELECT points, points_at, name FROM users WHERE id=?", (user_id,)).fetchone()
            if u and u["points"] <= 0:
                me = {"rank": None, "name": u["name"], "points": 0, "me": True}   # punya akun, tapi belum masuk papan
            elif u:
                ahead = c.execute(
                    "SELECT COUNT(*) n FROM users WHERE verified=1 AND (points > ? OR (points = ? AND points_at < ?) "
                    "OR (points = ? AND points_at = ? AND id < ?))",
                    (u["points"], u["points"], u["points_at"], u["points"], u["points_at"], user_id)).fetchone()["n"]
                me = {"rank": ahead + 1, "name": u["name"], "points": u["points"], "me": True}
    return {"top": top, "me": me, "total": total}


def me_payload(user):
    with db() as c:
        agg = c.execute("SELECT COUNT(*) n, COALESCE(SUM(correct),0) ok, COALESCE(SUM(total),0) total "
                        "FROM history WHERE user_id=?", (user["id"],)).fetchone()
        row = c.execute("SELECT points FROM users WHERE id=?", (user["id"],)).fetchone()
        points = row["points"] if row else 0
        recent = [dict(r) for r in c.execute(
            "SELECT topic, difficulty, mode, correct, total, at FROM history WHERE user_id=? ORDER BY id DESC LIMIT 5",
            (user["id"],))]
    return {
        "user": {"id": user["id"], "name": user["name"], "email": user["email"], "points": points},
        "progress": get_progress(user["id"]),
        "stats": {"sessions": agg["n"], "correct": agg["ok"], "total": agg["total"]},
        "history": recent,
        "email_verify": verify_required(),
        "google_client_id": google_client_id(),
    }


init_db()
