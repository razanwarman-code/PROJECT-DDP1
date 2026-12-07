"""Question generator + pengecek jawaban untuk web latihan matematika.

Hanya memakai pustaka standar Python.

Tampilan pecahan di soal memakai token "{pembilang/penyebut}", misalnya "{1/2}".
Frontend mengubah token itu menjadi pecahan bersusun.

Tingkat kesulitan naik otomatis dalam satu set soal: ~40% level 1, ~30% level 2,
~30% level 3.
"""
import random
import re
from fractions import Fraction
from functools import partial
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
             placeholder="Jawabanmu"):
    return {
        "type": "input",
        "prompt": prompt,
        "answer": answer,  # Fraction
        "answer_text": answer_text,
        "steps": steps,
        "require_simplest": require_simplest,
        "placeholder": placeholder,
        "meta": meta,  # dipakai unit test, tidak dikirim ke browser
    }


# ---------------------------------------------------------------- 1. bilangan bulat
def _int_q(prompt, ans, steps, expr):
    return _input_q(f"{prompt} = ?", Fraction(ans), s(ans), steps, {"expr": expr},
                    False, "Jawabanmu (contoh: -5)")


def q_integer(rng, level, force=None):
    """force: paksa satu operasi saja ("+", "−", "×", "÷") untuk latihan per operasi di Map Belajar."""
    a = b = None
    if force:
        op = force
        if op in ("+", "−"):
            lim = {1: 10, 2: 25, 3: 50}[level]
            a, b = _nonzero(rng, -lim, lim), _nonzero(rng, -lim, lim)
        elif op == "×":
            lim = {1: 6, 2: 9, 3: 12}[level]
            a, b = _nonzero(rng, -lim, lim), _nonzero(rng, -lim, lim)
    elif level == 1:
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
        m = {1: 5, 2: 9}.get(level, 12)
        b = _nonzero(rng, -m, m)
        q = _nonzero(rng, -m, m)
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


