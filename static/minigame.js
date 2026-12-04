/*
 * minigame.js — Mini-game "Tangkap Jawaban"
 * Pemilik: Orang 3 (branch feature/rewards-minigame)
 *
 * Jawaban berjatuhan dari atas. Anak menggeser keranjang untuk menangkap jawaban yang BENAR
 * sebelum menyentuh tanah. Menangkap jawaban salah, atau membiarkan jawaban benar jatuh, mengurangi nyawa.
 * Soal diambil dari GET /api/minigame?topic=...&count=... (minigame_soal.py, semua soal pilihan ganda),
 * dan jawaban dicek lewat POST /api/check dengan answer = nomor opsi. Kunci tidak dikirim ke browser.
 * Skor akhir menjadi koin lewat Rewards.recordMinigame(skor, topik).
 *
 * Cara pakai:
 *   MiniGame.open()                           layar penuh, cocok untuk tombol "Mini-game" di peta level
 *   MiniGame.open({ topik: 'penjumlahan' })   langsung ke topik tertentu
 *   MiniGame.mount(elemen, opsi)              ditanam di dalam elemen (dipakai dev.html)
 *   MiniGame.close()
 * Opsi: { topik, level, jumlahSoal: 10, nyawa: 3, apiBase: '' }
 *
 * Kalau format respons API berubah, cukup sesuaikan normalisasiSoal() dan cekKeServer() di bawah.
 */
