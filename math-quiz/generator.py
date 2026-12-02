"""Question generator + pengecek jawaban untuk web latihan matematika.

Hanya memakai pustaka standar Python.

Tampilan pecahan di soal memakai token "{pembilang/penyebut}", misalnya "{1/2}".
Frontend mengubah token itu menjadi pecahan bersusun.

Tingkat kesulitan naik otomatis dalam satu set soal: ~40% level 1, ~30% level 2,
~30% level 3.
"""
import json
import random
import re
import unicodedata
from fractions import Fraction
from math import gcd, lcm

MINUS = "−"  # tanda minus sebenarnya (U+2212)


# ---------------------------------------------------------------- helper tampilan
def s(n):
    """Bilangan bulat -> teks dengan tanda minus yang rapi."""
    return str(n).replace("-", MINUS)


def sp(n):
    """Seperti s(), tapi bilangan negatif diberi kurung: (−5)."""
    return f"({s(n)})" if n < 0 else s(n)


def tok(n, d):
    return f"{{{n}/{d}}}"


def ft(fr):
    return tok(fr.numerator, fr.denominator)


def fr_plain(fr):
    return s(fr.numerator) if fr.denominator == 1 else ft(fr)


def fr_text(fr):
    """Teks jawaban untuk pecahan positif; pecahan tak murni ditambah bentuk campuran."""
    if fr.denominator == 1:
        return s(fr.numerator)
    t = ft(fr)
    if fr.numerator > fr.denominator:
        w, r = divmod(fr.numerator, fr.denominator)
        t += f" (= {w} {tok(r, fr.denominator)})"
    return t


def _nonzero(rng, lo, hi):
    while True:
        v = rng.randint(lo, hi)
        if v != 0:
            return v


def _input_q(prompt, answer, answer_text, steps, meta, require_simplest=False,
             placeholder="Jawabanmu", hints=None, visual=None):
    """Soal isian. `visual` = data gambar (jumlah objek, bukan gambar), contoh:
    {"kind": "objects", "emoji": "🍎", "count": 12}
    {"kind": "pie", "parts": 8, "shaded": 3}
    {"kind": "grid", "rows": 4, "cols": 6, "shaded": 10}   (shaded kosong = semua kotak)
    """
    return {
        "type": "input",
        "prompt": prompt,
        "answer": answer,  # Fraction
        "answer_text": answer_text,
        "steps": steps,
        "hints": hints or [],
        "visual": visual,
        "require_simplest": require_simplest,
        "placeholder": placeholder,
        "meta": meta,  # dipakai unit test, tidak dikirim ke browser
    }


# ---------------------------------------------------------------- 1. bilangan bulat
INT_HINTS = {
    "add": ["Lihat tanda kedua bilangan. Kalau sama, jumlahkan angkanya dan pertahankan tandanya. "
            "Kalau beda, kurangkan angkanya dan ikuti tanda bilangan yang angkanya lebih besar."],
    "sub": ["Mengurangi sama dengan menambah lawannya. Ubah dulu soalnya menjadi penjumlahan."],
    "mul": ["Kalikan angkanya dulu, lalu tentukan tandanya: tanda sama hasilnya positif, "
            "tanda beda hasilnya negatif."],
    "div": ["Bagi angkanya dulu, lalu tentukan tandanya: tanda sama hasilnya positif, "
            "tanda beda hasilnya negatif."],
    "mix": ["Ingat urutan operasi: perkalian dikerjakan lebih dulu sebelum penjumlahan atau pengurangan."],
}


def _int_kind(prompt):
    plus_minus = " + " in prompt or " − " in prompt  # operator biner (ada spasi di kiri-kanan)
    if " × " in prompt:
        return "mix" if plus_minus else "mul"
    if " ÷ " in prompt:
        return "div"
    return "add" if " + " in prompt else "sub"


def _int_q(prompt, ans, steps, expr):
    kind = _int_kind(prompt)
    hints = list(INT_HINTS[kind])
    if kind != "add" and len(steps) >= 2:
        hints.append(steps[0])  # langkah pertama saja, bukan jawabannya
    return _input_q(f"Hitunglah: {prompt}", Fraction(ans), s(ans), steps, {"expr": expr},
                    False, "Jawabanmu (contoh: -5)", hints=hints)


def q_integer(rng, level):
    if level == 1:
        op = rng.choice(["+", "−"])
        a, b = _nonzero(rng, -10, 10), _nonzero(rng, -10, 10)
    elif level == 2:
        op = rng.choice(["+", "−", "×"])
        if op == "×":
            a, b = _nonzero(rng, -9, 9), _nonzero(rng, -9, 9)
        else:
            a, b = _nonzero(rng, -25, 25), _nonzero(rng, -25, 25)
    else:
        op = rng.choice(["×", "÷", "mix"])
        a = b = None

    if op == "+":
        ans = a + b
        same = (a < 0) == (b < 0)
        why = ("Tanda sama, jadi nilai mutlaknya dijumlahkan dan tandanya dipertahankan."
               if same else
               "Tanda berbeda, jadi nilai mutlaknya dikurangkan dan tanda mengikuti "
               "bilangan yang nilai mutlaknya lebih besar.")
        return _int_q(f"{s(a)} + {sp(b)}", ans,
                      [why, f"{s(a)} + {sp(b)} = {s(ans)}"], f"({a}) + ({b})")

    if op == "−":
        ans = a - b
        steps = [f"Mengurangi sama dengan menambah lawannya: {s(a)} − {sp(b)} = {s(a)} + {sp(-b)}",
                 f"{s(a)} + {sp(-b)} = {s(ans)}"]
        return _int_q(f"{s(a)} − {sp(b)}", ans, steps, f"({a}) - ({b})")

    if op == "×":
        if level == 3:
            a, b = _nonzero(rng, -15, 15), _nonzero(rng, -12, 12)
        ans = a * b
        sign = "positif (tanda sama)" if (a < 0) == (b < 0) else "negatif (tanda berbeda)"
        steps = [f"Kalikan nilai mutlaknya: {abs(a)} × {abs(b)} = {abs(ans)}.",
                 f"Hasilnya {sign}: {s(ans)}."]
        return _int_q(f"{s(a)} × {sp(b)}", ans, steps, f"({a}) * ({b})")

    if op == "÷":
        b = _nonzero(rng, -12, 12)
        q = _nonzero(rng, -12, 12)
        a = b * q
        sign = "positif (tanda sama)" if (a < 0) == (b < 0) else "negatif (tanda berbeda)"
        steps = [f"Bagi nilai mutlaknya: {abs(a)} ÷ {abs(b)} = {abs(q)}.",
                 f"Hasilnya {sign}: {s(q)}."]
        return _int_q(f"{s(a)} ÷ {sp(b)}", q, steps, f"({a}) / ({b})")

    # op == "mix": a ± b × c  (urutan operasi)
    a = _nonzero(rng, -20, 20)
    b, c = _nonzero(rng, -9, 9), _nonzero(rng, -9, 9)
    sign2 = rng.choice(["+", "−"])
    bc = b * c
    ans = a + bc if sign2 == "+" else a - bc
    steps = [f"Kerjakan perkalian lebih dulu: {sp(b)} × {sp(c)} = {s(bc)}.",
             f"{s(a)} {sign2} {sp(bc)} = {s(ans)}."]
    py = "+" if sign2 == "+" else "-"
    return _int_q(f"{s(a)} {sign2} {sp(b)} × {sp(c)}", ans, steps, f"({a}) {py} ({b}) * ({c})")