def q_missing(rng, level, force=None):
    """Bilangan yang hilang: 5 + ? = 3, ? − 4 = 7, −3 × ? = 12, ? ÷ 2 = −6 ..."""
    op = force or rng.choice({1: ["+", "−"], 2: ["+", "−", "×"], 3: ["+", "−", "×", "÷"]}[level])
    lim = {1: 10, 2: 25, 3: 50}[level]
    mlim = {1: 6, 2: 9, 3: 12}[level]
    first = rng.random() < 0.5            # True: "? op b = c", False: "a op ? = c"

    if op in ("+", "−"):
        k, x = _nonzero(rng, -lim, lim), _nonzero(rng, -lim, lim)   # k = bilangan yang diketahui
        if op == "+":
            c = k + x
            if first:
                steps = [f"Lawan dari penjumlahan adalah pengurangan: ? = {s(c)} − {sp(k)}.", f"? = {s(c - k)}."]
                prompt = f"? + {sp(k)} = {s(c)}"
            else:
                steps = [f"Lawan dari penjumlahan adalah pengurangan: ? = {s(c)} − {sp(k)}.", f"? = {s(c - k)}."]
                prompt = f"{s(k)} + ? = {s(c)}"
            expr = f"({c}) - ({k})"
        elif first:   # ? − k = c  ->  ? = c + k
            c = x - k
            prompt = f"? − {sp(k)} = {s(c)}"
            steps = [f"Lawan dari pengurangan adalah penjumlahan: ? = {s(c)} + {sp(k)}.", f"? = {s(c + k)}."]
            expr = f"({c}) + ({k})"
        else:         # k − ? = c  ->  ? = k − c
            c = k - x
            prompt = f"{s(k)} − ? = {s(c)}"
            steps = [f"Pindahkan: ? = {s(k)} − {sp(c)}.", f"? = {s(k - c)}."]
            expr = f"({k}) - ({c})"
    elif op == "×":
        k, x = _nonzero(rng, -mlim, mlim), _nonzero(rng, -mlim, mlim)
        c = k * x
        prompt = f"? × {sp(k)} = {s(c)}" if first else f"{s(k)} × ? = {s(c)}"
        steps = [f"Lawan dari perkalian adalah pembagian: ? = {s(c)} ÷ {sp(k)}.", f"? = {s(x)}."]
        expr = f"({c}) / ({k})"
    else:             # ÷
        if first:     # ? ÷ k = c  ->  ? = c × k
            k, c = _nonzero(rng, -mlim, mlim), _nonzero(rng, -mlim, mlim)
            x = c * k
            prompt = f"? ÷ {sp(k)} = {s(c)}"
            steps = [f"Lawan dari pembagian adalah perkalian: ? = {s(c)} × {sp(k)}.", f"? = {s(x)}."]
            expr = f"({c}) * ({k})"
        else:         # k ÷ ? = c  ->  ? = k ÷ c
            x, c = _nonzero(rng, -mlim, mlim), _nonzero(rng, -mlim, mlim)
            k = x * c
            prompt = f"{s(k)} ÷ ? = {s(c)}"
            steps = [f"Pindahkan: ? = {s(k)} ÷ {sp(c)}.", f"? = {s(x)}."]
            expr = f"({k}) / ({c})"
    return _input_q(prompt, Fraction(x), s(x), steps, {"expr": expr}, False, "Jawabanmu (contoh: -5)")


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
    return _input_q(f"{tok(a, d)} + {tok(b, d)} = ?", ans, fr_text(ans), steps,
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
    return _input_q(f"{ft(a)} + {ft(b)} = ?", ans, fr_text(ans), steps,
                    {"expr": expr}, True, "Contoh: 3/4")


def _f_sub_diff(rng, level):
    a, b, ans, steps, expr = _addsub(rng, level, "−")
    return _input_q(f"{ft(a)} − {ft(b)} = ?", ans, fr_text(ans), steps,
                    {"expr": expr}, True, "Contoh: 3/4")


def _f_mul(rng, level):
    a, b = _proper(rng, LV[level][0]), _proper(rng, LV[level][0])
    raw_n, raw_d = a.numerator * b.numerator, a.denominator * b.denominator
    ans = a * b
    steps = [f"Kalikan pembilang: {a.numerator} × {b.numerator} = {raw_n}.",
             f"Kalikan penyebut: {a.denominator} × {b.denominator} = {raw_d}."] + _simp(raw_n, raw_d, ans)
    return _input_q(f"{ft(a)} × {ft(b)} = ?", ans, fr_text(ans), steps,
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


_FRACTION_POOLS = {
    1: [_f_equiv, _f_add_same, _f_simplify],
    2: [_f_add_diff, _f_sub_diff, _f_simplify, _f_equiv],
    3: [_f_add_diff, _f_sub_diff, _f_mul, _f_word_add, _f_word_sub],
}


def q_fraction(rng, level):
    return rng.choice(_FRACTION_POOLS[level])(rng, level)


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


def q_linear(rng, level, force_level=None):
    level = force_level or level
    if level == 1:
        if rng.random() < 0.5:  # x + b = c
            x0 = _nonzero(rng, -9, 12)
            b = _nonzero(rng, -12, 12)
            c = x0 + b
            steps = [_move_const_step(b, c) + f"x = {s(c)} {'−' if b > 0 else '+'} {abs(b)} = {s(x0)}"]
            lhs, rhs = (1, b), (0, c)
            prompt = f"{lin(1, b)} = {s(c)}, maka x = ?"
        else:  # ax = c
            a = rng.randint(2, 9)
            x0 = _nonzero(rng, -9, 9)
            c = a * x0
            steps = [f"Bagi kedua ruas dengan {a}: x = {s(c)} ÷ {a} = {s(x0)}"]
            lhs, rhs = (a, 0), (0, c)
            prompt = f"{a}x = {s(c)}, maka x = ?"
    elif level == 2:
        a = rng.randint(2, 9)
        x0 = _nonzero(rng, -8, 10)
        b = _nonzero(rng, -15, 15)
        c = a * x0 + b
        steps = [_move_const_step(b, c) + f"{a}x = {s(c - b)}",
                 f"Bagi kedua ruas dengan {a}: x = {s(c - b)} ÷ {a} = {s(x0)}"]
        lhs, rhs = (a, b), (0, c)
        prompt = f"{lin(a, b)} = {s(c)}, maka x = ?"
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
        prompt = f"{lin(a, b)} = {lin(c, d)}, maka x = ?"
    return _input_q(prompt, Fraction(x0), f"x = {s(x0)}", steps,
                    {"kind": "linear", "lhs": lhs, "rhs": rhs}, False, "x = ?")


# ---------------------------------------------------------------- 4. pertidaksamaan
FLIP = {"<": ">", ">": "<", "≤": "≥", "≥": "≤"}
TOGGLE = {"<": "≤", "≤": "<", ">": "≥", "≥": ">"}


def q_inequality(rng, level, neg=None):
    """neg=True: koefisien x negatif (tanda dibalik); neg=False: koefisien positif; None: campuran."""
    sym = rng.choice(list(FLIP))
    if neg is True:
        a = -rng.randint(2, 6)
    elif neg is False:
        a = 1 if level == 1 else rng.randint(2, 6)
    elif level == 1:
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
        "prompt": f"{lin(a, b)} {sym} {s(c)}",
        "options": options,
        "answer": options.index(correct),
        "answer_text": correct,
        "steps": steps,
        "require_simplest": False,
        "placeholder": None,
        "meta": {"kind": "ineq", "a": a, "b": b, "sym": sym, "c": c},
    }


# ---------------------------------------------------------------- 5. persentase
# Uang ditulis dalam "ribu rupiah" (150 = Rp150.000) supaya siswa tidak perlu mengetik titik
# ribuan: "170.000" akan terbaca sebagai desimal 170 oleh parse_number().
PCT_L1 = [10, 20, 25, 50, 75]
PCT_L2 = [5, 10, 15, 20, 25, 30, 35, 40, 50, 60, 65, 70, 75, 80, 90]
PCT_DEAL = [5, 10, 15, 20, 25, 30, 40, 50]  # persen diskon / untung / rugi
ITEMS = ["sebuah tas", "sepasang sepatu", "sebuah jaket", "sebuah kemeja", "sebuah topi"]
PCT_PLACE = "Angka saja, tanpa tanda %"
RIBU_PLACE = "Angka saja (dalam ribu rupiah)"

PCT_WORD_CTX = [
    lambda p, n: f"Di sebuah sekolah ada {n} siswa. Sebanyak {p}% di antaranya mengikuti ekstrakurikuler. Berapa siswa yang mengikuti ekstrakurikuler?",
    lambda p, n: f"Sebuah toko menyediakan {n} buku. Sebanyak {p}% buku sudah terjual. Berapa buku yang sudah terjual?",
    lambda p, n: f"Sebuah kebun memiliki {n} pohon. Sebanyak {p}% pohon sedang berbuah. Berapa pohon yang sedang berbuah?",
    lambda p, n: f"Doni melempar bola basket {n} kali dan {p}% lemparannya masuk. Berapa kali lemparan yang masuk?",
]


def _pct_q(prompt, ans, steps, tpl, meta, placeholder):
    return _input_q(prompt, Fraction(ans), s(ans), steps,
                    dict(meta, kind="pct", tpl=tpl, positive=True), False, placeholder)


def _p_steps_of(p, n, ans):
    return [f"{p}% berarti {tok(p, 100)}, jadi {p}% dari {n} = {tok(p, 100)} × {n}.",
            f"{tok(p, 100)} × {n} = {ans}."]


def _p_of(rng, level):
    p = rng.choice(PCT_L1 if level == 1 else PCT_L2)
    n = 20 * rng.randint(1, 10 if level == 1 else 20)
    ans = n * p // 100
    return _pct_q(f"{p}% dari {n} = ?", ans, _p_steps_of(p, n, ans), "pct_of",
                  {"p": p, "n": n}, "Isi angkanya")


def _p_of_word(rng, level):
    p = rng.choice(PCT_L2)
    n = 20 * rng.randint(2, 20)
    ans = n * p // 100
    return _pct_q(rng.choice(PCT_WORD_CTX)(p, n), ans, _p_steps_of(p, n, ans), "pct_of_word",
                  {"p": p, "n": n}, "Isi angkanya")


def _p_which(rng, level):
    p = rng.choice(PCT_L1 if level == 1 else PCT_L2)
    n = 20 * rng.randint(1, 10 if level == 1 else 20)
    part = n * p // 100
    steps = ["Persen = bagian ÷ keseluruhan × 100%.",
             f"{tok(part, n)} × 100% = {p}%."]
    return _pct_q(f"{part} adalah berapa persen dari {n}?", p, steps, "pct_which",
                  {"part": part, "whole": n}, PCT_PLACE)


def _p_whole(rng, level):
    p = rng.choice(PCT_L2)
    n = 20 * rng.randint(1, 20)
    part = n * p // 100
    steps = [f"{p}% dari bilangan itu = {part}, jadi bilangan = {part} × 100 ÷ {p}.",
             f"{part} × 100 ÷ {p} = {part * 100} ÷ {p} = {n}."]
    return _pct_q(f"{p}% dari suatu bilangan adalah {part}. Bilangan itu = ?", n, steps,
                  "pct_whole", {"p": p, "part": part}, "Isi angkanya")


def _p_discount(rng, level):
    item = rng.choice(ITEMS)
    price = 20 * rng.randint(2, 10 if level == 2 else 20)  # ribu rupiah
    p = rng.choice(PCT_DEAL)
    cut = price * p // 100
    ask = "cut" if level == 2 else rng.choice(["pay", "cut"])
    steps = [f"Potongan harga = {p}% × {price} = {tok(p, 100)} × {price} = {cut} ribu rupiah."]
    if ask == "pay":
        ans, tail = price - cut, "Berapa ribu rupiah yang harus dibayar?"
        steps.append(f"Harga yang dibayar = {price} − {cut} = {ans} ribu rupiah.")
    else:
        ans, tail = cut, "Berapa ribu rupiah potongan harganya?"
    return _pct_q(f"Harga {item} adalah {price} ribu rupiah. Toko memberi diskon {p}%. {tail}",
                  ans, steps, "pct_discount", {"price": price, "p": p, "ask": ask}, RIBU_PLACE)


def _p_trade(rng, level):
    """Harga beli + persen untung/rugi -> harga jual."""
    item = rng.choice(ITEMS)
    buy = 20 * rng.randint(2, 20)
    p = rng.choice(PCT_DEAL)
    side = rng.choice(["untung", "rugi"])
    delta = buy * p // 100
    sell = buy + delta if side == "untung" else buy - delta
    steps = [f"{side.capitalize()} = {p}% × {buy} = {tok(p, 100)} × {buy} = {delta} ribu rupiah.",
             f"Harga jual = {buy} {'+' if side == 'untung' else '−'} {delta} = {sell} ribu rupiah."]
    prompt = (f"Seorang pedagang membeli {item} seharga {buy} ribu rupiah, lalu menjualnya "
              f"dengan {side} {p}%. Berapa ribu rupiah harga jualnya?")
    return _pct_q(prompt, sell, steps, "pct_trade", {"buy": buy, "p": p, "side": side}, RIBU_PLACE)


def _p_trade_pct(rng, level):
    """Harga beli & harga jual -> persen untung/rugi."""
    item = rng.choice(ITEMS)
    buy = 20 * rng.randint(2, 20)
    p = rng.choice(PCT_DEAL)
    side = rng.choice(["untung", "rugi"])
    delta = buy * p // 100
    sell = buy + delta if side == "untung" else buy - delta
    diff = f"{sell} − {buy}" if side == "untung" else f"{buy} − {sell}"
    steps = [f"{side.capitalize()} = {diff} = {delta} ribu rupiah.",
             f"Persen {side} = {tok(delta, buy)} × 100% = {p}%."]
    prompt = (f"Seorang pedagang membeli {item} seharga {buy} ribu rupiah dan menjualnya "
              f"seharga {sell} ribu rupiah. Berapa persen {side}nya?")
    return _pct_q(prompt, p, steps, "pct_trade_pct", {"buy": buy, "sell": sell, "side": side},
                  PCT_PLACE)


def _p_original(rng, level):
    """Harga setelah diskon -> harga sebelum diskon."""
    item = rng.choice(ITEMS)
    p = rng.choice(PCT_DEAL)
    orig = 20 * rng.randint(2, 20)
    paid = orig - orig * p // 100
    q = 100 - p
    steps = [f"Harga setelah diskon = (100 − {p})% = {q}% dari harga awal.",
             f"{q}% × harga awal = {paid}, jadi harga awal = {paid} × 100 ÷ {q}.",
             f"{paid} × 100 ÷ {q} = {paid * 100} ÷ {q} = {orig}."]
    prompt = (f"Setelah mendapat diskon {p}%, harga {item} menjadi {paid} ribu rupiah. "
              f"Berapa ribu rupiah harga sebelum diskon?")
    return _pct_q(prompt, orig, steps, "pct_original", {"p": p, "paid": paid}, RIBU_PLACE)


_PCT_POOLS = {
    1: [_p_of, _p_which],
    2: [_p_of, _p_which, _p_whole, _p_of_word, _p_discount],
    3: [_p_discount, _p_trade, _p_trade_pct, _p_original],
}


def q_percent(rng, level):
    return rng.choice(_PCT_POOLS[level])(rng, level)


# ---------------------------------------------------------------- 6. keliling dan luas
# meta["shape"] + meta["dims"] cukup untuk menggambar ulang bangunnya (dipakai test).
# Jika ada "unknown", soalnya mencari ukuran yang hilang dari luas/keliling "target".
UNITS = ["cm", "m"]
GEO_OBJ = [  # (kalimat pembuka, benda, satuan, sisi min, sisi maks)
    ("Sebuah kebun", "kebun", "m", 8, 30),
    ("Sebuah lapangan", "lapangan", "m", 10, 40),
    ("Sebuah kolam renang", "kolam renang", "m", 5, 25),
    ("Selembar karton", "karton", "cm", 10, 40),
]
GEO_PLACE = "Isi angkanya (tanpa satuan)"


def _and(items):
    if len(items) == 2:
        return f"{items[0]} dan {items[1]}"
    return ", ".join(items[:-1]) + f", dan {items[-1]}"


def _geo_q(prompt, ans, steps, tpl, shape, dims, ask, unknown=None, target=None, **extra):
    meta = {"kind": "geo", "tpl": tpl, "shape": shape, "dims": dims, "ask": ask,
            "unknown": unknown, "target": target, "positive": True}
    meta.update(extra)
    return _input_q(prompt, Fraction(ans), s(ans), steps, meta, False, GEO_PLACE)


def _g_square(rng, level):
    u = rng.choice(UNITS)
    a = rng.randint(2, 12) if level == 1 else rng.randint(5, 25)
    ask = rng.choice(["area", "perimeter"])
    if ask == "area":
        ans, tail = a * a, f"Berapa {u}² luasnya?"
        steps = ["Luas persegi = sisi × sisi.", f"{a} × {a} = {ans}."]
    else:
        ans, tail = 4 * a, f"Berapa {u} kelilingnya?"
        steps = ["Keliling persegi = 4 × sisi.", f"4 × {a} = {ans}."]
    return _geo_q(f"Sebuah persegi memiliki panjang sisi {a} {u}. {tail}", ans, steps,
                  "geo_square", "square", {"side": a}, ask)


def _g_rect(rng, level):
    if level == 1:
        intro, noun, u, lo, hi = "Sebuah persegi panjang memiliki", None, rng.choice(UNITS), 2, 12
    else:
        opening, noun, u, lo, hi = rng.choice(GEO_OBJ)
        intro = f"{opening} berbentuk persegi panjang dengan"
    while True:
        p, l = rng.randint(lo, hi), rng.randint(lo, hi)
        if p > l:
            break
    ask = rng.choice(["area", "perimeter"])
    if ask == "area":
        ans = p * l
        tail = f"Berapa {u}² luas {noun} itu?" if noun else f"Berapa {u}² luasnya?"
        steps = ["Luas persegi panjang = panjang × lebar.", f"{p} × {l} = {ans}."]
    else:
        ans = 2 * (p + l)
        tail = f"Berapa {u} keliling {noun} itu?" if noun else f"Berapa {u} kelilingnya?"
        steps = ["Keliling persegi panjang = 2 × (panjang + lebar).",
                 f"2 × ({p} + {l}) = 2 × {p + l} = {ans}."]
    return _geo_q(f"{intro} panjang {p} {u} dan lebar {l} {u}. {tail}", ans, steps,
                  "geo_rect", "rect", {"length": p, "width": l}, ask)


def _g_tri_area(rng, level):
    u = rng.choice(UNITS)
    hi = 20 if level == 2 else 30
    while True:
        a, t = rng.randint(4, hi), rng.randint(4, hi)
        if a * t % 2 == 0:  # luas tetap bilangan bulat
            break
    ans = a * t // 2
    steps = [f"Luas segitiga = {tok(1, 2)} × alas × tinggi.",
             f"{tok(1, 2)} × {a} × {t} = {ans}."]
    return _geo_q(f"Sebuah segitiga memiliki alas {a} {u} dan tinggi {t} {u}. Berapa {u}² luasnya?",
                  ans, steps, "geo_tri_area", "tri_bh", {"base": a, "height": t}, "area")


def _g_tri_perim(rng, level):
    u = rng.choice(UNITS)
    while True:
        a, b, c = rng.randint(3, 15), rng.randint(3, 15), rng.randint(3, 15)
        if a + b > c and a + c > b and b + c > a:  # syarat segitiga
            break
    ans = a + b + c
    steps = ["Keliling segitiga = jumlah ketiga sisinya.", f"{a} + {b} + {c} = {ans}."]
    return _geo_q(f"Sebuah segitiga memiliki panjang sisi {a} {u}, {b} {u}, dan {c} {u}. "
                  f"Berapa {u} kelilingnya?", ans, steps, "geo_tri_perim", "tri_sides",
                  {"a": a, "b": b, "c": c}, "perimeter")


def _g_para(rng, level):
    u = rng.choice(UNITS)
    hi = 15 if level == 2 else 25
    a, t = rng.randint(4, hi), rng.randint(3, hi - 2)
    ans = a * t
    dims = {"base": a, "height": t}
    parts = [f"alas {a} {u}", f"tinggi {t} {u}"]
    steps = ["Luas jajar genjang = alas × tinggi.", f"{a} × {t} = {ans}."]
    if level >= 3:  # sisi miring hanya pengecoh
        m = t + rng.randint(1, 5)
        dims["slant"] = m
        parts.append(f"sisi miring {m} {u}")
        steps.append("Sisi miring tidak dipakai untuk menghitung luas.")
    return _geo_q(f"Sebuah jajar genjang memiliki {_and(parts)}. Berapa {u}² luasnya?",
                  ans, steps, "geo_para", "para", dims, "area")


def _g_trap(rng, level):
    u = rng.choice(UNITS)
    while True:
        a, b, t = rng.randint(3, 15), rng.randint(3, 15), rng.randint(3, 12)
        if a != b and (a + b) * t % 2 == 0:
            break
    ans = (a + b) * t // 2
    steps = [f"Luas trapesium = {tok(1, 2)} × (jumlah sisi sejajar) × tinggi.",
             f"{tok(1, 2)} × ({a} + {b}) × {t} = {tok(1, 2)} × {a + b} × {t} = {ans}."]
    return _geo_q(f"Sebuah trapesium memiliki sisi sejajar {a} {u} dan {b} {u}, serta tinggi {t} {u}. "
                  f"Berapa {u}² luasnya?", ans, steps, "geo_trap", "trap",
                  {"a": a, "b": b, "height": t}, "area")


def _g_missing(rng, level):
    """Luas/keliling diketahui, cari ukuran yang hilang."""
    u = rng.choice(UNITS)
    v = rng.choice(["rect_area", "rect_perim", "square_area", "square_perim", "tri_area"])
    if v in ("rect_area", "rect_perim"):
        while True:
            p, l = rng.randint(3, 15), rng.randint(3, 15)
            if p > l:
                break
    if v == "rect_area":
        area = p * l
        prompt = f"Luas sebuah persegi panjang adalah {area} {u}². Jika lebarnya {l} {u}, berapa {u} panjangnya?"
        steps = ["Luas = panjang × lebar, jadi panjang = luas ÷ lebar.", f"{area} ÷ {l} = {p}."]
        return _geo_q(prompt, p, steps, "geo_missing", "rect", {"width": l}, "area", "length", area,
                      variant=v)
    if v == "rect_perim":
        per = 2 * (p + l)
        prompt = f"Keliling sebuah persegi panjang adalah {per} {u}. Jika panjangnya {p} {u}, berapa {u} lebarnya?"
        steps = [f"Keliling = 2 × (panjang + lebar), jadi panjang + lebar = {per} ÷ 2 = {p + l}.",
                 f"Lebar = {p + l} − {p} = {l}."]
        return _geo_q(prompt, l, steps, "geo_missing", "rect", {"length": p}, "perimeter", "width", per,
                      variant=v)
    if v == "square_area":
        a = rng.randint(3, 15)
        area = a * a
        prompt = f"Luas sebuah persegi adalah {area} {u}². Berapa {u} panjang sisinya?"
        steps = [f"Luas persegi = sisi × sisi. Cari bilangan yang dikalikan dengan dirinya sendiri hasilnya {area}.",
                 f"{a} × {a} = {area}, jadi sisinya {a}."]
        return _geo_q(prompt, a, steps, "geo_missing", "square", {}, "area", "side", area, variant=v)
    if v == "square_perim":
        a = rng.randint(3, 25)
        per = 4 * a
        prompt = f"Keliling sebuah persegi adalah {per} {u}. Berapa {u} panjang sisinya?"
        steps = ["Keliling persegi = 4 × sisi, jadi sisi = keliling ÷ 4.", f"{per} ÷ 4 = {a}."]
        return _geo_q(prompt, a, steps, "geo_missing", "square", {}, "perimeter", "side", per,
                      variant=v)
    while True:  # tri_area
        a, t = rng.randint(4, 20), rng.randint(4, 20)
        if a * t % 2 == 0:
            break
    area = a * t // 2
    prompt = f"Luas sebuah segitiga adalah {area} {u}². Jika alasnya {a} {u}, berapa {u} tingginya?"
    steps = [f"Luas = {tok(1, 2)} × alas × tinggi, jadi tinggi = 2 × luas ÷ alas.",
             f"2 × {area} ÷ {a} = {2 * area} ÷ {a} = {t}."]
    return _geo_q(prompt, t, steps, "geo_missing", "tri_bh", {"base": a}, "area", "height", area,
                  variant=v)


def _g_cut(rng, level):
    """Persegi panjang yang salah satu pojoknya dipotong (bangun berbentuk L)."""
    u = rng.choice(UNITS)
    W, H = rng.randint(8, 20), rng.randint(8, 20)
    cw, ch = rng.randint(2, W - 3), rng.randint(2, H - 3)
    ask = rng.choice(["area", "perimeter"])
    base = (f"Dari sebuah persegi panjang berukuran {W} {u} × {H} {u}, salah satu pojoknya "
            f"dipotong berbentuk persegi panjang berukuran {cw} {u} × {ch} {u}.")
    if ask == "area":
        ans = W * H - cw * ch
        steps = [f"Luas persegi panjang besar = {W} × {H} = {W * H}.",
                 f"Luas bagian yang dipotong = {cw} × {ch} = {cw * ch}.",
                 f"Luas sisa = {W * H} − {cw * ch} = {ans}."]
        tail = f"Berapa {u}² luas bangun yang tersisa?"
    else:
        ans = 2 * (W + H)
        steps = [f"Sisi yang hilang ({cw} + {ch}) digantikan dua sisi potongan dengan panjang yang sama, "
                 f"jadi keliling tidak berubah.",
                 f"Keliling = 2 × ({W} + {H}) = {ans}."]
        tail = f"Berapa {u} keliling bangun yang tersisa?"
    return _geo_q(f"{base} {tail}", ans, steps, "geo_cut", "lshape",
                  {"W": W, "H": H, "cw": cw, "ch": ch}, ask)


_GEO_POOLS = {
    1: [_g_square, _g_rect],
    2: [_g_square, _g_rect, _g_tri_area, _g_tri_perim, _g_para],
    3: [_g_trap, _g_missing, _g_cut, _g_para],
}


def q_geometry(rng, level):
    return rng.choice(_GEO_POOLS[level])(rng, level)


# ---------------------------------------------------------------- 7. statistika
# Semua data dibuat sehingga jawabannya bilangan bulat (rata-rata & median tidak berkoma).
STAT_PLACE = "Isi angkanya"
MEAN_CTX = [  # (kalimat soal dari teks data, nilai min, nilai maks)
    (lambda d: f"Nilai ulangan Matematika Dina: {d}. Berapa rata-rata nilainya?", 60, 100),
    (lambda d: f"Tinggi badan beberapa siswa (dalam cm): {d}. Berapa cm rata-rata tinggi badan mereka?", 140, 160),
    (lambda d: f"Banyak buku yang dibaca setiap siswa dalam sebulan: {d}. Berapa rata-rata buku yang dibaca?", 2, 12),
]


def _dstr(data):
    return ", ".join(str(v) for v in data)


def _stat_q(prompt, ans, steps, tpl, meta):
    return _input_q(prompt, Fraction(ans), s(ans), steps,
                    dict(meta, kind="stat", tpl=tpl, positive=True), False, STAT_PLACE)


def _data_with_mean(rng, n, m, lo, hi, step):
    """n bilangan bulat di [lo, hi] dengan rata-rata tepat m (jumlah = n*m)."""
    v = [m] * n
    for _ in range(n * 3):  # geser 'step' dari satu data ke data lain: jumlah tetap
        i, j = rng.sample(range(n), 2)
        d = rng.randint(1, step)
        if v[i] - d >= lo and v[j] + d <= hi:
            v[i] -= d
            v[j] += d
    rng.shuffle(v)
    return v


def _data_with_mode(rng, lo, hi, f, k, f_other):
    """Modus tunggal: satu nilai muncul f kali, k nilai lain muncul paling banyak f_other < f kali."""
    vals = rng.sample(range(lo, hi + 1), k + 1)
    data = [vals[0]] * f
    for v in vals[1:]:
        data += [v] * rng.randint(1, f_other)
    rng.shuffle(data)
    return vals[0], data


def _s_mean(rng, level):
    if level == 1:
        n, m = rng.randint(4, 5), rng.randint(3, 8)
        data = _data_with_mean(rng, n, m, 1, 10, 3)
        prompt = f"Rata-rata dari {_dstr(data)} = ?"
    else:
        n = rng.randint(5, 6)
        text, lo, hi = rng.choice(MEAN_CTX)
        m = rng.randint(lo + (hi - lo) // 4, hi - (hi - lo) // 4)
        data = _data_with_mean(rng, n, m, lo, hi, max(2, (hi - lo) // 4))
        prompt = text(_dstr(data))
    total = sum(data)
    steps = [f"Jumlah data = {' + '.join(str(v) for v in data)} = {total}.",
             f"Rata-rata = jumlah ÷ banyak data = {total} ÷ {n} = {m}."]
    return _stat_q(prompt, m, steps, "stat_mean", {"data": data})


def _s_mode(rng, level):
    if level == 1:
        mode, data = _data_with_mode(rng, 1, 9, 3, 3, 1)
    else:
        mode, data = _data_with_mode(rng, 10, 50, 3, 3, 2)
    f = data.count(mode)
    steps = ["Modus adalah data yang paling sering muncul.",
             f"Angka {mode} muncul {f} kali, lebih banyak daripada angka lain, jadi modusnya {mode}."]
    return _stat_q(f"Modus dari {_dstr(data)} = ?", mode, steps, "stat_mode", {"data": data})


def _s_range(rng, level):
    data = rng.sample(range(1, 21), 5) if level == 1 else rng.sample(range(10, 100), 6)
    mx, mn = max(data), min(data)
    steps = ["Jangkauan = data terbesar − data terkecil.", f"{mx} − {mn} = {mx - mn}."]
    return _stat_q(f"Jangkauan dari {_dstr(data)} = ?", mx - mn, steps, "stat_range", {"data": data})


def _s_median(rng, level):
    if level < 3:  # banyak data ganjil
        n = rng.choice([5, 7])
        data = rng.sample(range(10, 100), n)
        ans = sorted(data)[n // 2]
        steps = [f"Urutkan data: {_dstr(sorted(data))}.",
                 f"Banyak data {n} (ganjil), median = data ke-{(n + 1) // 2} = {ans}."]
    else:  # banyak data genap, dua nilai tengah selalu berjumlah genap
        n = rng.choice([6, 8])
        while True:
            data = rng.sample(range(10, 100), n)
            a, b = sorted(data)[n // 2 - 1], sorted(data)[n // 2]
            if (a + b) % 2 == 0:
                break
        ans = (a + b) // 2
        steps = [f"Urutkan data: {_dstr(sorted(data))}.",
                 f"Banyak data {n} (genap), median = rata-rata data ke-{n // 2} dan ke-{n // 2 + 1}.",
                 f"({a} + {b}) ÷ 2 = {ans}."]
    return _stat_q(f"Median dari {_dstr(data)} = ?", ans, steps, "stat_median", {"data": data})


def _s_missing(rng, level):
    """Rata-rata dan sebagian nilai diketahui -> nilai terakhir."""
    n, m = rng.randint(4, 6), rng.randint(65, 90)
    data = _data_with_mean(rng, n, m, 40, 100, 12)
    known, ans = data[:-1], data[-1]
    steps = [f"Jumlah seluruh nilai = {n} × {m} = {n * m}.",
             f"Jumlah {n - 1} nilai pertama = {' + '.join(str(v) for v in known)} = {sum(known)}.",
             f"Nilai terakhir = {n * m} − {sum(known)} = {ans}."]
    prompt = (f"Rata-rata nilai {n} ulangan Rani adalah {m}. Nilai {n - 1} ulangan pertama adalah "
              f"{_dstr(known)}. Berapa nilai ulangan yang terakhir?")
    return _stat_q(prompt, ans, steps, "stat_missing", {"known": known, "n": n, "mean": m})


def _s_newmean(rng, level):
    """Rata-rata berubah setelah satu nilai baru -> nilai baru itu."""
    n, m, d = rng.randint(4, 6), rng.randint(65, 78), rng.randint(1, 3)
    m2 = m + d
    ans = (n + 1) * m2 - n * m
    steps = [f"Jumlah {n} nilai pertama = {n} × {m} = {n * m}.",
             f"Jumlah {n + 1} nilai = {n + 1} × {m2} = {(n + 1) * m2}.",
             f"Nilai terakhir = {(n + 1) * m2} − {n * m} = {ans}."]
    prompt = (f"Rata-rata nilai {n} ulangan Budi adalah {m}. Setelah mengikuti satu ulangan lagi, "
              f"rata-rata nilainya menjadi {m2}. Berapa nilai ulangan yang terakhir itu?")
    return _stat_q(prompt, ans, steps, "stat_newmean", {"n": n, "m": m, "m2": m2})


def _s_combined(rng, level):
    """Rata-rata gabungan dua kelompok (hasilnya selalu bulat)."""
    while True:
        n1, n2 = rng.choice([4, 5, 6, 8, 10]), rng.choice([4, 5, 6, 8, 10])
        m1, m2 = rng.randint(60, 90), rng.randint(60, 90)
        if m1 != m2 and (n1 * m1 + n2 * m2) % (n1 + n2) == 0:
            break
    total = n1 * m1 + n2 * m2
    ans = total // (n1 + n2)
    steps = [f"Jumlah nilai putra = {n1} × {m1} = {n1 * m1}.",
             f"Jumlah nilai putri = {n2} × {m2} = {n2 * m2}.",
             f"Rata-rata seluruhnya = ({n1 * m1} + {n2 * m2}) ÷ ({n1} + {n2}) = {total} ÷ {n1 + n2} = {ans}."]
    prompt = (f"Rata-rata nilai {n1} siswa putra adalah {m1}, sedangkan rata-rata nilai {n2} siswa "
              f"putri adalah {m2}. Berapa rata-rata nilai seluruh siswa?")
    return _stat_q(prompt, ans, steps, "stat_combined", {"n1": n1, "m1": m1, "n2": n2, "m2": m2})


_STAT_POOLS = {
    1: [_s_mean, _s_mode, _s_range],
    2: [_s_mean, _s_mode, _s_range, _s_median],
    3: [_s_median, _s_missing, _s_newmean, _s_combined],
}


def q_statistics(rng, level):
    return rng.choice(_STAT_POOLS[level])(rng, level)


# ---------------------------------------------------------------- registry
# ---------------------------------------------------------------- topik bonus (dibuka dengan koin)
# Jawaban selalu bilangan bulat positif. meta["expr"] dihitung ulang oleh unit test dengan cara lain
# (mis. mencoba semua kandidat untuk FPB/KPK), jadi kunci jawaban diperiksa secara independen.
def _bonus_q(prompt, ans, steps, expr):
    return _input_q(prompt, Fraction(ans), str(ans), steps, {"expr": expr, "positive": True}, False, "Jawabanmu")


def _decompose(a, b):
    """Langkah perkalian a x b dengan memecah bilangan yang lebih besar menjadi puluhan + satuan."""
    big, small = max(a, b), min(a, b)
    if big < 10:
        return [f"Ingat tabel perkalian: {a} \u00d7 {b} = {a * b}."]
    tens, ones = big // 10 * 10, big % 10
    if ones == 0:
        return [f"{small} \u00d7 {big // 10} = {small * big // 10}, lalu tambahkan satu angka 0 di belakangnya = {a * b}."]
    steps = [f"Pecah {big} menjadi {tens} + {ones}."]
    steps.append(f"{small} \u00d7 {tens} = {small * tens} dan {small} \u00d7 {ones} = {small * ones}.")
    steps.append(f"{small * tens} + {small * ones} = {a * b}.")
    return steps


def q_fast_mult(rng, level):
    """Perkalian cepat: pecah bilangan menjadi puluhan + satuan."""
    if level == 1:
        a, b = rng.randint(3, 12), rng.randint(3, 12)
    elif level == 2:
        a, b = rng.randint(11, 19), rng.randint(3, 9)
    else:
        a, b = rng.randint(12, 25), rng.randint(11, 25)
    if level == 3 and b % 10:  # dua bilangan dua angka: kali puluhan dan satuan bilangan kedua
        tens, ones = b // 10 * 10, b % 10
        steps = [f"Pecah {b} menjadi {tens} + {ones}.",
                 f"{a} \u00d7 {tens} = {a * tens} dan {a} \u00d7 {ones} = {a * ones}.",
                 f"{a * tens} + {a * ones} = {a * b}."]
    else:
        steps = _decompose(a, b)
    return _bonus_q(f"{a} \u00d7 {b} = ?", a * b, steps, f"{a}*{b}")


def q_pattern(rng, level):
    """Pola bilangan: suku berikutnya atau suku ke-n."""
    kind = rng.choice(["next", "nth"]) if level == 2 else ("next" if level == 1 else rng.choice(["geo", "grow", "nth"]))
    if kind == "next":
        a, d = rng.randint(1, 20), rng.randint(2, 9)
        if level == 2:   # pola menurun
            a, d = rng.randint(40, 90), -rng.randint(3, 9)
        seq = [a + i * d for i in range(4)]
        ans = a + 4 * d
        beda = f"naik {d}" if d > 0 else f"turun {-d}"
        op = "+" if d > 0 else MINUS
        steps = [f"Selisih tiap suku: pola {beda}.", f"Suku berikutnya = {seq[-1]} {op} {abs(d)} = {ans}."]
        return _bonus_q(f"Lanjutkan pola: {', '.join(map(str, seq))}, \u2026 ?", ans, steps, f"{a}+4*({d})")
    if kind == "nth":
        a, d = rng.randint(1, 15), rng.randint(2, 9)
        n = rng.randint(7, 10) if level == 2 else rng.randint(12, 20)
        seq = [a + i * d for i in range(3)]
        ans = a + (n - 1) * d
        steps = [f"Selisih tiap suku = {d}.", f"Suku ke-{n} = {a} + ({n} \u2212 1) \u00d7 {d}.",
                 f"= {a} + {(n - 1) * d} = {ans}."]
        return _bonus_q(f"Pola {', '.join(map(str, seq))}, \u2026 Suku ke-{n} = ?", ans, steps, f"{a}+({n}-1)*{d}")
    if kind == "geo":
        a, r = rng.randint(1, 5), rng.choice([2, 3])
        seq = [a * r ** i for i in range(4)]
        ans = a * r ** 4
        steps = [f"Tiap suku dikali {r}.", f"Suku berikutnya = {seq[-1]} \u00d7 {r} = {ans}."]
        return _bonus_q(f"Lanjutkan pola: {', '.join(map(str, seq))}, \u2026 ?", ans, steps, f"{a}*{r}**4")
    # grow: selisihnya bertambah 1 tiap suku
    s0, inc = rng.randint(1, 10), rng.randint(1, 4)
    seq = [s0]
    for i in range(3):
        seq.append(seq[-1] + inc + i)
    ans = seq[-1] + inc + 3
    steps = [f"Selisih antar suku: {inc}, {inc + 1}, {inc + 2}. Selisihnya naik 1 tiap kali.",
             f"Selisih berikutnya = {inc + 3}.", f"Suku berikutnya = {seq[-1]} + {inc + 3} = {ans}."]
    return _bonus_q(f"Lanjutkan pola: {', '.join(map(str, seq))}, \u2026 ?", ans, steps, f"{s0}+sum(range({inc},{inc}+4))")


def _faktor(n):
    return [d for d in range(1, n + 1) if n % d == 0]


def q_fpb_kpk(rng, level):
    """FPB dan KPK. Level 1: daftar faktor/kelipatan; level 2: dua bilangan lebih besar; level 3: tiga bilangan."""
    if level == 3:
        g_ = rng.randint(2, 6)
        nums = rng.sample([2, 3, 4, 5, 6, 8, 9], 3)
        a, b, c = (g_ * m for m in nums)
        if rng.random() < .5:
            x = gcd(a, b)
            ans = gcd(x, c)
            steps = [f"FPB {a} dan {b} = {x}.", f"FPB {x} dan {c} = {ans}."]
            expr = f"max(d for d in range(1,{a}+1) if {a}%d==0 and {b}%d==0 and {c}%d==0)"
            return _bonus_q(f"FPB dari {a}, {b}, dan {c} = ?", ans, steps, expr)
        a, b, c = rng.sample([2, 3, 4, 5, 6, 8, 9, 10, 12], 3)
        x = lcm(a, b)
        ans = lcm(x, c)
        steps = [f"KPK {a} dan {b} = {x}.", f"KPK {x} dan {c} = {ans}."]
        expr = f"min(m for m in range(1,{a}*{b}*{c}+1) if m%{a}==0 and m%{b}==0 and m%{c}==0)"
        return _bonus_q(f"KPK dari {a}, {b}, dan {c} = ?", ans, steps, expr)
    hi = (4, 5) if level == 1 else (9, 9)
    g_ = rng.randint(2, 6) if level == 1 else rng.randint(3, 9)
    while True:
        m, n = rng.randint(2, hi[0]), rng.randint(2, hi[1])
        if m != n and gcd(m, n) == 1:
            break
    a, b = g_ * m, g_ * n
    if rng.random() < .5:
        ans = gcd(a, b)
        steps = [f"Faktor {a}: {', '.join(map(str, _faktor(a)))}.", f"Faktor {b}: {', '.join(map(str, _faktor(b)))}.",
                 f"Faktor yang sama dan paling besar = {ans}."]
        expr = f"max(d for d in range(1,{a}+1) if {a}%d==0 and {b}%d==0)"
        return _bonus_q(f"FPB dari {a} dan {b} = ?", ans, steps, expr)
    ans = lcm(a, b)
    if level == 1:
        kel = lambda v: ", ".join(str(v * i) for i in range(1, ans // v + 1))
        steps = [f"Kelipatan {a}: {kel(a)}.", f"Kelipatan {b}: {kel(b)}.", f"Kelipatan yang sama dan paling kecil = {ans}."]
    else:
        steps = [f"FPB {a} dan {b} = {gcd(a, b)}.", f"KPK = ({a} \u00d7 {b}) \u00f7 {gcd(a, b)} = {a * b} \u00f7 {gcd(a, b)} = {ans}."]
    expr = f"min(m for m in range(1,{a}*{b}+1) if m%{a}==0 and m%{b}==0)"
    return _bonus_q(f"KPK dari {a} dan {b} = ?", ans, steps, expr)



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
    "persentase": {
        "title": "Persentase",
        "desc": "Persen dari bilangan, diskon, untung dan rugi",
        "fn": q_percent,
    },
    "keliling-luas": {
        "title": "Keliling dan Luas",
        "desc": "Persegi, persegi panjang, segitiga, jajar genjang, trapesium",
        "fn": q_geometry,
    },
    "statistika": {
        "title": "Statistika",
        "desc": "Rata-rata, median, modus, dan jangkauan data",
        "fn": q_statistics,
    },
    # Topik bonus: dibuka sekali dengan koin (harga dicek di browser), setelah itu terbuka selamanya
    "perkalian-cepat": {
        "title": "Perkalian Cepat",
        "desc": "Trik memecah bilangan supaya menghitung lebih cepat",
        "fn": q_fast_mult,
        "bonus": {"harga": 30},
    },
    "pola-bilangan": {
        "title": "Pola Bilangan",
        "desc": "Menebak bilangan berikutnya dan suku ke-n",
        "fn": q_pattern,
        "bonus": {"harga": 60},
    },
    "fpb-kpk": {
        "title": "FPB dan KPK",
        "desc": "Faktor persekutuan terbesar dan kelipatan persekutuan terkecil",
        "fn": q_fpb_kpk,
        "bonus": {"harga": 100},
    },
}


# Latihan per operasi untuk Map Belajar (tidak muncul di menu Practice Mode)
for _id, _title, _op in [("bb-tambah", "Latihan Penjumlahan", "+"), ("bb-kurang", "Latihan Pengurangan", "−"),
                         ("bb-kali", "Latihan Perkalian", "×"), ("bb-bagi", "Latihan Pembagian", "÷")]:
    TOPICS[_id] = {"title": _title, "desc": "", "fn": partial(q_integer, force=_op), "hidden": True}


def _pool(pools):
    """Soal dari kumpulan fungsi per level: pools = {level: [fungsi, ...]}."""
    return lambda rng, level: rng.choice(pools[level])(rng, level)


_SAMA = lambda *fs: {1: list(fs), 2: list(fs), 3: list(fs)}
_MORE = [
    ("pc-senilai", "Latihan Pecahan Senilai", _pool(_SAMA(_f_equiv, _f_simplify))),
    ("pc-tambah-kurang", "Latihan Tambah & Kurang Pecahan",
     _pool({1: [_f_add_same], 2: [_f_add_diff, _f_sub_diff], 3: [_f_add_diff, _f_sub_diff]})),
    ("pc-kali", "Latihan Perkalian Pecahan", _pool(_SAMA(_f_mul))),
    ("pc-cerita", "Latihan Soal Cerita Pecahan", _pool(_SAMA(_f_word_add, _f_word_sub))),
    ("bb-hilang-tambah", "Bilangan Hilang: Penjumlahan", partial(q_missing, force="+")),
    ("bb-hilang-kurang", "Bilangan Hilang: Pengurangan", partial(q_missing, force="−")),
    ("bb-hilang-kali", "Bilangan Hilang: Perkalian", partial(q_missing, force="×")),
    ("bb-hilang-bagi", "Bilangan Hilang: Pembagian", partial(q_missing, force="÷")),
    ("pl-satu", "Latihan Persamaan Satu Langkah", partial(q_linear, force_level=1)),
    ("pl-dua", "Latihan Persamaan Dua Langkah", partial(q_linear, force_level=2)),
    ("pl-dua-ruas", "Latihan Variabel di Dua Ruas", partial(q_linear, force_level=3)),
    ("pt-dasar", "Latihan Pertidaksamaan", partial(q_inequality, neg=False)),
    ("pt-balik", "Latihan Membalik Tanda", partial(q_inequality, neg=True)),
]
# "Final boss" per topik (soal campuran, dikerjakan dengan timer di Map Belajar)
_L = [partial(q_linear, force_level=k) for k in (1, 2, 3)]
_MORE += [
    ("bb-boss", "Review: Operasi Bilangan Bulat",
     _pool(_SAMA(*[partial(q_integer, force=o) for o in "+\u2212\u00d7\u00f7"],
                 *[partial(q_missing, force=o) for o in "+\u2212\u00d7\u00f7"]))),
    ("pc-boss", "Review: Pecahan",
     _pool({1: [_f_equiv, _f_simplify, _f_add_same, _f_mul, _f_word_add],
            2: [_f_add_diff, _f_sub_diff, _f_mul, _f_word_sub, _f_simplify],
            3: [_f_add_diff, _f_sub_diff, _f_mul, _f_word_add, _f_word_sub]})),
    ("pl-boss", "Review: Persamaan Linear", _pool({1: [_L[0], _L[1]], 2: [_L[1]], 3: [_L[1], _L[2]]})),
    ("pt-boss", "Review: Pertidaksamaan",
     _pool(_SAMA(partial(q_inequality, neg=False), partial(q_inequality, neg=True)))),
]
# Persentase, Keliling dan Luas, Statistika untuk Map Belajar
_MORE += [
    ("ps-of", "Latihan Persen dari Bilangan", _pool(_SAMA(_p_of, _p_of_word))),
    ("ps-which", "Latihan Mencari Persen & Keseluruhan", _pool(_SAMA(_p_which, _p_whole))),
    ("ps-diskon", "Latihan Diskon", _pool(_SAMA(_p_discount, _p_original))),
    ("ps-untung", "Latihan Untung & Rugi", _pool(_SAMA(_p_trade, _p_trade_pct))),
    ("ps-boss", "Review: Persentase",
     _pool({1: [_p_of, _p_which, _p_of_word],
            2: [_p_which, _p_whole, _p_of_word, _p_discount],
            3: [_p_whole, _p_discount, _p_trade, _p_trade_pct, _p_original]})),
    ("kl-dasar", "Latihan Persegi & Persegi Panjang", _pool(_SAMA(_g_square, _g_rect))),
    ("kl-segitiga", "Latihan Segitiga", _pool(_SAMA(_g_tri_area, _g_tri_perim))),
    ("kl-jg-trap", "Latihan Jajar Genjang & Trapesium", _pool(_SAMA(_g_para, _g_trap))),
    ("kl-lanjut", "Latihan Ukuran Hilang & Bangun Terpotong", _pool(_SAMA(_g_missing, _g_cut))),
    ("kl-boss", "Review: Keliling dan Luas",
     _pool({1: [_g_square, _g_rect, _g_tri_area],
            2: [_g_rect, _g_tri_area, _g_tri_perim, _g_para, _g_missing],
            3: [_g_para, _g_trap, _g_missing, _g_cut]})),
    ("st-mean", "Latihan Rata-rata", _pool(_SAMA(_s_mean))),
    ("st-modus", "Latihan Modus & Jangkauan", _pool(_SAMA(_s_mode, _s_range))),
    ("st-median", "Latihan Median", _pool(_SAMA(_s_median))),
    ("st-lanjut", "Latihan Rata-rata Lanjutan", _pool(_SAMA(_s_missing, _s_newmean, _s_combined))),
    ("st-boss", "Review: Statistika", _pool(_STAT_POOLS)),
]
for _id, _title, _fn in _MORE:
    TOPICS[_id] = {"title": _title, "desc": "", "fn": _fn, "hidden": True}


def list_topics():
    out = []
    for k, v in TOPICS.items():
        if v.get("hidden"):
            continue
        item = {"id": k, "title": v["title"], "desc": v["desc"]}
        if v.get("bonus"):
            item["bonus"] = dict(v["bonus"])   # {"harga": koin}
        out.append(item)
    return out


def _opt_text(v, prefix=""):
    """Fraction -> teks opsi (pecahan memakai token {n/d})."""
    if v.denominator == 1:
        return prefix + s(int(v))
    return prefix + (MINUS if v < 0 else "") + tok(abs(v.numerator), v.denominator)


def _distractors(ans, allow_neg, rng):
    """3 jawaban salah yang masuk akal & berbeda dari kunci."""
    if ans.denominator == 1:
        n = int(ans)
        cands = [n + 1, n - 1, n + 2, n - 2, n + 10, n - 10, 2 * n, -n if allow_neg else n + 3]
        cands = [Fraction(c) for c in cands]
    else:
        p, d = ans.numerator, ans.denominator
        cands = [Fraction(p + 1, d), Fraction(p - 1, d), Fraction(p, d + 1), Fraction(p + 1, d + 1),
                 ans + 1, 1 / ans if ans else ans + 2]
        if d > 1:
            cands.append(Fraction(p, d - 1))
    ok = []
    for c in cands:
        if c != ans and c not in ok and (allow_neg or c > 0):
            ok.append(c)
    k = 2
    while len(ok) < 3:  # cadangan, hampir tidak pernah terpakai
        c = ans + k
        if c != ans and c not in ok:
            ok.append(c)
        k += 1
    return rng.sample(ok, 3)


def to_choice(q, rng):
    """Ubah soal isian (jawaban angka) menjadi pilihan ganda 4 opsi."""
    prefix = "x = " if q["answer_text"].startswith("x = ") else ""
    ans = q["answer"]
    allow_neg = ("Fraction(" not in str(q["meta"].get("expr", ""))  # soal pecahan: jawaban tetap positif
                 and not q["meta"].get("positive"))  # topik lain yang jawabannya selalu positif
    options_v = [ans] + _distractors(ans, allow_neg, rng)
    rng.shuffle(options_v)
    q["options"] = [_opt_text(v, prefix) for v in options_v]
    q["answer"] = options_v.index(ans)
    q["type"] = "choice"
    q["placeholder"] = None
    return q


# Pilihan tingkat kesulitan di web -> level soal (1 = mudah ... 3 = sulit)
DIFFICULTY = {"easy": 1, "normal": 2, "hard": 3}
MAX_COUNT = 100  # batas jumlah soal per sesi


def generate_set(topic, count=10, rng=None, choice_rate=0.3, difficulty=None):
    """Buat satu set soal, prompt tidak kembar (selama masih ada variasi).

    difficulty: "easy" | "normal" | "hard" -> semua soal memakai level itu.
                None -> kesulitan naik bertahap (level 1 -> 3) dalam satu set.
    choice_rate: peluang tiap soal isian diubah menjadi pilihan ganda."""
    rng = rng or random.Random()
    fn = TOPICS[topic]["fn"]
    fixed = DIFFICULTY[difficulty] if difficulty is not None else None
    out, seen = [], set()
    for i in range(count):
        level = fixed or 1 + (i * 3) // count
        for _ in range(30):
            q = fn(rng, level)
            if q["prompt"] not in seen:
                break
        seen.add(q["prompt"])
        if q["type"] == "input" and rng.random() < choice_rate:
            q = to_choice(q, rng)
        q["level"] = level   # dipakai server untuk menghitung poin leaderboard
        out.append(q)
    return out


def public_view(q, qid):
    """Bagian soal yang boleh dikirim ke browser (tanpa kunci jawaban)."""
    view = {"id": qid, "type": q["type"], "prompt": q["prompt"]}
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

    Menerima: "3", "-5", "1/2", "2/4", "0,5", "0.5", "1 1/2", "x = 3".
    """
    if not isinstance(text, str) or len(text) > 40:
        return None
    t = text.strip().lower().replace(MINUS, "-").replace(",", ".")
    t = re.sub(r"^x\s*=\s*", "", t)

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