(function (global) {
  'use strict';

  // =====================================================================
  // Bagian logika murni (dites dengan node --test)
  // =====================================================================

  function acak(rng) { return (rng || Math.random)(); }

  function kocok(daftar, rng) {
    var a = daftar.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(acak(rng) * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function pertama() {
    for (var i = 0; i < arguments.length; i++) {
      if (arguments[i] !== undefined && arguments[i] !== null && arguments[i] !== '') return arguments[i];
    }
    return null;
  }

  // GET /api/topics bisa berupa ["penjumlahan", ...] atau [{id, name}, ...] atau {topics: [...]}.
  function normalisasiTopik(data) {
    var daftar = Array.isArray(data) ? data : (data && (data.topics || data.topik || data.data)) || [];
    if (!Array.isArray(daftar)) return [];
    return daftar.map(function (t) {
      if (typeof t === 'string' || typeof t === 'number') return { id: String(t), nama: namaCantik(String(t)) };
      if (!t || typeof t !== 'object') return null;
      var id = pertama(t.id, t.key, t.slug, t.topic, t.kode, t.name);
      if (id === null) return null;
      return { id: String(id), nama: String(pertama(t.label, t.title, t.nama, t.name, namaCantik(String(id)))) };
    }).filter(Boolean);
  }

  function namaCantik(id) {
    var s = String(id).replace(/[_-]+/g, ' ').trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function teksPilihan(p) {
    if (p !== null && typeof p === 'object') return pertama(p.text, p.label, p.teks, p.value, p.nilai);
    return p;
  }

  // GET /api/questions bisa berupa [soal, ...] atau {questions: [...]}. Nama field soal juga ditebak
  // dari beberapa kemungkinan. Hasil: { id, teks, pilihan: [string] | null, jawaban: string | null }.
  function normalisasiSoal(data) {
    var daftar = Array.isArray(data) ? data : (data && (data.questions || data.soal || data.data || data.items)) || [];
    if (!Array.isArray(daftar)) return [];
    return daftar.map(function (q) {
      if (!q || typeof q !== 'object') return null;
      var teks = pertama(q.text, q.question, q.prompt, q.soal, q.pertanyaan, q.q);
      if (teks === null) return null;
      var pilihanMentah = pertama(q.choices, q.options, q.pilihan);
      var pilihan = Array.isArray(pilihanMentah)
        ? pilihanMentah.map(teksPilihan).filter(function (p) { return p !== null; }).map(String)
        : null;
      var jawaban = pertama(q.answer, q.jawaban, q.correct, q.correct_answer, q.kunci);
      var indeks = pertama(q.answer_index, q.correct_index, q.indeks_jawaban);
      if (jawaban === null && pilihan && typeof indeks === 'number' && pilihan[indeks] !== undefined) jawaban = pilihan[indeks];
      if (jawaban !== null && typeof jawaban === 'object') jawaban = teksPilihan(jawaban);
      return {
        id: pertama(q.id, q.question_id, q.qid),
        teks: String(teks),
        pilihan: pilihan && pilihan.length ? pilihan : null,
        jawaban: jawaban === null ? null : String(jawaban),
        topik: pertama(q.topic, q.topik)
      };
    }).filter(Boolean);
  }

  // Bentuk baku untuk membandingkan jawaban: tanpa spasi/kurung kurawal, koma desimal jadi titik.
  function bakukan(x) {
    var s = String(x === undefined || x === null ? '' : x).trim().toLowerCase()
      .replace(/[{}\s]/g, '').replace(/,/g, '.').replace(/−/g, '-');
    if (/^-?\d+(\.\d+)?$/.test(s)) return String(Number(s));
    return s;
  }

  function samaJawaban(a, b) { return bakukan(a) === bakukan(b); }

  // Nilai angka dari "7", "3,5", "{1/2}", "1/2". NaN kalau bukan angka.
  function nilaiAngka(x) {
    var s = bakukan(x);
    var m = /^(-?\d+)\/(\d+)$/.exec(s);
    if (m) return Number(m[2]) === 0 ? NaN : Number(m[1]) / Number(m[2]);
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  }

  // Membuat jawaban pengecoh yang masuk akal dan tidak sama dengan jawaban benar.
  function buatPengecoh(jawaban, jumlah, rng) {
    var asli = String(jawaban).trim();
    var hasil = [];
    var sudah = {};
    sudah[bakukan(asli)] = true;
    function tambah(teks) {
      var k = bakukan(teks);
      if (sudah[k]) return;
      sudah[k] = true;
      hasil.push(teks);
    }

    var pecahan = /^\{?\s*(-?\d+)\s*\/\s*(\d+)\s*\}?$/.exec(asli);
    if (pecahan) {
      var a = Number(pecahan[1]), b = Number(pecahan[2]);
      var kurawal = asli.charAt(0) === '{';
      var nilai = a / b;
      var calon = [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1], [b, a], [a + 2, b], [a + b, b], [a, b + 2]];
      kocok(calon.slice(0, 5), rng).concat(calon.slice(5)).forEach(function (c) {
        if (c[1] <= 0 || c[0] < 0 || (a > 0 && c[0] === 0)) return;
        if (Math.abs(c[0] / c[1] - nilai) < 1e-9) return;          // jangan pecahan senilai (2/4 vs 1/2)
        tambah(kurawal ? '{' + c[0] + '/' + c[1] + '}' : c[0] + '/' + c[1]);
      });
      return hasil.slice(0, jumlah);
    }

    var desimal = /^(-?\d+)([.,])(\d+)$/.exec(asli);
    if (desimal) {
      var tempat = desimal[3].length;
      var pemisah = desimal[2];
      var n = Number(desimal[1] + '.' + desimal[3]);
      var langkah = Math.pow(10, -tempat);
      var geser = kocok([langkah, -langkah, 2 * langkah, -2 * langkah, 1, -1], rng).concat([10 * langkah, -10 * langkah, 3 * langkah]);
      geser.forEach(function (g) {
        var v = n + g;
        if (n >= 0 && v < 0) return;
        tambah(v.toFixed(tempat).replace('.', pemisah));
      });
      return hasil.slice(0, jumlah);
    }

    if (/^-?\d+$/.test(asli)) {
      var x = Number(asli);
      var dekat = kocok([1, -1, 2, -2, 10, -10], rng);
      var jauh = [3, -3, 5, -5, 4, -4, 6, 7, 8, 9, 11, 12];
      dekat.concat(jauh).forEach(function (g) {
        var v = x + g;
        if (x >= 0 && v < 0) return;
        tambah(String(v));
      });
      return hasil.slice(0, jumlah);
    }

    return []; // jawaban berupa kata: tidak bisa dibuatkan pengecoh otomatis
  }

  // Menyiapkan 2-4 pilihan yang akan dijatuhkan: [{ teks, benar: true | false | null, indeks }]
  // benar = null artinya kunci tidak dikirim server (seperti server.py tim ini);
  // dicek lewat POST /api/check dengan answer = indeks (nomor opsi asli dari server).
  function siapkanPilihan(soal, rng, maksPilihan) {
    maksPilihan = maksPilihan || 4;
    var adaJawaban = soal.jawaban !== null && soal.jawaban !== undefined && soal.jawaban !== '';
    if (soal.pilihan && soal.pilihan.length >= 2) {
      var daftar = soal.pilihan.map(function (p, i) { return { teks: p, indeks: i }; });
      var benarDiPilihan = adaJawaban && daftar.some(function (p) { return samaJawaban(p.teks, soal.jawaban); });
      if (!adaJawaban || benarDiPilihan) {
        if (daftar.length > maksPilihan) {
          var kunci = adaJawaban ? daftar.filter(function (p) { return samaJawaban(p.teks, soal.jawaban); }).slice(0, 1) : [];
          var lain = kocok(daftar.filter(function (p) { return kunci.indexOf(p) < 0; }), rng);
          daftar = kunci.concat(lain).slice(0, maksPilihan);
        }
        return kocok(daftar, rng).map(function (p) {
          return { teks: p.teks, indeks: p.indeks, benar: adaJawaban ? samaJawaban(p.teks, soal.jawaban) : null };
        });
      }
    }
    if (adaJawaban) {
      var pengecoh = buatPengecoh(soal.jawaban, maksPilihan - 1, rng);
      if (!pengecoh.length) return null;
      return kocok([{ teks: soal.jawaban, benar: true, indeks: null }].concat(pengecoh.map(function (p) {
        return { teks: p, benar: false, indeks: null };
      })), rng);
    }
    return null;
  }

  // Memecah teks menjadi potongan biasa dan pecahan {a/b} (untuk ditampilkan bertumpuk).
  function pecahTeks(teks) {
    var s = String(teks === undefined || teks === null ? '' : teks);
    var hanyaPecahan = /^\s*(-?\d+)\s*\/\s*(\d+)\s*$/.exec(s);
    if (hanyaPecahan) return [{ jenis: 'pecahan', atas: hanyaPecahan[1], bawah: hanyaPecahan[2] }];
    var hasil = [];
    var pola = /\{([^/{}]+)\/([^/{}]+)\}/g;   // sama dengan rich() di app.js
    var akhir = 0;
    var m;
    while ((m = pola.exec(s)) !== null) {
      if (m.index > akhir) hasil.push({ jenis: 'teks', isi: s.slice(akhir, m.index) });
      hasil.push({ jenis: 'pecahan', atas: m[1].trim(), bawah: m[2].trim() });
      akhir = pola.lastIndex;
    }
    if (akhir < s.length) hasil.push({ jenis: 'teks', isi: s.slice(akhir) });
    return hasil;
  }

  // Soal cadangan kalau server belum jalan (misalnya saat membuka dev.html langsung dari file).
  var TOPIK_LOKAL = [
    { id: 'penjumlahan', nama: 'Penjumlahan' },
    { id: 'pengurangan', nama: 'Pengurangan' },
    { id: 'perkalian', nama: 'Perkalian' },
    { id: 'pembagian', nama: 'Pembagian' },
    { id: 'pecahan', nama: 'Pecahan' }
  ];

  function antara(min, maks, rng) { return min + Math.floor(acak(rng) * (maks - min + 1)); }

  function soalLokal(topik, jumlah, rng) {
    var hasil = [];
    var id = String(topik || '').toLowerCase();
    for (var i = 0; i < jumlah; i++) {
      var a, b, teks, jawaban;
      if (/urang|sub|minus/.test(id)) {
        a = antara(5, 30, rng); b = antara(1, a, rng); teks = a + ' - ' + b + ' = ?'; jawaban = a - b;
      } else if (/kali|mult|times/.test(id)) {
        a = antara(2, 10, rng); b = antara(2, 10, rng); teks = a + ' × ' + b + ' = ?'; jawaban = a * b;
      } else if (/bagi|div/.test(id)) {
        b = antara(2, 10, rng); jawaban = antara(2, 10, rng); a = b * jawaban; teks = a + ' : ' + b + ' = ?';
      } else if (/pecah|frac/.test(id)) {
        b = antara(3, 9, rng); a = antara(1, b - 2, rng); var c = antara(1, b - a - 1, rng);
        teks = '{' + a + '/' + b + '} + {' + c + '/' + b + '} = ?'; jawaban = '{' + (a + c) + '/' + b + '}';
      } else {
        a = antara(1, 20, rng); b = antara(1, 20, rng); teks = a + ' + ' + b + ' = ?'; jawaban = a + b;
      }
      hasil.push({ id: 'lokal-' + i, teks: teks, pilihan: null, jawaban: String(jawaban), topik: id || 'penjumlahan' });
    }
    return hasil;
  }

  var inti = {
    normalisasiTopik: normalisasiTopik,
    normalisasiSoal: normalisasiSoal,
    bakukan: bakukan,
    samaJawaban: samaJawaban,
    nilaiAngka: nilaiAngka,
    buatPengecoh: buatPengecoh,
    siapkanPilihan: siapkanPilihan,
    pecahTeks: pecahTeks,
    soalLokal: soalLokal,
    kocok: kocok,
    TOPIK_LOKAL: TOPIK_LOKAL
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = inti;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // =====================================================================
  // Bagian browser
  // =====================================================================

  var BASE_ASET = (function () {
    try {
      var skrip = document.currentScript;
      if (skrip && skrip.src) return new URL('aset/', skrip.src).href;
    } catch (e) { /* abaikan */ }
    return 'aset/';
  })();
  function aset(nama) { return BASE_ASET + nama; }

  var PUJIAN = ['Hebat!', 'Pintar!', 'Keren!', 'Mantap!', 'Jago!', 'Luar biasa!'];
  var WARNA = ['#ff6b6b', '#ffa94d', '#4dabf7', '#9775fa', '#20c997', '#f06595'];

  // ---------- Akses API ----------

  function ambilJSON(url, opsi, batasMs) {
    if (!window.fetch) return Promise.reject(new Error('fetch tidak tersedia'));
    var pengendali = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (pengendali) pengendali.abort(); }, batasMs || 6000);
    opsi = opsi || {};
    if (pengendali) opsi.signal = pengendali.signal;
    return fetch(url, opsi).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }, function (e) { clearTimeout(timer); throw e; });
  }

  function muatTopik(apiBase) {
    return ambilJSON(apiBase + '/api/topics').then(function (d) {
      var t = normalisasiTopik(d);
      if (!t.length) throw new Error('topik kosong');
      return { topik: t, lokal: false };
    }).catch(function () {
      return { topik: TOPIK_LOKAL.slice(), lokal: true };
    });
  }

  function ambilSoalDari(url) {
    return ambilJSON(url).then(function (d) {
      var soal = normalisasiSoal(d).filter(function (q) { return siapkanPilihan(q) !== null; });
      if (soal.length < 3) throw new Error('soal yang bisa dipakai terlalu sedikit (' + url + ')');
      return soal;
    });
  }

  // Urutan: GET /api/minigame (semua soal sudah pilihan ganda, dari minigame_soal.py)
  // -> GET /api/questions (hanya soal pilihan ganda yang terpakai) -> soal cadangan bawaan.
  function muatSoal(apiBase, topik, jumlah, level) {
    var q = '?topic=' + encodeURIComponent(topik) + '&count=' + jumlah +
      (level !== undefined && level !== null ? '&level=' + encodeURIComponent(level) : '');
    return ambilSoalDari(apiBase + '/api/minigame' + q).catch(function () {
      return ambilSoalDari(apiBase + '/api/questions' + q);
    }).then(function (soal) {
      return { soal: soal, lokal: false };
    }).catch(function (e) {
      if (window.console) console.warn('[MiniGame] Pakai soal cadangan:', e && e.message);
      return { soal: soalLokal(topik, jumlah), lokal: true };
    });
  }

  // Dipakai kalau kunci tidak dikirim server. Sesuai server.py: body {id, answer: nomor opsi},
  // balasan {status: "correct"|"wrong"|..., correct, answer_text}.
  // Hasil: { benar: true | false | null (tidak bisa dicek), kunciTeks: teks jawaban benar | null }
  function cekKeServer(apiBase, soal, pilihan) {
    var jawaban = typeof pilihan.indeks === 'number' ? pilihan.indeks : pilihan.teks;
    return ambilJSON(apiBase + '/api/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: soal.id, answer: jawaban })
    }, 4000).then(function (r) {
      var v = null;
      if (r.status === 'correct' || r.status === 'wrong') v = r.status === 'correct';
      else if (r.status === undefined) v = pertama(r.correct, r.benar, r.is_correct);
      return {
        benar: v === null ? null : !!v,
        kunciTeks: typeof r.answer_text === 'string' ? r.answer_text : null
      };
    }).catch(function () { return { benar: null, kunciTeks: null }; });
  }

  // ---------- Tampilan ----------

  var CSS = [
    '.mg-akar{--mg-utama:#2f80ed;--mg-teks:#2d2a32;position:relative;display:flex;flex-direction:column;overflow:hidden;',
    'font-family:inherit;color:var(--mg-teks);background:linear-gradient(#bfe8ff,#e9f7ff 55%,#fff6dc);',
    '-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}',
    '.mg-akar *{box-sizing:border-box}',
    '.mg-akar.mg-overlay{position:fixed;inset:0;z-index:9000;height:100vh;height:100dvh}',
    '.mg-akar.mg-tertanam{width:100%;height:min(82vh,680px);min-height:460px;border-radius:24px;box-shadow:0 6px 24px rgba(0,0,0,.12)}',
    '.mg-layar{position:absolute;inset:0;display:none;flex-direction:column}',
    '.mg-layar.mg-aktif{display:flex}',
    '.mg-tengah{flex:1;overflow:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;',
    'gap:14px;padding:20px 18px;text-align:center}',
    '.mg-tengah h2{margin:0;font-size:clamp(1.6rem,6vw,2.2rem);line-height:1.15}',
    '.mg-tengah p{margin:0;max-width:30em;font-size:1.05rem;line-height:1.45}',
    '.mg-maskot-besar{width:min(34vw,150px);height:auto}',
    '.mg-topik{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;width:100%;max-width:520px}',
    '.mg-btn{min-height:56px;padding:10px 18px;border:0;border-radius:18px;font:inherit;font-size:1.15rem;font-weight:800;',
    'cursor:pointer;color:#fff;background:var(--mg-utama);box-shadow:0 4px 0 rgba(0,0,0,.18)}',
    '.mg-btn:active{transform:translateY(2px);box-shadow:0 2px 0 rgba(0,0,0,.18)}',
    '.mg-btn:focus-visible,.mg-ikon:focus-visible{outline:3px solid #222;outline-offset:2px}',
    '.mg-btn.mg-kedua{background:#fff;color:var(--mg-teks);border:2px solid rgba(0,0,0,.1)}',
    '.mg-btn.mg-topik-btn{background:#fff;color:var(--mg-teks);border:3px solid #ffd23f}',
    '.mg-baris-btn{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;width:100%;max-width:520px}',
    '.mg-baris-btn .mg-btn{flex:1 1 160px}',
    '.mg-catatan{font-size:.9rem!important;color:#6b6b6b}',
    '.mg-hud{flex:none;padding:10px 12px 8px;display:flex;flex-direction:column;gap:8px;background:rgba(255,255,255,.75);',
    'backdrop-filter:blur(4px);border-bottom:2px solid rgba(0,0,0,.06);z-index:2}',
    '.mg-hud-atas{display:flex;align-items:center;gap:8px}',
    '.mg-ikon{flex:none;width:48px;height:48px;border-radius:50%;border:2px solid rgba(0,0,0,.08);background:#fff;font-size:1.3rem;',
    'cursor:pointer;display:inline-flex;align-items:center;justify-content:center;color:inherit;padding:0}',
    '.mg-nyawa{display:flex;gap:2px}',
    '.mg-nyawa img{width:30px;height:30px}',
    '.mg-nyawa img.mg-hilang{filter:grayscale(1);opacity:.3}',
    '.mg-skor{margin-left:auto;font-weight:900;font-size:1.35rem;display:flex;align-items:center;gap:6px}',
    '.mg-skor img{width:30px;height:30px}',
    '.mg-hud-atas .snd-tombol{min-width:48px;min-height:48px;padding:0 10px}',
    '.mg-soal-baris{display:flex;align-items:center;gap:10px}',
    '.mg-soal-baris img{width:52px;height:52px;flex:none;transition:transform .2s}',
    '.mg-soal{flex:1;font-size:clamp(1.4rem,6.5vw,2.1rem);font-weight:900;line-height:1.15;text-align:center;',
    'background:#fff;border-radius:16px;padding:8px 12px;border:3px solid #ffd23f;min-height:56px;display:flex;',
    'align-items:center;justify-content:center;flex-wrap:wrap}',
    '.mg-soal.mg-soal-panjang{font-size:clamp(1.05rem,4.8vw,1.6rem)}',
    '.mg-pecahan{display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;line-height:1.05;',
    'font-size:.78em;margin:0 .12em}',
    '.mg-pecahan>span:first-child{border-bottom:.12em solid currentColor;padding:0 .18em}',
    '.mg-arena{position:relative;flex:1;overflow:hidden;touch-action:none;cursor:pointer}',
    '.mg-lantai{position:absolute;left:0;right:0;bottom:0;height:18px;background:#7ed957;border-top:4px solid #5cb83a}',
    '.mg-item{position:absolute;left:0;top:0;display:flex;align-items:center;justify-content:center;border-radius:50%;',
    'color:#fff;font-weight:900;border:4px solid rgba(255,255,255,.85);box-shadow:0 5px 0 rgba(0,0,0,.15);',
    'text-shadow:0 2px 0 rgba(0,0,0,.2);will-change:transform;line-height:1}',
    '.mg-item.mg-kapsul{width:auto!important;min-width:var(--mg-ukuran,64px);padding:0 .7em;border-radius:999px;white-space:nowrap}',
    '.mg-item.mg-pop{transition:opacity .25s,scale .25s;opacity:0;scale:1.4}',
    '.mg-item.mg-cek{filter:grayscale(.6)}',
    '.mg-keranjang{position:absolute;left:0;top:0;will-change:transform;pointer-events:none}',
    '.mg-keranjang img{width:100%;height:100%;display:block}',
    '.mg-goyang{animation:mg-goyang .35s}',
    '@keyframes mg-goyang{25%{rotate:-8deg}75%{rotate:8deg}}',
    '.mg-pesan{position:absolute;left:50%;top:14px;transform:translate(-50%,-8px);opacity:0;transition:opacity .2s,transform .2s;',
    'background:#fff;border-radius:16px;padding:8px 16px;font-weight:900;font-size:1.25rem;pointer-events:none;',
    'box-shadow:0 4px 14px rgba(0,0,0,.15);white-space:nowrap;max-width:92%;display:flex;align-items:center;gap:.3em}',
    '.mg-pesan.mg-tampil{opacity:1;transform:translate(-50%,0)}',
    '.mg-pesan.mg-baik{color:#178a3c;border:3px solid #7ed957}',
    '.mg-pesan.mg-buruk{color:#c2410c;border:3px solid #ffa94d}',
    '.mg-jeda{position:absolute;inset:0;z-index:5;display:none;align-items:center;justify-content:center;',
    'background:rgba(20,20,40,.45);padding:20px}',
    '.mg-jeda.mg-aktif{display:flex}',
    '.mg-kartu{background:#fff;border-radius:24px;padding:22px;width:100%;max-width:360px;display:flex;flex-direction:column;',
    'gap:12px;text-align:center}',
    '.mg-kartu h3{margin:0;font-size:1.5rem}',
    '.mg-hasil-skor{font-size:3rem;font-weight:900;line-height:1}',
    '.mg-hasil-koin{display:inline-flex;align-items:center;gap:8px;font-size:1.4rem;font-weight:900;color:#b7791f;',
    'background:#fff8e1;border:3px solid #ffd23f;border-radius:999px;padding:6px 18px}',
    '.mg-hasil-koin img{width:34px;height:34px}',
    '.mg-memuat{width:48px;height:48px;border-radius:50%;border:6px solid #fff;border-top-color:var(--mg-utama);',
    'animation:mg-putar .8s linear infinite}',
    '@keyframes mg-putar{to{transform:rotate(360deg)}}',
    '@media (prefers-reduced-motion:reduce){.mg-goyang,.mg-memuat{animation:none}}'
  ].join('');

  function pasangGaya() {
    if (document.getElementById('mg-gaya')) return;
    var el = document.createElement('style');
    el.id = 'mg-gaya';
    el.textContent = CSS;
    document.head.appendChild(el);
  }

  function isiTeks(el, teks) {
    el.textContent = '';
    pecahTeks(teks).forEach(function (bagian) {
      if (bagian.jenis === 'pecahan') {
        var p = document.createElement('span');
        p.className = 'mg-pecahan';
        var atas = document.createElement('span');
        var bawah = document.createElement('span');
        atas.textContent = bagian.atas;
        bawah.textContent = bagian.bawah;
        p.appendChild(atas);
        p.appendChild(bawah);
        el.appendChild(p);
      } else {
        el.appendChild(document.createTextNode(bagian.isi));
      }
    });
  }

  function buat(tag, kelas, html) {
    var el = document.createElement(tag);
    if (kelas) el.className = kelas;
    if (html !== undefined) el.innerHTML = html;
    return el;
  }

  // ---------- Permainan ----------

  var permainanAktif = null;

  function Permainan(wadah, opsi) {
    opsi = opsi || {};
    var self = this;
    var apiBase = opsi.apiBase || '';
    var jumlahSoal = opsi.jumlahSoal || 10;
    var nyawaAwal = opsi.nyawa || 3;
    var modeOverlay = !!opsi.overlay;

    var status = 'awal';
    var topikDipilih = null;
    var soalList = [];
    var soalLokalDipakai = false;
    var indeks = 0;
    var skor = 0;
    var nyawa = nyawaAwal;
    var item = [];
    var ronde = null;
    var nomorRonde = 0;
    var sudahDicatat = false;
    var rafId = null;
    var waktuSebelum = 0;
    var tombolDitekan = {};
    var lebar = 0, tinggi = 0;
    var keranjang = { x: 0, target: 0, lebar: 110, tinggi: 70 };
    var timer = [];

    pasangGaya();
    var akar = buat('div', 'mg-akar ' + (modeOverlay ? 'mg-overlay' : 'mg-tertanam'));
    akar.setAttribute('role', modeOverlay ? 'dialog' : 'region');
    akar.setAttribute('aria-label', 'Mini-game Tangkap Jawaban');

    // Layar awal
    var layarAwal = buat('div', 'mg-layar');
    var awalIsi = buat('div', 'mg-tengah');
    awalIsi.innerHTML =
      '<img class="mg-maskot-besar" src="' + aset('maskot.svg') + '" alt="">' +
      '<h2>Tangkap Jawaban!</h2>' +
      '<p>Geser keranjang dengan jari (atau tombol ← →). Tangkap jawaban yang <b>benar</b>, hindari yang salah!</p>' +
      '<div class="mg-topik" aria-label="Pilih topik"></div>' +
      '<p class="mg-catatan mg-catatan-awal"></p>' +
      (modeOverlay ? '<button type="button" class="mg-btn mg-kedua mg-keluar-awal">Kembali</button>' : '');
    layarAwal.appendChild(awalIsi);
    var wadahTopik = awalIsi.querySelector('.mg-topik');
    var catatanAwal = awalIsi.querySelector('.mg-catatan-awal');

    // Layar memuat
    var layarMuat = buat('div', 'mg-layar');
    layarMuat.innerHTML = '<div class="mg-tengah"><div class="mg-memuat" aria-hidden="true"></div><p>Menyiapkan soal…</p></div>';

    // Layar main
    var layarMain = buat('div', 'mg-layar');
    var hud = buat('div', 'mg-hud');
    hud.innerHTML =
      '<div class="mg-hud-atas">' +
      '<button type="button" class="mg-ikon mg-tombol-jeda" aria-label="Jeda">⏸</button>' +
      '<div class="mg-nyawa" aria-label="Nyawa"></div>' +
      '<div class="mg-skor" aria-live="polite"><img src="' + aset('bintang.svg') + '" alt=""><span>0</span></div>' +
      '<span class="mg-slot-mute"></span>' +
      '</div>' +
      '<div class="mg-soal-baris"><img class="mg-maskot" src="' + aset('maskot.svg') + '" alt="">' +
      '<div class="mg-soal" aria-live="polite"></div><span class="mg-slot-baca"></span></div>';
    var arena = buat('div', 'mg-arena');
    arena.setAttribute('aria-label', 'Area permainan. Pakai tombol panah kiri dan kanan untuk menggeser keranjang.');
    arena.tabIndex = 0;
    var lantai = buat('div', 'mg-lantai');
    var elKeranjang = buat('div', 'mg-keranjang', '<img src="' + aset('keranjang.svg') + '" alt="">');
    var pesan = buat('div', 'mg-pesan');
    pesan.setAttribute('role', 'status');
    arena.appendChild(lantai);
    arena.appendChild(elKeranjang);
    arena.appendChild(pesan);
    layarMain.appendChild(hud);
    layarMain.appendChild(arena);
    var elNyawa = hud.querySelector('.mg-nyawa');
    var elSkor = hud.querySelector('.mg-skor span');
    var elSoal = hud.querySelector('.mg-soal');
    var elMaskot = hud.querySelector('.mg-maskot');

    // Layar jeda (di atas layar main)
    var layarJeda = buat('div', 'mg-jeda');
    layarJeda.innerHTML = '<div class="mg-kartu"><h3>Istirahat dulu</h3>' +
      '<button type="button" class="mg-btn mg-lanjut">Lanjut main</button>' +
      '<button type="button" class="mg-btn mg-kedua mg-berhenti">Berhenti</button></div>';
    layarMain.appendChild(layarJeda);

    // Layar akhir
    var layarAkhir = buat('div', 'mg-layar');
    var akhirIsi = buat('div', 'mg-tengah');
    layarAkhir.appendChild(akhirIsi);

    [layarAwal, layarMuat, layarMain, layarAkhir].forEach(function (l) { akar.appendChild(l); });

    if (window.Sound) {
      window.Sound.mountMuteButton(hud.querySelector('.mg-slot-mute'));
      window.Sound.mountReadButton(hud.querySelector('.mg-slot-baca'), function () {
        return ronde ? ronde.soal.teks : '';
      }, { tanpaLabel: true });
    }

    wadah.appendChild(akar);
    if (modeOverlay) {
      self._overflowLama = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }

    function tampilkan(layar) {
      [layarAwal, layarMuat, layarMain, layarAkhir].forEach(function (l) { l.classList.toggle('mg-aktif', l === layar); });
    }

    function setTimer(fn, ms) {
      var id = setTimeout(function () {
        timer = timer.filter(function (t) { return t !== id; });
        fn();
      }, ms);
      timer.push(id);
      return id;
    }

    function hapusTimer() {
      timer.forEach(clearTimeout);
      timer = [];
    }

    // ----- Layar awal -----

    function tampilkanTopik(daftar, lokal) {
      wadahTopik.innerHTML = '';
      var daftarTampil = opsi.topik
        ? daftar.filter(function (t) { return t.id === String(opsi.topik); })
        : daftar;
      if (!daftarTampil.length) daftarTampil = [{ id: String(opsi.topik), nama: namaCantik(opsi.topik) }];
      daftarTampil.forEach(function (t) {
        var b = buat('button', 'mg-btn mg-topik-btn');
        b.type = 'button';
        b.textContent = daftarTampil.length === 1 ? 'Mulai: ' + t.nama : t.nama;
        b.addEventListener('click', function () { mulai(t); });
        wadahTopik.appendChild(b);
      });
      catatanAwal.textContent = lokal ? 'Server belum tersambung, pakai soal latihan bawaan.' : '';
    }

    function keLayarAwal() {
      hentikanLoop();
      hapusTimer();
      status = 'awal';
      tampilkan(layarAwal);
      wadahTopik.innerHTML = '<div class="mg-memuat" aria-hidden="true" style="margin:auto"></div>';
      muatTopik(apiBase).then(function (h) {
        if (status === 'awal') tampilkanTopik(h.topik, h.lokal);
      });
    }

    // ----- Mulai permainan -----

    function mulai(topik) {
      if (window.Sound) window.Sound.klik();
      topikDipilih = topik;
      status = 'memuat';
      tampilkan(layarMuat);
      muatSoal(apiBase, topik.id, jumlahSoal + 5, opsi.level).then(function (h) {
        if (status !== 'memuat') return;
        soalList = h.soal.slice(0, jumlahSoal);
        soalLokalDipakai = h.lokal;
        indeks = 0;
        skor = 0;
        nyawa = nyawaAwal;
        sudahDicatat = false;
        item.forEach(function (it) { it.el.remove(); });
        item = [];
        status = 'main';
        tampilkan(layarMain);
        ukurArena();
        keranjang.x = keranjang.target = lebar / 2;
        perbaruiHud();
        mulaiRonde();
        jalankanLoop();
        arena.focus({ preventScroll: true });
      });
    }

    function perbaruiHud() {
      elSkor.textContent = skor;
      var html = '';
      for (var i = 0; i < nyawaAwal; i++) {
        html += '<img src="' + aset('hati.svg') + '" alt=""' + (i >= nyawa ? ' class="mg-hilang"' : '') + '>';
      }
      elNyawa.innerHTML = html;
      elNyawa.setAttribute('aria-label', 'Nyawa ' + nyawa + ' dari ' + nyawaAwal);
    }

    function ukuranItem() {
      return Math.round(Math.max(58, Math.min(86, lebar / 5.5)));
    }

    function mulaiRonde() {
      item.forEach(function (it) { it.el.remove(); });
      item = [];
      // lewati soal yang tidak bisa dibuatkan pilihan
      var soal = null;
      var pilihan = null;
      while (indeks < soalList.length && !pilihan) {
        soal = soalList[indeks++];
        pilihan = siapkanPilihan(soal);
      }
      if (!pilihan) { selesai('habis'); return; }

      nomorRonde += 1;
      ronde = { nomor: nomorRonde, soal: soal, selesai: false, menunggu: 0 };
      isiTeks(elSoal, soal.teks);
      elSoal.setAttribute('data-soal', soal.teks);
      elSoal.classList.toggle('mg-soal-panjang', soal.teks.replace(/[{}]/g, '').length > 22);
      gantiMaskot('maskot.svg');

      var ukuran = ukuranItem();
      var jalur = kocok(pilihan.map(function (_, i) { return i; }));
      var urutanJatuh = kocok(pilihan.map(function (_, i) { return i; }));
      var y = -ukuran;
      urutanJatuh.forEach(function (i, ke) {
        var p = pilihan[i];
        if (ke > 0) y -= ukuran * (0.9 + Math.random() * 1.1);
        var el = buat('div', 'mg-item');
        el.style.width = el.style.height = ukuran + 'px';
        el.style.setProperty('--mg-ukuran', ukuran + 'px');
        var panjang = pecahTeks(p.teks).reduce(function (n, b) {   // pecahan dihitung selebar bagian terpanjang
          return n + (b.jenis === 'pecahan' ? Math.max(b.atas.length, b.bawah.length) : b.isi.replace(/\s/g, '').length);
        }, 0);
        el.style.fontSize = Math.round(ukuran * (panjang > 5 ? 0.28 : panjang > 2 ? 0.33 : 0.4)) + 'px';
        el.style.background = WARNA[(nomorRonde + i) % WARNA.length];
        var lonjong = panjang > 3 || /[<>≤≥x]/.test(p.teks);   // "x ≥ −4" dan sejenisnya jadi kapsul, bukan bulatan
        if (lonjong) el.classList.add('mg-kapsul');
        isiTeks(el, p.teks);
        arena.insertBefore(el, elKeranjang);
        item.push({
          el: el, teks: p.teks, benar: p.benar, indeks: p.indeks, hidup: true, ukuran: ukuran,
          lebar: lonjong ? el.offsetWidth : ukuran,
          rasioX: (jalur[i] + 0.5) / pilihan.length, y: y
        });
      });
      render();
    }

    function kecepatan() {
      var waktuJatuh = Math.max(3.4, 6.8 - skor * 0.25); // detik dari atas ke bawah, makin cepat kalau skor naik
      return tinggi / waktuJatuh;
    }

    // ----- Loop -----

    function jalankanLoop() {
      if (rafId) return;
      waktuSebelum = performance.now();
      rafId = requestAnimationFrame(langkah);
    }

    function hentikanLoop() {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;
    }

    function langkah(t) {
      rafId = null;
      if (status !== 'main') return;
      var dt = Math.min(0.05, Math.max(0, (t - waktuSebelum) / 1000));
      waktuSebelum = t;
      perbarui(dt);
      render();
      rafId = requestAnimationFrame(langkah);
    }

    function perbarui(dt) {
      // keranjang mengikuti jari/tombol dengan halus
      if (tombolDitekan.kiri) keranjang.target -= lebar * 1.1 * dt;
      if (tombolDitekan.kanan) keranjang.target += lebar * 1.1 * dt;
      var setengah = keranjang.lebar / 2;
      keranjang.target = Math.max(setengah, Math.min(lebar - setengah, keranjang.target));
      keranjang.x += (keranjang.target - keranjang.x) * Math.min(1, dt * 16);

      var atasKeranjang = tinggi - 18 - keranjang.tinggi;
      var v = kecepatan();
      item.forEach(function (it) {
        if (!it.hidup) return;
        it.y += v * dt;
        var bawah = it.y + it.ukuran;
        var tengahX = it.rasioX * lebar;
        var diMulut = bawah >= atasKeranjang + keranjang.tinggi * 0.25 &&
          it.y + it.ukuran / 2 <= atasKeranjang + keranjang.tinggi * 0.75;
        if (diMulut && Math.abs(tengahX - keranjang.x) <= keranjang.lebar / 2) {
          tangkap(it);
        } else if (bawah >= tinggi - 14) {
          jatuh(it);
        }
      });
    }

    function render() {
      elKeranjang.style.width = keranjang.lebar + 'px';
      elKeranjang.style.height = keranjang.tinggi + 'px';
      elKeranjang.style.transform = 'translate3d(' + (keranjang.x - keranjang.lebar / 2) + 'px,' +
        (tinggi - 18 - keranjang.tinggi) + 'px,0)';
      item.forEach(function (it) {
        if (!it.hidup && !it.pop) return;
        it.el.style.transform = 'translate3d(' + (it.rasioX * lebar - it.lebar / 2) + 'px,' + it.y + 'px,0)';
      });
    }

    // ----- Kejadian -----

    function letuskan(it) {
      it.hidup = false;
      it.pop = true;
      it.el.classList.add('mg-pop');
      setTimer(function () { it.el.remove(); it.pop = false; }, 260);
    }

    // Server tidak mengirim kunci di awal. Begitu satu jawaban dicek, balasan server
    // (answer_text) dipakai untuk menandai jawaban lain di ronde yang sama.
    function pelajariKunci(r, kunciTeks) {
      if (!kunciTeks || r.kunciTeks) return;
      r.kunciTeks = kunciTeks;
      item.forEach(function (x) { if (x.benar === null) x.benar = samaJawaban(x.teks, kunciTeks); });
    }

    function cekItem(r, it, lanjut) {
      r.menunggu += 1;
      cekKeServer(apiBase, r.soal, it).then(function (h) {
        r.menunggu -= 1;
        if (r !== ronde || status === 'akhir' || status === 'tutup') return;
        if (h.benar !== null) it.benar = h.benar;
        pelajariKunci(r, h.kunciTeks);
        if (!r.selesai) lanjut(h.benar);
      });
    }

    function tangkap(it) {
      var r = ronde;
      if (!r || r.selesai) return;
      letuskan(it);
      if (it.benar === true) return berhasil(r);
      if (it.benar === false) return salahTangkap(r);
      cekItem(r, it, function (benar) {           // tanya POST /api/check
        if (benar === true) berhasil(r);
        else if (benar === false) salahTangkap(r);
        else periksaRondeKosong(r);               // server tidak bisa dihubungi: tidak dihukum
      });
    }

    function jatuh(it) {
      var r = ronde;
      letuskan(it);
      if (!r || r.selesai) return;
      if (it.benar === true) return gagalRonde(r, it.teks);
      if (it.benar === false) return periksaRondeKosong(r);
      cekItem(r, it, function (benar) {           // apakah yang jatuh tadi jawaban benar?
        if (benar === true) gagalRonde(r, it.teks);
        else periksaRondeKosong(r);
      });
    }

    function periksaRondeKosong(r) {
      var masihAda = item.some(function (x) { return x.hidup; });
      if (!masihAda && !r.menunggu && !r.selesai) gagalRonde(r, r.kunciTeks || null);
    }

    function berhasil(r) {
      r.selesai = true;
      skor += 1;
      perbaruiHud();
      if (window.Sound) window.Sound.benar();
      gantiMaskot('maskot-senang.svg');
      tampilkanPesan(PUJIAN[Math.floor(Math.random() * PUJIAN.length)] + ' +1', true);
      item.forEach(function (x) { if (x.hidup) letuskan(x); });
      setTimer(mulaiRonde, 750);
    }

    function kurangiNyawa() {
      nyawa = Math.max(0, nyawa - 1);
      perbaruiHud();
      elKeranjang.classList.remove('mg-goyang');
      void elKeranjang.offsetWidth;
      elKeranjang.classList.add('mg-goyang');
      if (window.Sound) window.Sound.salah();
      gantiMaskot('maskot-semangat.svg');
    }

    function salahTangkap(r) {
      kurangiNyawa();
      if (nyawa <= 0) {
        r.selesai = true;
        tampilkanPesan('Ups, bukan itu!', false);
        setTimer(function () { selesai('nyawa'); }, 900);
        return;
      }
      tampilkanPesan('Ups, bukan itu. Ayo coba lagi!', false);
      periksaRondeKosong(r);
    }

    function gagalRonde(r, jawabanBenar) {
      r.selesai = true;
      kurangiNyawa();
      if (jawabanBenar !== null && jawabanBenar !== undefined) tampilkanPesan('Hampir! Jawabannya ', false, jawabanBenar);
      else tampilkanPesan('Hampir! Ayo coba soal berikutnya', false);
      item.forEach(function (x) { if (x.hidup) letuskan(x); });
      setTimer(function () {
        if (nyawa <= 0) selesai('nyawa');
        else mulaiRonde();
      }, 1500);
    }

    var timerPesan = null;
    function tampilkanPesan(teks, baik, jawaban) {
      pesan.textContent = teks;
      if (jawaban !== undefined) {
        var s = document.createElement('span');
        isiTeks(s, jawaban);
        pesan.appendChild(s);
      }
      pesan.className = 'mg-pesan mg-tampil ' + (baik ? 'mg-baik' : 'mg-buruk');
      clearTimeout(timerPesan);
      timerPesan = setTimeout(function () { pesan.classList.remove('mg-tampil'); }, baik ? 900 : 1600);
    }

    function gantiMaskot(nama) {
      elMaskot.src = aset(nama);
      elMaskot.style.transform = 'scale(1.15)';
      setTimeout(function () { elMaskot.style.transform = ''; }, 200);
    }

    // ----- Selesai -----

    function catatKoin() {
      if (sudahDicatat) return null;
      sudahDicatat = true;
      if (window.Rewards && window.Rewards.recordMinigame) {
        return window.Rewards.recordMinigame(skor, topikDipilih ? topikDipilih.id : null);
      }
      return null;
    }

    function selesai(alasan) {
      if (status === 'akhir') return;
      status = 'akhir';
      hentikanLoop();
      hapusTimer();
      var hasil = catatKoin();
      var koin = hasil ? hasil.koin : skor;
      var terbaik = window.Rewards ? window.Rewards.getState().minigame.skorTerbaik : skor;
      var judul = alasan === 'habis' ? 'Hebat, semua soal selesai!' : (skor ? 'Permainan selesai!' : 'Ayo coba lagi!');
      akhirIsi.innerHTML =
        '<img class="mg-maskot-besar" src="' + aset(skor ? 'maskot-senang.svg' : 'maskot-semangat.svg') + '" alt="">' +
        '<h2>' + judul + '</h2>' +
        '<p>Jawaban benar yang kamu tangkap</p>' +
        '<div class="mg-hasil-skor">' + skor + '</div>' +
        (koin ? '<div class="mg-hasil-koin"><img src="' + aset('koin.svg') + '" alt="">+' + koin + ' koin</div>' : '') +
        '<p class="mg-catatan">Skor terbaikmu: ' + terbaik + (soalLokalDipakai ? ' · soal latihan bawaan' : '') + '</p>' +
        '<div class="mg-baris-btn">' +
        '<button type="button" class="mg-btn mg-ulang">Main lagi</button>' +
        (opsi.topik ? '' : '<button type="button" class="mg-btn mg-kedua mg-ganti">Pilih topik lain</button>') +
        (modeOverlay ? '<button type="button" class="mg-btn mg-kedua mg-keluar-akhir">Keluar</button>' : '') +
        '</div>';
      tampilkan(layarAkhir);
      if (window.Sound) (skor ? window.Sound.menang : window.Sound.klik)();
      akhirIsi.querySelector('.mg-ulang').addEventListener('click', function () { mulai(topikDipilih); });
      var ganti = akhirIsi.querySelector('.mg-ganti');
      if (ganti) ganti.addEventListener('click', keLayarAwal);
      var keluar = akhirIsi.querySelector('.mg-keluar-akhir');
      if (keluar) keluar.addEventListener('click', function () { self.tutup(); });
      akhirIsi.querySelector('.mg-ulang').focus();
    }

    // ----- Jeda -----

    function jeda() {
      if (status !== 'main') return;
      status = 'jeda';
      hentikanLoop();
      layarJeda.classList.add('mg-aktif');
      layarJeda.querySelector('.mg-lanjut').focus();
    }

    function lanjut() {
      if (status !== 'jeda') return;
      status = 'main';
      layarJeda.classList.remove('mg-aktif');
      arena.focus({ preventScroll: true });
      jalankanLoop();
    }

    hud.querySelector('.mg-tombol-jeda').addEventListener('click', jeda);
    layarJeda.querySelector('.mg-lanjut').addEventListener('click', lanjut);
    layarJeda.querySelector('.mg-berhenti').addEventListener('click', function () {
      layarJeda.classList.remove('mg-aktif');
      status = 'main';
      selesai('berhenti');
    });
    var keluarAwal = awalIsi.querySelector('.mg-keluar-awal');
    if (keluarAwal) keluarAwal.addEventListener('click', function () { self.tutup(); });

    // ----- Kontrol -----

    function ukurArena() {
      var kotak = arena.getBoundingClientRect();
      var tinggiLama = tinggi;
      lebar = kotak.width;
      tinggi = kotak.height;
      keranjang.lebar = Math.round(Math.max(96, Math.min(160, lebar * 0.26)));
      keranjang.tinggi = Math.round(keranjang.lebar * 0.62);
      if (tinggiLama && tinggi && tinggiLama !== tinggi) {
        item.forEach(function (it) { it.y = it.y * tinggi / tinggiLama; });
      }
    }

    function arahkan(e) {
      if (status !== 'main') return;
      var kotak = arena.getBoundingClientRect();
      keranjang.target = e.clientX - kotak.left;
    }

    arena.addEventListener('pointerdown', function (e) {
      arahkan(e);
      if (arena.setPointerCapture) { try { arena.setPointerCapture(e.pointerId); } catch (er) { /* abaikan */ } }
    });
    arena.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'mouse' || e.buttons || e.pressure > 0) arahkan(e);
    });

    function tombolBawah(e) {
      if (status === 'main' && (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A')) { tombolDitekan.kiri = true; e.preventDefault(); }
      else if (status === 'main' && (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D')) { tombolDitekan.kanan = true; e.preventDefault(); }
      else if (e.key === 'Escape') { if (status === 'main') jeda(); else if (status === 'jeda') lanjut(); }
      else if ((e.key === 'p' || e.key === 'P') && status === 'main') jeda();
    }
    function tombolAtas(e) {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') tombolDitekan.kiri = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') tombolDitekan.kanan = false;
    }
    function saatTersembunyi() { if (document.hidden) jeda(); }
    function saatUkuranBerubah() { if (status === 'main' || status === 'jeda') { ukurArena(); render(); } }

    document.addEventListener('keydown', tombolBawah);
    document.addEventListener('keyup', tombolAtas);
    document.addEventListener('visibilitychange', saatTersembunyi);
    window.addEventListener('blur', jeda);
    window.addEventListener('resize', saatUkuranBerubah);

    this.tutup = function () {
      if (status === 'main' || status === 'jeda') catatKoin();
      status = 'tutup';
      hentikanLoop();
      hapusTimer();
      clearTimeout(timerPesan);
      if (window.Sound) window.Sound.berhentiBaca();
      document.removeEventListener('keydown', tombolBawah);
      document.removeEventListener('keyup', tombolAtas);
      document.removeEventListener('visibilitychange', saatTersembunyi);
      window.removeEventListener('blur', jeda);
      window.removeEventListener('resize', saatUkuranBerubah);
      akar.remove();
      if (modeOverlay) document.body.style.overflow = self._overflowLama || '';
      if (permainanAktif === self) permainanAktif = null;
      if (typeof opsi.saatTutup === 'function') opsi.saatTutup();
    };

    this.mulaiTopik = function (id) { mulai({ id: String(id), nama: namaCantik(id) }); };
    this.status = function () { return { status: status, skor: skor, nyawa: nyawa, soal: ronde && ronde.soal }; };

    keLayarAwal();
  }

  function open(opsi) {
    opsi = Object.assign({}, opsi || {}, { overlay: true });
    if (permainanAktif) permainanAktif.tutup();
    permainanAktif = new Permainan(document.body, opsi);
    return permainanAktif;
  }

  function mount(target, opsi) {
    var wadah = typeof target === 'string' ? document.querySelector(target) : target;
    if (!wadah) return null;
    opsi = Object.assign({}, opsi || {}, { overlay: false });
    if (permainanAktif) permainanAktif.tutup();
    permainanAktif = new Permainan(wadah, opsi);
    return permainanAktif;
  }

  function close() { if (permainanAktif) permainanAktif.tutup(); }

  window.MiniGame = {
    open: open,
    mount: mount,
    close: close,
    aktif: function () { return permainanAktif; },
    _inti: inti
  };

  function pasangOtomatis() {
    var el = document.querySelector('[data-minigame]');
    if (el && !el.firstChild) mount(el, { topik: el.getAttribute('data-topik') || undefined });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pasangOtomatis);
  else pasangOtomatis();
})(typeof window !== 'undefined' ? window : globalThis);