# ---------------------------------------------------------------- 2. pecahan
LV = {1: (6, 3), 2: (10, 5), 3: (12, 9)}  # (penyebut maks, pengali maks)


def _proper(rng, max_den):
    """Pecahan murni sederhana, penyebut 2..max_den."""
    while True:
        d = rng.randint(2, max_den)
        n = rng.randint(1, d - 1)
        if gcd(n, d) == 1:
            return Fraction(n, d)


def _proper_den(rng, d):
    while True:
        n = rng.randint(1, d - 1)
        if gcd(n, d) == 1:
            return Fraction(n, d)


def _pair_diff(rng, level):
    """Dua pecahan murni dengan penyebut berbeda."""
    if level <= 2:
        d1 = rng.randint(2, 5)
        d2 = d1 * rng.randint(2, 3)
        return _proper_den(rng, d1), _proper_den(rng, d2)
    while True:
        a, b = _proper(rng, 10), _proper(rng, 10)
        if a.denominator != b.denominator:
            return a, b


def _simp(raw_n, raw_d, ans):
    if gcd(raw_n, raw_d) == 1:
        return []
    return [f"Sederhanakan {tok(raw_n, raw_d)} menjadi {fr_plain(ans)}."]


def _f_equiv(rng, level):
    max_den, max_k = LV[level]
    base = _proper(rng, max_den)
    k = rng.randint(2, max_k)
    n, d = base.numerator, base.denominator
    target = d * k
    steps = [f"Penyebut {d} dikali {k} menjadi {target}.",
             f"Pembilang juga dikali {k}: {n} × {k} = {n * k}."]
    return _input_q(f"Lengkapi pecahan senilai: {tok(n, d)} = {{?/{target}}}",
                    Fraction(n * k), s(n * k), steps,
                    {"expr": f"Fraction({n},{d}) * {target}"}, False, "Isi pembilangnya")


def _f_simplify(rng, level):
    max_den, max_k = LV[level]
    base = _proper(rng, max_den)
    k = rng.randint(2, max_k)
    n, d = base.numerator * k, base.denominator * k
    steps = [f"FPB dari {n} dan {d} adalah {k}.",
             f"{n} ÷ {k} = {base.numerator} dan {d} ÷ {k} = {base.denominator}."]
    return _input_q(f"Sederhanakan pecahan {tok(n, d)}", base, fr_text(base), steps,
                    {"expr": f"Fraction({n},{d})"}, True, "Contoh: 3/4")


def _f_add_same(rng, level):
    d = rng.randint(3, 8 if level == 1 else 12)
    while True:
        a, b = rng.randint(1, d - 1), rng.randint(1, d - 1)
        if level > 1 or a + b <= d:
            break
    ans = Fraction(a + b, d)
    steps = [f"Penyebut sama, jadi cukup jumlahkan pembilang: {a} + {b} = {a + b}.",
             f"Hasilnya {tok(a + b, d)}."] + _simp(a + b, d, ans)
    return _input_q(f"Hitunglah: {tok(a, d)} + {tok(b, d)}", ans, fr_text(ans), steps,
                    {"expr": f"Fraction({a},{d}) + Fraction({b},{d})"}, True, "Contoh: 3/4")


