"""Soal untuk mini-game "Tangkap Jawaban" (bagian Orang 3).

Mini-game menjatuhkan 4 jawaban, jadi setiap soal harus berbentuk pilihan ganda.
Modul ini mengambil soal dari generator.py lalu:
  - soal pilihan ganda (pertidaksamaan) dipakai apa adanya,
  - soal isian diberi 3 jawaban pengecoh yang NILAINYA pasti berbeda dari kunci.

Kunci jawaban tetap tinggal di server, sama seperti soal biasa. Browser memeriksa jawaban
lewat POST /api/check dengan answer = nomor opsi, jadi server.py cukup menambah satu rute:

    GET /api/minigame?topic=pecahan&count=10

Hanya memakai pustaka standar Python.
"""
import random
from fractions import Fraction

import generator as g

JUMLAH_OPSI = 4
PANJANG_MAKS = 60      # soal cerita yang panjang dilewati: anak tidak sempat membaca sambil menangkap
MAKS_SOAL = 20
TOPIK_BOLEH_NEGATIF = {"bilangan-bulat", "persamaan-linear"}
# Topik yang soalnya hampir selalu berupa kalimat (bangun datar): soal panjang tetap dipakai.
TOPIK_SOAL_CERITA = {"keliling-luas"}

# Awalan kalimat soal dipendekkan supaya muat di layar HP saat bermain.
RINGKAS = [
    ("Hitunglah: ", "", " = ?"),
    ("Tentukan nilai x: ", "", ", x = ?"),
    ("Selesaikan pertidaksamaan: ", "", ""),
    ("Lengkapi pecahan senilai: ", "", ""),
    ("Sederhanakan pecahan ", "Sederhanakan ", ""),
]


def ringkas_prompt(prompt):
    for awalan, ganti, akhiran in RINGKAS:
        if prompt.startswith(awalan):
            return ganti + prompt[len(awalan):] + akhiran
    return prompt


def teks_nilai(nilai):
    """Fraction -> teks opsi: "3", "−5", "{3/4}", "−{1/2}"."""
    if nilai.denominator == 1:
        return g.s(nilai.numerator)
    tanda = g.MINUS if nilai < 0 else ""
    return tanda + g.tok(abs(nilai.numerator), nilai.denominator)


def buat_pengecoh(kunci, rng, jumlah=JUMLAH_OPSI - 1, boleh_negatif=True):
    """Daftar nilai pengecoh (Fraction) yang unik dan tidak sama nilainya dengan kunci.

    Urutan calon dibuat mirip kesalahan anak: salah tanda, meleset 1-2, salah puluhan,
    pembilang/penyebut tergeser, atau pecahan terbalik.
    """
    kunci = Fraction(kunci)
    if kunci.denominator == 1:
        v = kunci.numerator
        utama = [v + 1, v - 1, v + 2, v - 2]
        if boleh_negatif:                       # topik bilangan bulat: salah tanda / salah puluhan
            utama += [v + 10, v - 10] + ([-v] if v != 0 else [])
        elif v > 1:
            utama.append(2 * v)
        cadangan = [v + 3, v - 3, v + 5, v - 5, v + 4, v - 4, v + 6, v + 7, v + 8, v + 9, v + 11]
        rng.shuffle(utama)
        calon = [Fraction(x) for x in utama + cadangan]
    else:
        tanda = -1 if kunci < 0 else 1
        n, d = abs(kunci.numerator), kunci.denominator
        utama = [(n + 1, d), (n - 1, d), (n, d + 1), (n, d - 1), (d, n)]
        cadangan = [(n + 2, d), (n + d, d), (n, d + 2), (n + 1, d + 1), (2 * n, d), (n + 3, d)]
        rng.shuffle(utama)
        calon = [tanda * Fraction(a, b) for a, b in utama + cadangan if a > 0 and b > 0]

    hasil = []
    for x in calon:
        if x == kunci or x in hasil:
            continue
        if not boleh_negatif and x < 0 <= kunci:
            continue
        if x == 0 and kunci > 0 and not boleh_negatif:   # "0" terlalu gampang ditebak salah
            continue
        hasil.append(x)
        if len(hasil) == jumlah:
            break
    return hasil


def ke_pilihan_ganda(q, rng, boleh_negatif=True):
    """Satu soal generator -> soal pilihan ganda untuk mini-game (bentuk yang dipahami check_answer)."""
    if q["type"] == "choice":
        opsi = list(q["options"])
        jawaban = q["answer"]
    else:
        kunci = q["answer"]
        nilai = [kunci] + buat_pengecoh(kunci, rng, boleh_negatif=boleh_negatif)
        rng.shuffle(nilai)
        opsi = [teks_nilai(x) for x in nilai]
        jawaban = nilai.index(kunci)
    return {
        "type": "choice",
        "prompt": ringkas_prompt(q["prompt"]),
        "options": opsi,
        "answer": jawaban,
        "answer_text": opsi[jawaban],
        "steps": q["steps"],
        "require_simplest": False,
        "placeholder": None,
        "meta": dict(q["meta"], asal=q["type"], prompt_asli=q["prompt"]),
    }


def buat_soal_minigame(topic, count=10, rng=None):
    """Satu set soal mini-game. Kesulitan naik bertahap seperti generator.generate_set."""
    rng = rng or random.Random()
    fn = g.TOPICS[topic]["fn"]
    boleh_negatif = topic in TOPIK_BOLEH_NEGATIF
    hasil, sudah = [], set()
    for i in range(count):
        level = 1 + (i * 3) // count
        q, cadangan, ketemu = None, None, False
        # Kalau di level ini soalnya cerita panjang semua (mis. persentase level 3), coba level di bawahnya.
        for lv in range(level, 0, -1):
            for _ in range(60):
                q = fn(rng, lv)
                pendek = ringkas_prompt(q["prompt"])
                if pendek in sudah:
                    continue
                if len(pendek) <= PANJANG_MAKS:
                    ketemu = True
                    break
                cadangan = cadangan or q   # topik yang isinya soal cerita semua: tetap dipakai
            if ketemu:
                break
        else:
            q = cadangan or q
        mq = ke_pilihan_ganda(q, rng, boleh_negatif)
        sudah.add(mq["prompt"])
        hasil.append(mq)
    return hasil


def api_minigame(params, remember):
    """Dipanggil server.py. params = hasil parse_qs, remember = fungsi penyimpan kunci di server.

    Mengembalikan (data, status_http).
    """
    topic = params.get("topic", [""])[0]
    if topic not in g.TOPICS:
        return {"error": "Topik tidak ditemukan"}, 404
    try:
        count = max(1, min(MAKS_SOAL, int(params.get("count", ["10"])[0])))
    except ValueError:
        count = 10
    soal = buat_soal_minigame(topic, count, random.Random())
    return {"topic": topic, "questions": [g.public_view(q, remember(q)) for q in soal]}, 200