def _addsub(rng, level, sign):
    a, b = _pair_diff(rng, level)
    if sign == "−" and a < b:
        a, b = b, a
    L = lcm(a.denominator, b.denominator)
    a2 = a.numerator * (L // a.denominator)
    b2 = b.numerator * (L // b.denominator)
    raw_n = a2 + b2 if sign == "+" else a2 - b2
    ans = a + b if sign == "+" else a - b
    steps = [f"KPK dari {a.denominator} dan {b.denominator} adalah {L}.",
             f"{ft(a)} = {tok(a2, L)} dan {ft(b)} = {tok(b2, L)}.",
             f"{tok(a2, L)} {sign} {tok(b2, L)} = {tok(raw_n, L)}."] + _simp(raw_n, L, ans)
    py = "+" if sign == "+" else "-"
    expr = f"Fraction({a.numerator},{a.denominator}) {py} Fraction({b.numerator},{b.denominator})"
    return a, b, ans, steps, expr


def _f_add_diff(rng, level):
    a, b, ans, steps, expr = _addsub(rng, level, "+")
    return _input_q(f"Hitunglah: {ft(a)} + {ft(b)}", ans, fr_text(ans), steps,
                    {"expr": expr}, True, "Contoh: 3/4")


def _f_sub_diff(rng, level):
    a, b, ans, steps, expr = _addsub(rng, level, "−")
    return _input_q(f"Hitunglah: {ft(a)} − {ft(b)}", ans, fr_text(ans), steps,
                    {"expr": expr}, True, "Contoh: 3/4")


def _f_mul(rng, level):
    a, b = _proper(rng, LV[level][0]), _proper(rng, LV[level][0])
    raw_n, raw_d = a.numerator * b.numerator, a.denominator * b.denominator
    ans = a * b
    steps = [f"Kalikan pembilang: {a.numerator} × {b.numerator} = {raw_n}.",
             f"Kalikan penyebut: {a.denominator} × {b.denominator} = {raw_d}."] + _simp(raw_n, raw_d, ans)
    return _input_q(f"Hitunglah: {ft(a)} × {ft(b)}", ans, fr_text(ans), steps,
                    {"expr": f"Fraction({a.numerator},{a.denominator}) * Fraction({b.numerator},{b.denominator})"},
                    True, "Contoh: 3/4")


ADD_CTX = [
    lambda a, b: f"Ibu memakai {a} kg tepung untuk adonan dan {b} kg tepung untuk hiasan kue. Berapa kg tepung yang dipakai seluruhnya?",
    lambda a, b: f"Budi minum {a} liter air di pagi hari dan {b} liter di siang hari. Berapa liter air yang ia minum seluruhnya?",
    lambda a, b: f"Sebuah pita dipotong menjadi dua bagian, panjangnya {a} meter dan {b} meter. Berapa meter panjang pita semula?",
]
SUB_CTX = [
    lambda a, b: f"Rina punya {a} kg gula. Ia memakai {b} kg untuk membuat kue. Berapa kg gula yang tersisa?",
    lambda a, b: f"Sebuah tangki berisi {a} liter minyak. Sebanyak {b} liter dipakai. Berapa liter minyak yang tersisa?",
    lambda a, b: f"Tali sepanjang {a} meter dipotong {b} meter. Berapa meter sisa tali?",
]


def _f_word_add(rng, level):
    a, b, ans, steps, expr = _addsub(rng, level, "+")
    return _input_q(rng.choice(ADD_CTX)(ft(a), ft(b)), ans, fr_text(ans), steps,
                    {"expr": expr}, True, "Contoh: 3/4")


def _f_word_sub(rng, level):
    a, b, ans, steps, expr = _addsub(rng, level, "−")
    return _input_q(rng.choice(SUB_CTX)(ft(a), ft(b)), ans, fr_text(ans), steps,
                    {"expr": expr}, True, "Contoh: 3/4")


OBJECTS = [("apel", "🍎"), ("permen", "🍬"), ("bintang", "⭐"), ("balon", "🎈")]


def _f_visual_read(rng, level):
    """Bergambar: pecahan apa yang diarsir? (frontend menggambar lingkaran dari data)"""
    d = rng.choice([4, 5, 6, 8, 10])
    n = _proper_den(rng, d).numerator
    fr = Fraction(n, d)
    return _input_q("Perhatikan gambar. Pecahan berapa yang diarsir (diwarnai)?", fr, fr_text(fr),
                    [f"Gambar dibagi menjadi {d} bagian yang sama besar.",
                     f"Ada {n} bagian yang diarsir, jadi pecahannya {tok(n, d)}."],
                    {"expr": f"Fraction({n}, {d})"}, False, "Contoh: 3/4",
                    visual={"kind": "pie", "parts": d, "shaded": n})


def _f_of_group(rng, level):
    """Bergambar: pecahan dari sekumpulan benda (frontend menggambar emoji sebanyak count)."""
    d = rng.choice([2, 3, 4, 5])
    n = _proper_den(rng, d).numerator
    per = rng.randint(2, 4 if level < 3 else 6)
    total, ans = d * per, n * per
    name, emoji = rng.choice(OBJECTS)
    return _input_q(f"Ada {total} {name}. {tok(n, d)} bagian dari {name} itu diberikan kepada adik. "
                    f"Berapa {name} yang diberikan kepada adik?",
                    Fraction(ans), s(ans),
                    [f"Bagi {total} menjadi {d} kelompok yang sama banyak: {total} ÷ {d} = {per}.",
                     f"Ambil {n} kelompok: {n} × {per} = {ans}."],
                    {"expr": f"Fraction({n}, {d}) * {total}"}, False, "Tulis angkanya saja",
                    visual={"kind": "objects", "emoji": emoji, "count": total})


def q_fraction(rng, level):
    pools = {  # dicari saat dipanggil, supaya pembungkus petunjuk di bawah ikut terpakai
        1: [_f_equiv, _f_add_same, _f_simplify, _f_visual_read],
        2: [_f_add_diff, _f_sub_diff, _f_simplify, _f_equiv, _f_of_group, _f_visual_read],
        3: [_f_add_diff, _f_sub_diff, _f_mul, _f_word_add, _f_word_sub, _f_of_group],
    }
    return rng.choice(pools[level])(rng, level)


# ---------------------------------------------------------------- 3. persamaan linear
def xterm(a):
    if a == 1:
        return "x"
    if a == -1:
        return MINUS + "x"
    return f"{s(a)}x"


def lin(a, b):
    """Teks 'ax + b' (b = 0 -> tanpa konstanta)."""
    t = xterm(a)
    if b > 0:
        t += f" + {b}"
    elif b < 0:
        t += f" − {abs(b)}"
    return t


def _move_const_step(b, new_rhs):
    if b > 0:
        return f"Kurangi kedua ruas dengan {b}: "
    return f"Tambahkan kedua ruas dengan {abs(b)}: "


def q_linear(rng, level):
    if level == 1:
        if rng.random() < 0.5:  # x + b = c
            x0 = _nonzero(rng, -9, 12)
            b = _nonzero(rng, -12, 12)
            c = x0 + b
            steps = [_move_const_step(b, c) + f"x = {s(c)} {'−' if b > 0 else '+'} {abs(b)} = {s(x0)}"]
            lhs, rhs = (1, b), (0, c)
            prompt = f"Tentukan nilai x: {lin(1, b)} = {s(c)}"
        else:  # ax = c
            a = rng.randint(2, 9)
            x0 = _nonzero(rng, -9, 9)
            c = a * x0
            steps = [f"Bagi kedua ruas dengan {a}: x = {s(c)} ÷ {a} = {s(x0)}"]
            lhs, rhs = (a, 0), (0, c)
            prompt = f"Tentukan nilai x: {a}x = {s(c)}"
    elif level == 2:
        a = rng.randint(2, 9)
        x0 = _nonzero(rng, -8, 10)
        b = _nonzero(rng, -15, 15)
        c = a * x0 + b
        steps = [_move_const_step(b, c) + f"{a}x = {s(c - b)}",
                 f"Bagi kedua ruas dengan {a}: x = {s(c - b)} ÷ {a} = {s(x0)}"]
        lhs, rhs = (a, b), (0, c)
        prompt = f"Tentukan nilai x: {lin(a, b)} = {s(c)}"
    else:
        while True:
            a, c = _nonzero(rng, -9, 9), _nonzero(rng, -9, 9)
            if a != c:
                break
        x0 = _nonzero(rng, -8, 10)
        b = _nonzero(rng, -10, 10)
        d = a * x0 + b - c * x0
        steps = [f"Pindahkan suku x ke kiri dan konstanta ke kanan: {xterm(a - c)} = {s(d - b)}.",
                 f"Bagi kedua ruas dengan {s(a - c)}: x = {s(d - b)} ÷ {sp(a - c)} = {s(x0)}"]
        lhs, rhs = (a, b), (c, d)
        prompt = f"Tentukan nilai x: {lin(a, b)} = {lin(c, d)}"
    if level == 1 and lhs[0] == 1:
        hints = ["Pindahkan angka yang berdiri sendiri ke ruas lain dengan operasi kebalikannya "
                 "(tambah jadi kurang, kurang jadi tambah).",
                 "Setelah dapat nilai x, masukkan kembali ke soal untuk mengecek."]
    elif level == 1:
        hints = ["Angka di depan x artinya x dikali angka itu. Untuk mencari x, bagi kedua ruas "
                 "dengan angka tersebut.",
                 "Setelah dapat nilai x, masukkan kembali ke soal untuk mengecek."]
    elif level == 2:
        hints = ["Kerjakan dua langkah: hilangkan dulu angka yang berdiri sendiri di sisi x, "
                 "lalu bagi dengan angka di depan x.", steps[0]]
    else:
        hints = ["Kumpulkan semua suku x di satu ruas dan semua angka biasa di ruas lainnya.", steps[0]]
    return _input_q(prompt, Fraction(x0), f"x = {s(x0)}", steps,
                    {"kind": "linear", "lhs": lhs, "rhs": rhs}, False, "x = ?", hints=hints)


# ---------------------------------------------------------------- 4. pertidaksamaan
FLIP = {"<": ">", ">": "<", "≤": "≥", "≥": "≤"}
TOGGLE = {"<": "≤", "≤": "<", ">": "≥", "≥": ">"}


def q_inequality(rng, level):
    sym = rng.choice(list(FLIP))
    if level == 1:
        a = 1
    elif level == 2:
        a = rng.randint(2, 6)
    else:
        a = -rng.randint(2, 6) if rng.random() < 0.8 else rng.randint(2, 6)
    k = rng.randint(-8, 8)
    b = _nonzero(rng, -12, 12)
    c = a * k + b
    ans_sym = sym if a > 0 else FLIP[sym]

    correct = f"x {ans_sym} {s(k)}"
    wrong_k = -k if k != 0 else 1
    distractors = [f"x {FLIP[ans_sym]} {s(k)}",      # lupa membalik / salah arah
                   f"x {TOGGLE[ans_sym]} {s(k)}",    # salah sama dengan / tidak
                   f"x {ans_sym} {s(wrong_k)}"]      # salah hitung konstanta
    options = [correct] + distractors
    rng.shuffle(options)

    steps = [_move_const_step(b, c) + f"{xterm(a)} {sym} {s(c - b)}"]
    if a > 0 and a != 1:
        steps.append(f"Bagi kedua ruas dengan {a}: x {sym} {s(k)}")
    elif a < 0:
        steps.append(f"Bagi kedua ruas dengan {s(a)}. Karena dibagi bilangan NEGATIF, "
                     f"tanda pertidaksamaan dibalik: x {ans_sym} {s(k)}")
    return {
        "type": "choice",
        "prompt": f"Selesaikan pertidaksamaan: {lin(a, b)} {sym} {s(c)}",
        "options": options,
        "answer": options.index(correct),
        "answer_text": correct,
        "steps": steps,
        "hints": ["Selesaikan seperti persamaan biasa: pindahkan angka yang berdiri sendiri, lalu bagi.",
                  "Ingat aturan khusus: kalau kedua ruas dikali atau dibagi bilangan negatif, "
                  "tanda pertidaksamaan harus dibalik."] + ([steps[0]] if len(steps) >= 2 else []),
        "visual": None,
        "require_simplest": False,
        "placeholder": None,
        "meta": {"kind": "ineq", "a": a, "b": b, "sym": sym, "c": c},
    }


# ---------------------------------------------------------------- 5. KPK dan FPB
def _factors(n):
    return [d for d in range(1, n + 1) if n % d == 0]


def _lst(xs):
    return ", ".join(str(x) for x in xs)


def _coprime_pair(rng, lo, hi):
    while True:
        x, y = rng.randint(lo, hi), rng.randint(lo, hi)
        if x != y and gcd(x, y) == 1:
            return x, y


def _kpk_core(rng, level):
    """Dua bilangan yang tidak saling membagi, supaya KPK-nya tidak sepele."""
    lo, hi = (2, 9) if level == 1 else (4, 15) if level == 2 else (3, 12)
    while True:
        a, b = rng.randint(lo, hi), rng.randint(lo, hi)
        if a != b and a % b != 0 and b % a != 0:
            break
    big, small = max(a, b), min(a, b)
    multiples, m = [], big
    while m % small != 0:
        multiples.append(m)
        m += big
    multiples.append(m)
    L = m
    steps = [f"Cari kelipatan {big} sampai ada yang habis dibagi {small}: {_lst(multiples)}.",
             f"{L} ÷ {small} = {L // small} (habis dibagi). Jadi KPK dari {a} dan {b} adalah {L}."]
    expr = f"next(m for m in range(1, 100000) if m % {a} == 0 and m % {b} == 0)"
    return a, b, L, steps, expr


def _fpb_core(rng, level):
    """Bilangan dibuat dari g x (dua bilangan yang saling prima), jadi FPB-nya pasti g."""
    if level == 1:
        g, (x, y) = rng.randint(2, 4), _coprime_pair(rng, 2, 5)
    elif level == 2:
        g, (x, y) = rng.randint(3, 8), _coprime_pair(rng, 2, 6)
    else:
        g, (x, y) = rng.randint(2, 12), _coprime_pair(rng, 2, 6)
    a, b = g * x, g * y
    fa, fb = _factors(a), _factors(b)
    common = [d for d in fa if d in fb]
    steps = [f"Faktor dari {a}: {_lst(fa)}.",
             f"Faktor dari {b}: {_lst(fb)}.",
             f"Faktor yang sama: {_lst(common)}. Yang terbesar adalah {g}, jadi FPB = {g}."]
    expr = f"max(d for d in range(1, {a} + 1) if {a} % d == 0 and {b} % d == 0)"
    return a, b, g, steps, expr


KPK_CTX = [
    lambda a, b: f"Lampu merah menyala setiap {a} detik dan lampu biru setiap {b} detik. Keduanya baru saja menyala bersamaan. Berapa detik lagi keduanya menyala bersamaan?",
    lambda a, b: f"Dito berenang setiap {a} hari sekali dan Beni setiap {b} hari sekali. Hari ini mereka berenang bersama. Berapa hari lagi mereka berenang bersama lagi?",
    lambda a, b: f"Bus A berangkat setiap {a} menit dan bus B setiap {b} menit dari terminal yang sama. Keduanya baru saja berangkat bersamaan. Berapa menit lagi mereka berangkat bersamaan?",
]
FPB_CTX = [
    lambda a, b: f"Ibu punya {a} permen dan {b} cokelat. Semuanya dibagi sama rata ke beberapa kantong tanpa sisa. Paling banyak berapa kantong yang bisa dibuat?",
    lambda a, b: f"Pita merah {a} cm dan pita biru {b} cm dipotong menjadi potongan sama panjang tanpa sisa. Berapa cm panjang potongan terpanjang?",
    lambda a, b: f"Ada {a} buku dan {b} pensil yang dibagikan sama rata kepada beberapa anak tanpa sisa. Paling banyak berapa anak yang bisa menerima?",
]


def q_kpk_fpb(rng, level):
    kind = rng.choice(["kpk", "fpb"])
    if kind == "kpk":
        a, b, ans, steps, expr = _kpk_core(rng, level)
        prompt = (rng.choice(KPK_CTX)(a, b) if level == 3
                  else f"Tentukan KPK dari {a} dan {b}.")
        if level == 3:
            steps = ["Soal ini mencari KPK (kelipatan persekutuan terkecil)."] + steps
    else:
        a, b, ans, steps, expr = _fpb_core(rng, level)
        prompt = (rng.choice(FPB_CTX)(a, b) if level == 3
                  else f"Tentukan FPB dari {a} dan {b}.")
        if level == 3:
            steps = ["Soal ini mencari FPB (faktor persekutuan terbesar)."] + steps
    if kind == "kpk":
        hints = ["KPK adalah kelipatan yang sama dan paling kecil dari kedua bilangan.",
                 "Tulis kelipatan bilangan yang lebih besar satu per satu, lalu cek mana yang habis "
                 "dibagi bilangan yang lebih kecil."]
        key = "Kata kunci \"bersamaan lagi\" artinya mencari KPK."
    else:
        hints = ["FPB adalah faktor yang sama dan paling besar dari kedua bilangan.",
                 "Tulis semua faktor dari kedua bilangan, lalu cari yang sama dan paling besar."]
        key = "Kata kunci \"dibagi sama rata tanpa sisa\" atau \"terpanjang\" artinya mencari FPB."
    if level == 3:
        hints.insert(0, key)
    return _input_q(prompt, Fraction(ans), s(ans), steps, {"expr": expr}, False,
                    "Tulis angkanya saja", hints=hints)


# ---------------------------------------------------------------- 6. Persen
def rp(n):
    """12000 -> 'Rp12.000' (titik sebagai pemisah ribuan)."""
    return "Rp" + f"{n:,}".replace(",", ".")


def _pct_of(rng, level):
    pcts = [10, 20, 25, 50, 75] if level == 1 else [5, 15, 30, 40, 60, 80, 90]
    p = rng.choice(pcts)
    base = 20 * rng.randint(1, 10 if level == 1 else 15)  # kelipatan 20 -> hasil selalu bulat
    ans = p * base // 100
    steps = [f"{p}% = {tok(p, 100)}.",
             f"{tok(p, 100)} × {base} = {ans}."]
    return _input_q(f"Berapa {p}% dari {base}?", Fraction(ans), s(ans), steps,
                    {"expr": f"Fraction({p}, 100) * {base}"}, False, "Tulis angkanya saja")


def _frac_to_pct(rng, level):
    d = rng.choice([2, 4, 5, 10] if level <= 2 else [20, 25, 50])
    while True:
        n = rng.randint(1, d - 1)
        if gcd(n, d) == 1:
            break
    ans = n * 100 // d
    steps = [f"Kalikan dengan 100%: {tok(n, d)} × 100% = {tok(n * 100, d)}%.",
             f"{n * 100} ÷ {d} = {ans}, jadi {tok(n, d)} = {ans}%."]
    return _input_q(f"Tulis {tok(n, d)} sebagai persen (%).", Fraction(ans), f"{ans}%", steps,
                    {"expr": f"Fraction({n}, {d}) * 100"}, False, "Contoh: 25")


def _discount(rng, level):
    p = rng.choice([10, 20, 25, 50])
    price = 10000 * rng.randint(2, 20)
    cut = price * p // 100
    ans = price - cut
    item = rng.choice(["buku gambar", "tas sekolah", "sepatu", "mainan"])
    steps = [f"Potongan harga = {p}% × {rp(price)} = {rp(cut)}.",
             f"Harga setelah diskon = {rp(price)} − {rp(cut)} = {rp(ans)}."]
    return _input_q(f"Harga sebuah {item} {rp(price)}. Toko memberi diskon {p}%. Berapa rupiah yang harus dibayar?",
                    Fraction(ans), rp(ans), steps,
                    {"expr": f"{price} * (1 - Fraction({p}, 100))"}, False, "Contoh: 15000")


def _score_pct(rng, level):
    total = rng.choice([20, 25, 50, 100])
    right = rng.randint(max(1, total // 5), total - 1)
    ans = right * 100 // total
    name = rng.choice(["Dina", "Raka", "Sari", "Bayu"])
    steps = [f"Persen = benar ÷ total × 100%.",
             f"{tok(right, total)} × 100% = {ans}%."]
    return _input_q(f"Dari {total} soal, {name} menjawab {right} soal dengan benar. Berapa persen jawaban benar {name}?",
                    Fraction(ans), f"{ans}%", steps,
                    {"expr": f"Fraction({right}, {total}) * 100"}, False, "Contoh: 80")


def _pct_grid(rng, level):
    """Bergambar: kotak 10 x 10, berapa persen yang diarsir?"""
    k = rng.choice([10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90] if level == 1
                   else [5, 12, 15, 35, 45, 55, 65, 85, 95])
    return _input_q("Gambar terdiri dari 100 kotak kecil. Berapa persen kotak yang diarsir?",
                    Fraction(k), f"{k}%",
                    [f"Seluruhnya ada 100 kotak, dan {k} kotak diarsir.",
                     f"{k} dari 100 kotak sama dengan {k}%."],
                    {"expr": f"Fraction({k}, 100) * 100"}, False, "Contoh: 25",
                    visual={"kind": "grid", "rows": 10, "cols": 10, "shaded": k})


def q_percent(rng, level):
    if level == 1:
        fn = rng.choice([_pct_of, _pct_grid, _frac_to_pct])
    elif level == 2:
        fn = rng.choice([_pct_of, _frac_to_pct, _score_pct, _pct_grid])
    else:
        fn = rng.choice([_discount, _score_pct, _frac_to_pct])
    return fn(rng, level)


# ---------------------------------------------------------------- 7. Keliling dan Luas
def _geo(rng, level):
    unit = rng.choice(["cm", "m"])
    return unit, f"{unit}²"


def _g_sq_perimeter(rng, level):
    unit, _ = _geo(rng, level)
    a = rng.randint(3, 12 if level == 1 else 25)
    ans = 4 * a
    return _input_q(f"Sebuah persegi memiliki panjang sisi {a} {unit}. Berapa keliling persegi itu (dalam {unit})?",
                    Fraction(ans), f"{ans} {unit}",
                    [f"Keliling persegi = 4 × sisi = 4 × {a} = {ans}."],
                    {"expr": f"{a} + {a} + {a} + {a}"}, False, "Tulis angkanya saja")


def _g_sq_area(rng, level):
    _, unit2 = _geo(rng, level)
    unit = unit2[:-1]
    a = rng.randint(3, 12 if level == 1 else 25)
    ans = a * a
    return _input_q(f"Sebuah persegi memiliki panjang sisi {a} {unit}. Berapa luas persegi itu (dalam {unit2})?",
                    Fraction(ans), f"{ans} {unit2}",
                    [f"Luas persegi = sisi × sisi = {a} × {a} = {ans}."],
                    {"expr": f"{a} * {a}"}, False, "Tulis angkanya saja")


def _g_rect_perimeter(rng, level):
    unit, _ = _geo(rng, level)
    while True:
        p, l = rng.randint(4, 15 if level == 1 else 30), rng.randint(2, 12 if level == 1 else 20)
        if p > l:
            break
    ans = 2 * (p + l)
    return _input_q(f"Sebuah persegi panjang berukuran panjang {p} {unit} dan lebar {l} {unit}. Berapa kelilingnya (dalam {unit})?",
                    Fraction(ans), f"{ans} {unit}",
                    [f"Keliling = 2 × (panjang + lebar) = 2 × ({p} + {l}) = 2 × {p + l} = {ans}."],
                    {"expr": f"{p} + {l} + {p} + {l}"}, False, "Tulis angkanya saja")


def _g_rect_area(rng, level):
    _, unit2 = _geo(rng, level)
    unit = unit2[:-1]
    while True:
        p, l = rng.randint(4, 15 if level == 1 else 30), rng.randint(2, 12 if level == 1 else 20)
        if p > l:
            break
    ans = p * l
    return _input_q(f"Sebuah persegi panjang berukuran panjang {p} {unit} dan lebar {l} {unit}. Berapa luasnya (dalam {unit2})?",
                    Fraction(ans), f"{ans} {unit2}",
                    [f"Luas = panjang × lebar = {p} × {l} = {ans}."],
                    {"expr": f"{p} * {l}"}, False, "Tulis angkanya saja")


def _g_triangle_area(rng, level):
    _, unit2 = _geo(rng, level)
    unit = unit2[:-1]
    while True:
        a, t = rng.randint(4, 20), rng.randint(3, 16)
        if (a * t) % 2 == 0:
            break
    ans = a * t // 2
    return _input_q(f"Sebuah segitiga memiliki alas {a} {unit} dan tinggi {t} {unit}. Berapa luasnya (dalam {unit2})?",
                    Fraction(ans), f"{ans} {unit2}",
                    [f"Luas segitiga = ½ × alas × tinggi = ½ × {a} × {t}.",
                     f"{a} × {t} = {a * t}, lalu ÷ 2 = {ans}."],
                    {"expr": f"Fraction({a} * {t}, 2)"}, False, "Tulis angkanya saja")


def _g_trapezoid_area(rng, level):
    _, unit2 = _geo(rng, level)
    unit = unit2[:-1]
    while True:
        a, b, t = rng.randint(3, 14), rng.randint(5, 20), rng.randint(2, 12)
        if a < b and ((a + b) * t) % 2 == 0:
            break
    ans = (a + b) * t // 2
    return _input_q(f"Sebuah trapesium memiliki sisi sejajar {a} {unit} dan {b} {unit}, dengan tinggi {t} {unit}. Berapa luasnya (dalam {unit2})?",
                    Fraction(ans), f"{ans} {unit2}",
                    [f"Luas trapesium = ½ × (jumlah sisi sejajar) × tinggi = ½ × ({a} + {b}) × {t}.",
                     f"({a} + {b}) × {t} = {(a + b) * t}, lalu ÷ 2 = {ans}."],
                    {"expr": f"Fraction(({a} + {b}) * {t}, 2)"}, False, "Tulis angkanya saja")


def _g_sq_side_from_perimeter(rng, level):
    unit, _ = _geo(rng, level)
    a = rng.randint(4, 30)
    k = 4 * a
    return _input_q(f"Keliling sebuah persegi adalah {k} {unit}. Berapa panjang sisinya (dalam {unit})?",
                    Fraction(a), f"{a} {unit}",
                    [f"Keliling = 4 × sisi, jadi sisi = keliling ÷ 4 = {k} ÷ 4 = {a}."],
                    {"expr": f"next(x for x in range(1, 1000) if x + x + x + x == {k})"}, False,
                    "Tulis angkanya saja")


def _g_rect_width_from_area(rng, level):
    _, unit2 = _geo(rng, level)
    unit = unit2[:-1]
    l = rng.randint(3, 15)
    p = rng.randint(l + 1, 25)
    area = p * l
    return _input_q(f"Luas sebuah persegi panjang adalah {area} {unit2} dan panjangnya {p} {unit}. Berapa lebarnya (dalam {unit})?",
                    Fraction(l), f"{l} {unit}",
                    [f"Luas = panjang × lebar, jadi lebar = luas ÷ panjang = {area} ÷ {p} = {l}."],
                    {"expr": f"next(x for x in range(1, 1000) if {p} * x == {area})"}, False,
                    "Tulis angkanya saja")


def _g_circle(rng, level):
    """Lingkaran dengan jari-jari kelipatan 7 dan pi = 22/7, supaya hasilnya bulat."""
    unit, unit2 = _geo(rng, level)
    r = rng.choice([7, 14, 21])
    if rng.random() < 0.5:
        ans = 2 * 22 * r // 7
        return _input_q(f"Sebuah lingkaran berjari-jari {r} {unit}. Berapa kelilingnya (dalam {unit}, gunakan π = {{22/7}})?",
                        Fraction(ans), f"{ans} {unit}",
                        [f"Keliling = 2 × π × r = 2 × {{22/7}} × {r}.",
                         f"{r} ÷ 7 = {r // 7}, lalu 2 × 22 × {r // 7} = {ans}."],
                        {"expr": f"2 * Fraction(22, 7) * {r}"}, False, "Tulis angkanya saja")
    ans = 22 * r * r // 7
    return _input_q(f"Sebuah lingkaran berjari-jari {r} {unit}. Berapa luasnya (dalam {unit2}, gunakan π = {{22/7}})?",
                    Fraction(ans), f"{ans} {unit2}",
                    [f"Luas = π × r × r = {{22/7}} × {r} × {r}.",
                     f"{r} ÷ 7 = {r // 7}, lalu 22 × {r // 7} × {r} = {ans}."],
                    {"expr": f"Fraction(22, 7) * {r} * {r}"}, False, "Tulis angkanya saja")


def _g_grid_area(rng, level):
    """Bergambar: luas bangun dari jumlah kotak."""
    r, c = rng.randint(2, 5), rng.randint(3, 8)
    return _input_q("Setiap kotak pada gambar luasnya 1 cm². Berapa luas seluruh gambar (dalam cm²)?",
                    Fraction(r * c), f"{r * c} cm²",
                    [f"Gambar terdiri dari {r} baris dan {c} kolom kotak.",
                     f"Banyak kotak = {r} × {c} = {r * c}, jadi luasnya {r * c} cm²."],
                    {"expr": f"{r} * {c}"}, False, "Tulis angkanya saja",
                    visual={"kind": "grid", "rows": r, "cols": c})


def _g_grid_perimeter(rng, level):
    """Bergambar: keliling bangun dari jumlah kotak."""
    r, c = rng.randint(2, 5), rng.randint(3, 8)
    ans = 2 * (r + c)
    return _input_q("Setiap sisi kotak pada gambar panjangnya 1 cm. Berapa keliling seluruh gambar (dalam cm)?",
                    Fraction(ans), f"{ans} cm",
                    [f"Panjang gambar {c} cm dan lebarnya {r} cm.",
                     f"Keliling = 2 × ({c} + {r}) = {ans} cm."],
                    {"expr": f"{c} + {r} + {c} + {r}"}, False, "Tulis angkanya saja",
                    visual={"kind": "grid", "rows": r, "cols": c})


def q_geometry(rng, level):
    if level == 1:
        fn = rng.choice([_g_sq_perimeter, _g_sq_area, _g_rect_perimeter, _g_rect_area,
                         _g_grid_area, _g_grid_perimeter])
    elif level == 2:
        fn = rng.choice([_g_rect_perimeter, _g_rect_area, _g_triangle_area, _g_sq_side_from_perimeter,
                         _g_grid_area])
    else:
        fn = rng.choice([_g_trapezoid_area, _g_circle, _g_rect_width_from_area, _g_triangle_area])
    return fn(rng, level)


# ---------------------------------------------------------------- registry
TOPICS = {
    "bilangan-bulat": {
        "title": "Operasi Bilangan Bulat",
        "desc": "Tambah, kurang, kali, bagi dengan bilangan negatif",
        "fn": q_integer,
    },
    "pecahan": {
        "title": "Pecahan",
        "desc": "Pecahan senilai, penjumlahan, pengurangan, perkalian, soal cerita",
        "fn": q_fraction,
    },
    "persamaan-linear": {
        "title": "Persamaan Linear",
        "desc": "Mencari nilai x dari persamaan satu variabel",
        "fn": q_linear,
    },
    "pertidaksamaan": {
        "title": "Pertidaksamaan",
        "desc": "Menyelesaikan pertidaksamaan linear (awas tanda yang dibalik!)",
        "fn": q_inequality,
    },
    "kpk-fpb": {
        "title": "KPK dan FPB",
        "desc": "Kelipatan dan faktor persekutuan, termasuk soal cerita",
        "fn": q_kpk_fpb,
    },
    "persen": {
        "title": "Persen",
        "desc": "Menghitung persen, mengubah pecahan ke persen, dan soal diskon",
        "fn": q_percent,
    },
    "keliling-luas": {
        "title": "Keliling dan Luas",
        "desc": "Persegi, persegi panjang, segitiga, trapesium, dan lingkaran",
        "fn": q_geometry,
    },
}


def list_topics():
    return [{"id": k, "title": v["title"], "desc": v["desc"]} for k, v in TOPICS.items()]


MODES = ("input", "choice", "mixed")
MAX_LEVEL = 3
GENERIC_HINT = "Baca soalnya pelan-pelan, lalu kerjakan langkah demi langkah."


# ---------------------------------------------------------------- pilihan ganda otomatis
def _distractors(ans, rng):
    """Jawaban salah yang masuk akal: salah hitung kecil, tanda terbalik, pembilang/penyebut tertukar."""
    if ans.denominator == 1:
        a = int(ans)
        raw = [a + 1, a - 1, a + 2, a - 2, a + 5, a - 5, a + 10, a - 10, a * 2, -a]
        if a != 0 and a % 2 == 0:
            raw.append(a // 2)
        if abs(a) >= 10:
            raw.append(int(str(abs(a))[::-1]) * (1 if a > 0 else -1))  # angka tertukar
        cands = [Fraction(v) for v in raw]
    else:
        n, d = ans.numerator, ans.denominator
        cands = [Fraction(n + 1, d), Fraction(n, d + 1), Fraction(d, n), Fraction(n + 1, d + 1)]
        if n > 1:
            cands.append(Fraction(n - 1, d))
        if d > 2:
            cands.append(Fraction(n, d - 1))
        if n < d:
            cands.append(Fraction(d - n, d))  # lupa: yang dicari bagian sisanya
    out, seen = [], set()
    for v in cands:
        if v == ans or v in seen or (ans > 0 and v <= 0):
            continue
        seen.add(v)
        out.append(v)
    rng.shuffle(out)
    k = 3
    while len(out) < 3:  # cadangan, hampir tidak pernah terpakai
        for v in (ans + k, ans + k * 10):
            if v not in seen and v != ans and v > 0:
                seen.add(v)
                out.append(v)
        k += 1
    return out


def _fmt_like(text, ans, v):
    """Tulis nilai v dengan gaya yang sama seperti kunci jawaban ('x = 3', '24 cm²', '25%', 'Rp60.000')."""
    if text.startswith("Rp"):
        return rp(int(v))
    if ans.denominator == 1:
        return text.replace(s(int(ans)), s(int(v)), 1)
    return fr_text(v)


def make_choice(q, rng):
    """Ubah soal isian jadi pilihan ganda (4 opsi). Soal yang sudah pilihan ganda dibiarkan."""
    if q["type"] == "choice":
        return q
    ans, key = q["answer"], q["answer_text"]
    texts = [key]
    for v in _distractors(ans, rng):
        t = _fmt_like(key, ans, v)
        if t not in texts:
            texts.append(t)
        if len(texts) == 4:
            break
    if len(texts) < 4:
        return q
    rng.shuffle(texts)
    c = dict(q)
    c.update(type="choice", options=texts, answer=texts.index(key), answer_value=ans,
             placeholder=None, require_simplest=False)
    return c


# ---------------------------------------------------------------- membuat soal
def generate_question(topic, level, rng=None, mode="input"):
    """Satu soal. mode: 'input' (isian), 'choice' (pilihan ganda), 'mixed' (campur)."""
    if mode not in MODES:
        raise ValueError(f"mode tidak valid: {mode}")
    rng = rng or random.Random()
    q = TOPICS[topic]["fn"](rng, level)
    q["level"] = level
    q.setdefault("visual", None)
    if not q.get("hints"):
        q["hints"] = [GENERIC_HINT]
    if q["type"] == "input" and (mode == "choice" or (mode == "mixed" and rng.random() < 0.5)):
        q = make_choice(q, rng)
    return q


def _qkey(q):
    return q["prompt"] + "|" + json.dumps(q.get("visual"), sort_keys=True)


def generate_set(topic, count=10, rng=None, mode="input"):
    """Satu set soal. Kesulitan naik bertahap (level 1 -> 3), soal tidak kembar."""
    rng = rng or random.Random()
    out, seen = [], set()
    for i in range(count):
        level = 1 + (i * MAX_LEVEL) // count
        for _ in range(30):
            q = generate_question(topic, level, rng, mode)
            if _qkey(q) not in seen:
                break
        seen.add(_qkey(q))
        out.append(q)
    return out


# ---------------------------------------------------------------- kesulitan adaptif
def adapt_level(level, history):
    """Aturan sederhana: 3 benar berturut-turut -> naik, 2 salah berturut-turut -> turun.

    history = hasil (True/False) sejak level terakhir berubah, yang terbaru di akhir.
    Mengembalikan (level_baru, history_baru, perubahan) dengan perubahan 'up' / 'down' / None.
    History dikosongkan setiap level berubah, supaya hasil lama tidak dihitung dua kali.
    """
    h = [bool(x) for x in history][-3:]
    if len(h) >= 3 and all(h) and level < MAX_LEVEL:
        return level + 1, [], "up"
    if len(h) >= 2 and not any(h[-2:]) and level > 1:
        return level - 1, [], "down"
    return level, h, None


def public_view(q, qid):
    """Bagian soal yang boleh dikirim ke browser (tanpa kunci jawaban dan isi petunjuk)."""
    view = {
        "id": qid,
        "type": q["type"],
        "prompt": q["prompt"],
        "level": q.get("level"),
        "hint_count": len(q.get("hints", [])),
        "visual": q.get("visual"),
    }
    if q["type"] == "choice":
        view["options"] = q["options"]
    else:
        view["placeholder"] = q["placeholder"]
    return view


# ---------------------------------------------------------------- pengecek jawaban
_MIXED = re.compile(r"(-?)(\d+)\s+(\d+)\s*/\s*(\d+)")
_FRAC = re.compile(r"(-?)(\d+)\s*/\s*(\d+)")
_NUM = re.compile(r"(-?)(\d+)(?:\.(\d{1,4}))?")


def parse_number(text):
    """Teks siswa -> (nilai Fraction, bentuk, sudah_sederhana) atau None.

    Menerima: "3", "-5", "1/2", "2/4", "0,5", "0.5", "1 1/2", "x = 3",
    "25%", "Rp60.000", "60.000" (titik sebagai pemisah ribuan, gaya Indonesia).
    """
    if not isinstance(text, str) or len(text) > 40:
        return None
    t = text.strip().lower().replace(MINUS, "-")
    t = re.sub(r"^x\s*=\s*", "", t)
    t = re.sub(r"^rp\.?\s*", "", t)
    t = re.sub(r"\s*%$", "", t)
    if re.fullmatch(r"-?[1-9]\d{0,2}(\.\d{3})+", t):  # 60.000 -> 60000
        t = t.replace(".", "")
    t = t.replace(",", ".")

    m = _MIXED.fullmatch(t)
    if m:
        sign, w, n, d = m.group(1), int(m.group(2)), int(m.group(3)), int(m.group(4))
        if d == 0:
            return None
        val = w + Fraction(n, d)
        return (-val if sign else val), "mixed", gcd(n, d) == 1

    m = _FRAC.fullmatch(t)
    if m:
        sign, n, d = m.group(1), int(m.group(2)), int(m.group(3))
        if d == 0:
            return None
        val = Fraction(n, d)
        return (-val if sign else val), "fraction", gcd(n, d) == 1

    m = _NUM.fullmatch(t)
    if m:
        val = Fraction(m.group(2) + ("." + m.group(3) if m.group(3) else ""))
        return (-val if m.group(1) else val), ("decimal" if m.group(3) else "integer"), True

    return None


def check_answer(q, user_answer):
    """Mengembalikan 'correct' | 'wrong' | 'not_simplified' | 'invalid'."""
    if q["type"] == "choice":
        if (isinstance(user_answer, bool) or not isinstance(user_answer, int)
                or not 0 <= user_answer < len(q["options"])):
            return "invalid"
        return "correct" if user_answer == q["answer"] else "wrong"

    parsed = parse_number(user_answer)
    if parsed is None:
        return "invalid"
    value, form, reduced = parsed
    if value != q["answer"]:
        return "wrong"
    if q["require_simplest"] and form in ("fraction", "mixed") and not reduced:
        return "not_simplified"
    return "correct"
