/*
 * rewards.js — Koin, streak harian, dan badge
 * Pemilik: Orang 3 (branch feature/rewards-minigame)
 *
 * KONTRAK untuk Orang 2 (jangan diubah diam-diam, umumkan di grup dulu):
 *   Rewards.onAnswer(benar, topik)     panggil setelah SETIAP jawaban di kuis
 *   Rewards.onLevelComplete(bintang)   panggil di layar hasil (bintang 0-3)
 *   Rewards.getState()                 salinan data: koin, streak, badge, riwayat, ringkasan topik
 *
 * Tambahan opsional (kontrak di atas tetap jalan tanpa ini):
 *   Rewards.onLevelComplete(bintang, { levelId: "penjumlahan-1", totalLevel: 9 })
 *       -> dengan levelId + totalLevel, badge "Juara Semua Level" bisa dihitung otomatis
 *   Rewards.setTotalLevel(n)
 *   <div data-rewards-widget></div>    taruh di header, widget koin/streak/badge terpasang sendiri
 *   Rewards.mountWidget(elemenAtauSelector)
 *   Rewards.recordMinigame(skor, topik)   dipakai minigame.js
 *   Rewards.subscribe(fn)                 fn(state, peristiwa) dipanggil tiap data berubah
 *   Rewards.pengaturan.suaraOtomatis      true = onAnswer otomatis memutar Sound.benar()/Sound.salah()
 *
 * Koin untuk membuka materi bonus (dibuka sekali, terbuka selamanya):
 *   Rewards.buka(id, harga)               -> { ok, sudah, kurang }  mengurangi koin & mencatat materi terbuka
 *   Rewards.sudahBuka(id)                 -> true/false
 *   Rewards.onKuisSelesai({dijawab, total, gameOver})   bonus usaha kalau kuis dikerjakan sampai habis
 *   Rewards.onPerbaikan(jumlahBenar)      koin untuk soal salah yang berhasil diperbaiki
 *
 * Semua data disimpan di localStorage dengan kunci "rewards". Tidak ada data anak yang dikirim ke server.
 */
(function (global) {
  'use strict';

  var KUNCI = 'rewards';
  var VERSI = 1;
  var SATU_HARI = 86400000;

  // Angka-angka permainan dikumpulkan di sini supaya gampang diatur bareng tim.
  var ATURAN = {
    koinPerBenar: 1,
    bonusBeruntun: 5,        // bonus tiap kelipatan 5 benar berturut-turut
    koinPerBintang: 5,       // level selesai: bintang x 5 koin
    koinMinigameMaks: 50,    // batas koin dari sekali main mini-game
    bonusSelesaiKuis: 3,     // bonus usaha: kuis dikerjakan sampai soal terakhir (tidak peduli benar/salah)
    minSoalBonus: 5,         // kuis di bawah ini tidak dapat bonus (supaya tidak diulang-ulang 1 soal saja)
    maksRiwayat: 300,        // jawaban terakhir yang disimpan (untuk halaman orang tua)
    jendelaTopik: 10,        // berapa jawaban terakhir per topik yang dinilai
    minJawabUntukNilai: 5,   // di bawah ini topik dianggap "baru mulai"
    akurasiDikuasai: 0.8,
    akurasiSeringSalah: 0.6
  };

  var BADGES = [
    { id: 'pertama-benar', nama: 'Langkah Pertama', deskripsi: 'Menjawab benar untuk pertama kali', ikon: 'badge-pertama.svg' },
    { id: 'lima-beruntun', nama: 'Lima Beruntun', deskripsi: '5 jawaban benar berturut-turut', ikon: 'badge-beruntun.svg' },
    { id: 'streak-3-hari', nama: 'Rajin 3 Hari', deskripsi: 'Bermain 3 hari berturut-turut', ikon: 'badge-streak.svg' },
    { id: 'tiga-bintang', nama: 'Bintang Sempurna', deskripsi: 'Dapat 3 bintang di satu level', ikon: 'badge-bintang.svg' },
    { id: 'semua-level', nama: 'Juara Semua Level', deskripsi: 'Menyelesaikan semua level', ikon: 'badge-juara.svg' }
  ];

  // ---------- Tanggal (patokan WIB, UTC+7, apa pun zona waktu perangkat) ----------
  // Pergantian hari (streak, quest harian) selalu pukul 00:00 WIB.

  var WIB_MS = 7 * 3600000;

  function dua(n) { return (n < 10 ? '0' : '') + n; }

  function kunciHari(tanggal) {
    var d = new Date(tanggal.getTime() + WIB_MS);
    return d.getUTCFullYear() + '-' + dua(d.getUTCMonth() + 1) + '-' + dua(d.getUTCDate());
  }

  function keUTC(kunci) {
    var p = kunci.split('-');
    return Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }

  // Selisih hari dari a ke b (b - a). Aman dari perubahan jam musim panas.
  function selisihHari(a, b) {
    return Math.round((keUTC(b) - keUTC(a)) / SATU_HARI);
  }

  function geserKunciHari(kunci, n) {
    var d = new Date(keUTC(kunci) + n * SATU_HARI);
    return d.getUTCFullYear() + '-' + dua(d.getUTCMonth() + 1) + '-' + dua(d.getUTCDate());
  }

  // ---------- State ----------

  function stateAwal() {
    return {
      versi: VERSI,
      koin: 0,
      koinDipakai: 0,                             // total koin yang sudah dibelanjakan
      terbuka: {},                                // id materi bonus -> waktu dibuka (ISO)
      totalBenar: 0,
      totalJawab: 0,
      beruntun: 0,
      beruntunTerbaik: 0,
      streak: { hari: 0, terakhir: null, terbaik: 0 },
      badge: {},                                  // id badge -> waktu didapat (ISO)
      level: { selesai: {}, total: null, jumlahSelesai: 0, tigaBintang: 0, semuaSelesai: false },
      topik: {},                                  // nama topik -> { benar, salah }
      riwayat: [],                                // { w: waktu ms, t: topik, b: 1 benar / 0 salah }
      minigame: { main: 0, skorTerbaik: 0 }
    };
  }

  function angka(x) { return typeof x === 'number' && isFinite(x) && x >= 0; }
  function objek(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  var POLA_HARI = /^\d{4}-\d{2}-\d{2}$/;

  // Data lama/rusak tetap dibaca seaman mungkin; field yang aneh diganti nilai awal.
  function rapikan(data) {
    var s = stateAwal();
    if (!objek(data)) return s;
    ['koin', 'koinDipakai', 'totalBenar', 'totalJawab', 'beruntun', 'beruntunTerbaik'].forEach(function (k) {
      if (angka(data[k])) s[k] = Math.floor(data[k]);
    });
    if (objek(data.terbuka)) {
      Object.keys(data.terbuka).slice(0, 200).forEach(function (id) {
        if (id.length <= 60 && typeof data.terbuka[id] === 'string') s.terbuka[id] = data.terbuka[id];
      });
    }
    if (objek(data.streak)) {
      if (angka(data.streak.hari)) s.streak.hari = Math.floor(data.streak.hari);
      if (angka(data.streak.terbaik)) s.streak.terbaik = Math.floor(data.streak.terbaik);
      if (typeof data.streak.terakhir === 'string' && POLA_HARI.test(data.streak.terakhir)) s.streak.terakhir = data.streak.terakhir;
    }
    if (objek(data.badge)) {
      BADGES.forEach(function (b) {
        if (typeof data.badge[b.id] === 'string') s.badge[b.id] = data.badge[b.id];
      });
    }
    if (objek(data.level)) {
      if (objek(data.level.selesai)) {
        Object.keys(data.level.selesai).forEach(function (id) {
          var v = data.level.selesai[id];
          if (angka(v)) s.level.selesai[id] = Math.min(3, Math.floor(v));
        });
      }
      if (angka(data.level.total) && data.level.total > 0) s.level.total = Math.floor(data.level.total);
      if (angka(data.level.jumlahSelesai)) s.level.jumlahSelesai = Math.floor(data.level.jumlahSelesai);
      if (angka(data.level.tigaBintang)) s.level.tigaBintang = Math.floor(data.level.tigaBintang);
      s.level.semuaSelesai = data.level.semuaSelesai === true;
    }
    if (objek(data.topik)) {
      Object.keys(data.topik).forEach(function (t) {
        var v = data.topik[t];
        if (objek(v) && angka(v.benar) && angka(v.salah)) s.topik[t] = { benar: Math.floor(v.benar), salah: Math.floor(v.salah) };
      });
    }
    if (Array.isArray(data.riwayat)) {
      s.riwayat = data.riwayat.filter(function (r) {
        return objek(r) && angka(r.w) && typeof r.t === 'string' && (r.b === 0 || r.b === 1);
      }).slice(-ATURAN.maksRiwayat);
    }
    if (objek(data.minigame)) {
      if (angka(data.minigame.main)) s.minigame.main = Math.floor(data.minigame.main);
      if (angka(data.minigame.skorTerbaik)) s.minigame.skorTerbaik = Math.floor(data.minigame.skorTerbaik);
    }
    return s;
  }

  // ---------- Aturan streak ----------

  // Satu hari dihitung "main" kalau anak menjawab minimal satu soal (atau main mini-game).
  function catatHariMain(s, hariIni) {
    var st = s.streak;
    if (st.terakhir === hariIni) return;
    if (st.terakhir) {
      var beda = selisihHari(st.terakhir, hariIni);
      if (beda < 0) return;                 // jam perangkat mundur: jangan rusak streak
      st.hari = beda === 1 ? st.hari + 1 : 1;
    } else {
      st.hari = 1;
    }
    st.terakhir = hariIni;
    if (st.hari > st.terbaik) st.terbaik = st.hari;
  }

  // Streak yang ditampilkan: masih hidup kalau terakhir main hari ini atau kemarin.
  function streakAktif(s, hariIni) {
    if (!s.streak.terakhir) return 0;
    var beda = selisihHari(s.streak.terakhir, hariIni);
    return beda <= 1 ? s.streak.hari : 0;
  }

  // ---------- Aturan badge ----------

  function semuaLevelSelesai(s) {
    if (s.level.semuaSelesai) return true;
    return !!s.level.total && Object.keys(s.level.selesai).length >= s.level.total;
  }

  var SYARAT_BADGE = {
    'pertama-benar': function (s) { return s.totalBenar >= 1; },
    'lima-beruntun': function (s) { return s.beruntunTerbaik >= 5; },
    'streak-3-hari': function (s) { return s.streak.terbaik >= 3; },
    'tiga-bintang': function (s) { return s.level.tigaBintang >= 1; },
    'semua-level': semuaLevelSelesai
  };

  function cariBadge(id) {
    for (var i = 0; i < BADGES.length; i++) if (BADGES[i].id === id) return BADGES[i];
    return null;
  }

  // Mengembalikan daftar badge yang BARU didapat (badge tidak pernah diberikan dua kali).
  function periksaBadge(s, waktu) {
    var baru = [];
    BADGES.forEach(function (b) {
      if (!s.badge[b.id] && SYARAT_BADGE[b.id](s)) {
        s.badge[b.id] = waktu.toISOString();
        baru.push(salin(b));
      }
    });
    return baru;
  }

  // ---------- Ringkasan untuk halaman orang tua ----------

  function ringkasTopik(s) {
    return Object.keys(s.topik).map(function (nama) {
      var st = s.topik[nama];
      var total = st.benar + st.salah;
      var terakhir = s.riwayat.filter(function (r) { return r.t === nama; }).slice(-ATURAN.jendelaTopik);
      var akurasi = total ? st.benar / total : 0;
      var akurasiTerbaru = terakhir.length
        ? terakhir.reduce(function (n, r) { return n + r.b; }, 0) / terakhir.length
        : akurasi;
      var status = 'berlatih';
      if (total < ATURAN.minJawabUntukNilai) status = 'baru-mulai';
      else if (akurasiTerbaru >= ATURAN.akurasiDikuasai) status = 'dikuasai';
      else if (akurasiTerbaru < ATURAN.akurasiSeringSalah) status = 'sering-salah';
      return {
        topik: nama, benar: st.benar, salah: st.salah, total: total,
        akurasi: akurasi, akurasiTerbaru: akurasiTerbaru, status: status
      };
    }).sort(function (a, b) { return b.total - a.total; });
  }

  function salin(x) { return JSON.parse(JSON.stringify(x)); }

  function bulat(x, min, maks) {
    var n = Math.round(Number(x));
    if (!isFinite(n)) n = min;
    return Math.max(min, Math.min(maks, n));
  }

  // "true", 1, true dianggap benar. Selain itu salah.
  function keBoolean(x) { return x === true || x === 1 || x === 'true'; }

  // ---------- Pembuat objek Rewards ----------
  // opsi.storage  : objek mirip localStorage (getItem/setItem). Boleh null (data hanya di memori).
  // opsi.sekarang : fungsi yang mengembalikan Date (dipakai test untuk mengatur waktu).

  function buatRewards(opsi) {
    opsi = opsi || {};
    var storage = opsi.storage || null;
    var sekarang = opsi.sekarang || function () { return new Date(); };
    var pendengar = [];
    var s = muat();

    function muat() {
      var mentah = null;
      try { mentah = storage ? storage.getItem(KUNCI) : null; } catch (e) { mentah = null; }
      if (!mentah) return stateAwal();
      try { return rapikan(JSON.parse(mentah)); } catch (e) { return stateAwal(); }
    }

    function simpan() {
      if (!storage) return;
      try { storage.setItem(KUNCI, JSON.stringify(s)); } catch (e) { /* penyimpanan penuh/diblokir: tetap jalan di memori */ }
    }

    function kabari(peristiwa) {
      if (!pendengar.length) return;
      var state = getState();
      pendengar.slice().forEach(function (fn) {
        try { fn(state, peristiwa); } catch (e) { if (typeof console !== 'undefined') console.error(e); }
      });
    }

    function getState() {
      var c = salin(s);
      var hariIni = kunciHari(sekarang());
      c.streakAktif = streakAktif(s, hariIni);
      c.mainHariIni = s.streak.terakhir === hariIni;   // false: api belum dinyalakan hari ini
      c.daftarBadge = BADGES.map(function (b) {
        var x = salin(b);
        x.didapat = !!s.badge[b.id];
        x.tanggal = s.badge[b.id] || null;
        return x;
      });
      c.ringkasanTopik = ringkasTopik(s);
      return c;
    }

    function onAnswer(benar, topik) {
      var waktu = sekarang();
      benar = keBoolean(benar);
      topik = (topik === undefined || topik === null || topik === '') ? 'lainnya' : String(topik).slice(0, 60);

      var terakhirSebelum = s.streak.terakhir;
      catatHariMain(s, kunciHari(waktu));
      var hariBaru = s.streak.terakhir !== terakhirSebelum;   // jawaban pertama hari ini
      s.totalJawab += 1;
      var st = s.topik[topik] || (s.topik[topik] = { benar: 0, salah: 0 });
      var koin = 0;
      if (benar) {
        s.totalBenar += 1;
        st.benar += 1;
        s.beruntun += 1;
        koin += ATURAN.koinPerBenar;
        if (s.beruntun % 5 === 0) koin += ATURAN.bonusBeruntun;
      } else {
        st.salah += 1;
        s.beruntun = 0;
      }
      if (s.beruntun > s.beruntunTerbaik) s.beruntunTerbaik = s.beruntun;
      s.koin += koin;
      s.riwayat.push({ w: waktu.getTime(), t: topik, b: benar ? 1 : 0 });
      if (s.riwayat.length > ATURAN.maksRiwayat) s.riwayat = s.riwayat.slice(-ATURAN.maksRiwayat);

      var badgeBaru = periksaBadge(s, waktu);
      simpan();
      kabari({ jenis: 'jawab', benar: benar, topik: topik, koin: koin, badgeBaru: badgeBaru,
        hariBaru: hariBaru, streak: s.streak.hari });
      return { koin: koin, badgeBaru: badgeBaru, hariBaru: hariBaru, streak: s.streak.hari };
    }

    function onLevelComplete(bintang, info) {
      var waktu = sekarang();
      var n = bulat(bintang, 0, 3);
      info = objek(info) ? info : {};
      if (angka(info.totalLevel) && info.totalLevel > 0) s.level.total = Math.floor(info.totalLevel);
      var levelId = (info.levelId === undefined || info.levelId === null) ? null : String(info.levelId);
      if (levelId && n >= 1) s.level.selesai[levelId] = Math.max(s.level.selesai[levelId] || 0, n);
      if (info.semuaSelesai === true) s.level.semuaSelesai = true;
      s.level.jumlahSelesai += 1;
      if (n === 3) s.level.tigaBintang += 1;

      var koin = n * ATURAN.koinPerBintang;
      s.koin += koin;
      var badgeBaru = periksaBadge(s, waktu);
      simpan();
      kabari({ jenis: 'level', bintang: n, levelId: levelId, koin: koin, badgeBaru: badgeBaru });
      return { koin: koin, badgeBaru: badgeBaru };
    }

    function setTotalLevel(total) {
      if (!angka(total) || total < 1) return;
      s.level.total = Math.floor(total);
      var badgeBaru = periksaBadge(s, sekarang());
      simpan();
      kabari({ jenis: 'level-total', badgeBaru: badgeBaru });
    }

    function recordMinigame(skor, topik) {
      var waktu = sekarang();
      var n = bulat(skor, 0, 1000000);
      var koin = Math.min(n, ATURAN.koinMinigameMaks);
      catatHariMain(s, kunciHari(waktu));
      s.minigame.main += 1;
      if (n > s.minigame.skorTerbaik) s.minigame.skorTerbaik = n;
      s.koin += koin;
      var badgeBaru = periksaBadge(s, waktu);
      simpan();
      kabari({ jenis: 'minigame', skor: n, topik: topik || null, koin: koin, badgeBaru: badgeBaru });
      return { koin: koin, badgeBaru: badgeBaru };
    }

    function addCoins(jumlah, alasan) {
      var n = bulat(jumlah, 0, 1000000);
      if (!n) return 0;
      s.koin += n;
      simpan();
      kabari({ jenis: 'koin', koin: n, alasan: alasan || null, badgeBaru: [] });
      return n;
    }

    // Bonus usaha: kuis dikerjakan sampai soal terakhir. Nilai benar/salah tidak dihitung.
    function onKuisSelesai(info) {
      info = objek(info) ? info : {};
      var total = bulat(info.total, 0, 100000), dijawab = bulat(info.dijawab, 0, 100000);
      var koin = (info.gameOver !== true && total >= ATURAN.minSoalBonus && dijawab >= total) ? ATURAN.bonusSelesaiKuis : 0;
      if (koin) {
        s.koin += koin;
        simpan();
        kabari({ jenis: 'bonus-kuis', koin: koin, badgeBaru: [] });
      }
      return { koin: koin };
    }

    // Koin untuk soal salah yang berhasil diperbaiki (sama dengan koin jawaban benar, jadi tidak ada untungnya salah dulu).
    function onPerbaikan(jumlahBenar) {
      var n = bulat(jumlahBenar, 0, 1000);
      var koin = n * ATURAN.koinPerBenar;
      if (koin) {
        s.koin += koin;
        simpan();
        kabari({ jenis: 'perbaiki', koin: koin, badgeBaru: [] });
      }
      return { koin: koin };
    }

    function sudahBuka(id) { return Object.prototype.hasOwnProperty.call(s.terbuka, String(id)); }

    // Beli materi bonus. Sekali dibuka tetap terbuka (membeli lagi tidak memotong koin).
    function buka(id, harga) {
      id = String(id === undefined || id === null ? '' : id).slice(0, 60);
      harga = bulat(harga, 0, 1000000);
      if (!id) return { ok: false, kurang: 0 };
      if (sudahBuka(id)) return { ok: true, sudah: true };
      if (s.koin < harga) return { ok: false, kurang: harga - s.koin };
      s.koin -= harga;
      s.koinDipakai += harga;
      s.terbuka[id] = sekarang().toISOString();
      simpan();
      kabari({ jenis: 'buka', id: id, harga: harga, badgeBaru: [] });
      return { ok: true, sudah: false };
    }

    function reset() {
      s = stateAwal();
      simpan();
      kabari({ jenis: 'reset', badgeBaru: [] });
    }

    // Dipanggil kalau tab lain mengubah data (event "storage").
    function muatUlang() {
      s = muat();
      kabari({ jenis: 'sinkron', badgeBaru: [] });
    }

    function subscribe(fn) {
      if (typeof fn !== 'function') return function () {};
      pendengar.push(fn);
      return function () {
        var i = pendengar.indexOf(fn);
        if (i >= 0) pendengar.splice(i, 1);
      };
    }

    // Khusus dev.html: memundurkan semua tanggal n hari, supaya streak bisa dites tanpa menunggu besok.
    function mundurHari(n) {
      n = bulat(n, 0, 3650);
      if (s.streak.terakhir) s.streak.terakhir = geserKunciHari(s.streak.terakhir, -n);
      s.riwayat.forEach(function (r) { r.w -= n * SATU_HARI; });
      simpan();
      kabari({ jenis: 'debug', badgeBaru: [] });
    }

    return {
      onAnswer: onAnswer,
      onLevelComplete: onLevelComplete,
      getState: getState,
      setTotalLevel: setTotalLevel,
      recordMinigame: recordMinigame,
      addCoins: addCoins,
      onKuisSelesai: onKuisSelesai,
      onPerbaikan: onPerbaikan,
      buka: buka,
      sudahBuka: sudahBuka,
      reset: reset,
      muatUlang: muatUlang,
      subscribe: subscribe,
      _debug: { mundurHari: mundurHari }
    };
  }

  var inti = {
    buatRewards: buatRewards,
    kunciHari: kunciHari,
    WIB_MS: WIB_MS,
    selisihHari: selisihHari,
    ATURAN: ATURAN,
    BADGES: BADGES,
    KUNCI: KUNCI
  };

  // Di Node (untuk node --test) cukup ekspor logikanya.
  if (typeof module !== 'undefined' && module.exports) module.exports = inti;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // =====================================================================
  // Bagian browser: objek window.Rewards, widget header, toast badge
  // =====================================================================

  // Folder aset dihitung dari lokasi file ini, jadi tetap benar walau server menyajikan static/ di /static/.
  var BASE_ASET = (function () {
    try {
      var skrip = document.currentScript;
      if (skrip && skrip.src) return new URL('aset/', skrip.src).href;
    } catch (e) { /* abaikan */ }
    return 'aset/';
  })();
  function aset(nama) { return BASE_ASET + nama; }

  var penyimpanan = (function () {
    if (window.GameStore) return window.GameStore.storage;   // per akun (lihat gamestore.js)
    try {
      var uji = '__rewards_uji__';
      window.localStorage.setItem(uji, '1');
      window.localStorage.removeItem(uji);
      return window.localStorage;
    } catch (e) {
      return null;
    }
  })();

  var Rewards = buatRewards({ storage: penyimpanan });
  Rewards.pengaturan = { suaraOtomatis: true, toastBadge: true };
  Rewards.ATURAN = ATURAN;
  Rewards.BADGES = BADGES;
  Rewards.aset = aset;
  Rewards.penyimpananAktif = !!penyimpanan;
  Rewards.mountWidget = mountWidget;
  Rewards.bukaPanelBadge = bukaPanelBadge;
  window.Rewards = Rewards;

  window.addEventListener('storage', function (e) {
    if (e.key === KUNCI || e.key === null) Rewards.muatUlang();
  });

  Rewards.subscribe(function (state, ev) {
    if (!ev) return;
    if (ev.jenis === 'jawab' && Rewards.pengaturan.suaraOtomatis && window.Sound) {
      if (ev.benar) window.Sound.benar(); else window.Sound.salah();
    }
    if (ev.badgeBaru && ev.badgeBaru.length && Rewards.pengaturan.toastBadge) {
      ev.badgeBaru.forEach(function (b, i) {
        setTimeout(function () { tampilkanToast(b); }, 450 + i * 2600);
      });
    }
  });

  var CSS = [
    '.rw-widget{display:inline-flex;flex-wrap:wrap;gap:8px;align-items:center;font-family:inherit}',
    '.rw-pill{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:4px 12px 4px 6px;border-radius:999px;',
    'background:#fff;border:2px solid rgba(0,0,0,.08);box-shadow:0 2px 0 rgba(0,0,0,.08);color:#3a3a3a;',
    'font:inherit;font-weight:800;font-size:1.05rem;line-height:1}',
    '.rw-pill img{width:28px;height:28px;display:block}',
    'button.rw-pill{cursor:pointer}',
    'button.rw-pill:focus-visible{outline:3px solid #2f80ed;outline-offset:2px}',
    '.rw-pill.rw-mati img{filter:grayscale(1);opacity:.45}',
    '.rw-pill.rw-mati{color:#999}',
    '.rw-pill.rw-belum img{filter:grayscale(.85);opacity:.6}',
    '.rw-satuan{font-weight:700;font-size:.8em;margin-left:-2px}',
    '.rw-pesan{font-size:.95rem;color:#5b5b6b;line-height:1.25;text-align:left;max-width:16em}',
    '.rw-widget.rw-besar{gap:12px}',
    '.rw-besar .rw-pill{min-height:52px;font-size:1.45rem;padding:6px 16px 6px 8px}',
    '.rw-besar .rw-pill img{width:40px;height:40px}',
    '.rw-nyala{animation:rw-nyala .9s ease}',
    '.rw-nyala img{animation:rw-api .9s ease}',
    '@keyframes rw-nyala{25%{transform:scale(1.3)}55%{transform:scale(.95)}100%{transform:scale(1)}}',
    '@keyframes rw-api{0%{filter:grayscale(1) brightness(1)}30%{filter:grayscale(0) brightness(1.5) drop-shadow(0 0 8px #ffb020)}100%{filter:none}}',
    '.rw-loncat{animation:rw-loncat .55s ease}',
    '@keyframes rw-loncat{30%{transform:scale(1.22)}60%{transform:scale(.96)}}',
    '.rw-toast{position:fixed;left:0;right:0;bottom:20px;margin:0 auto;z-index:10000;display:flex;align-items:center;gap:12px;',
    'width:max-content;max-width:min(420px,calc(100vw - 32px));padding:12px 18px 12px 12px;border-radius:20px;',
    'background:#fff;color:#333;box-shadow:0 10px 30px rgba(0,0,0,.25);border:3px solid #ffd23f;font-family:inherit;',
    'transform:translateY(160%);transition:transform .45s cubic-bezier(.2,1.4,.4,1)}',
    '.rw-toast.rw-tampil{transform:translateY(0)}',
    '.rw-toast img{width:56px;height:56px;flex:none}',
    '.rw-toast small{display:block;font-size:.85rem;color:#e07a00;font-weight:800;letter-spacing:.04em;text-transform:uppercase}',
    '.rw-toast strong{display:block;font-size:1.15rem}',
    '.rw-toast span{display:block;font-size:.9rem;color:#666}',
    '.rw-latar{position:fixed;inset:0;z-index:10001;background:rgba(20,20,40,.5);display:flex;align-items:center;',
    'justify-content:center;padding:16px;font-family:inherit}',
    '.rw-panel{background:#fff;color:#333;border-radius:24px;width:100%;max-width:440px;max-height:90vh;overflow:auto;',
    'padding:20px;box-shadow:0 20px 50px rgba(0,0,0,.3)}',
    '.rw-panel h2{margin:0 0 4px;font-size:1.4rem}',
    '.rw-panel p.rw-sub{margin:0 0 14px;color:#666}',
    '.rw-item{display:flex;gap:12px;align-items:center;padding:10px;border-radius:16px;margin-bottom:8px;background:#fff8e6}',
    '.rw-item img{width:56px;height:56px;flex:none}',
    '.rw-item.rw-terkunci{background:#f3f3f3}',
    '.rw-item.rw-terkunci img{filter:grayscale(1);opacity:.4}',
    '.rw-item b{display:block;font-size:1.05rem}',
    '.rw-item span{display:block;color:#666;font-size:.92rem}',
    '.rw-tutup{display:block;width:100%;min-height:52px;margin-top:8px;border:0;border-radius:16px;background:#2f80ed;',
    'color:#fff;font:inherit;font-size:1.1rem;font-weight:800;cursor:pointer}',
    '@media (prefers-reduced-motion:reduce){.rw-loncat,.rw-nyala,.rw-nyala img{animation:none}.rw-toast{transition:none}}'
  ].join('');

  function pasangGaya() {
    if (document.getElementById('rw-gaya')) return;
    var el = document.createElement('style');
    el.id = 'rw-gaya';
    el.textContent = CSS;
    document.head.appendChild(el);
  }

  function elemen(target) {
    return typeof target === 'string' ? document.querySelector(target) : target;
  }

  // opsi.isi   : bagian yang ditampilkan, misalnya ['streak'] (bawaan: koin, streak, badge)
  // opsi.label : tulis "hari" setelah angka streak
  // opsi.pesan : kalimat penyemangat di samping api ("Main hari ini supaya api tetap menyala!")
  // opsi.besar : ukuran besar (untuk layar menu)
  // Lewat HTML: <div data-rewards-widget="streak" data-rewards-opsi="label pesan besar"></div>
  function mountWidget(target, opsi) {
    var el = elemen(target);
    if (!el) return null;
    if (el._rwHapus) el._rwHapus();
    pasangGaya();
    opsi = opsi || {};
    var isi = opsi.isi || ['koin', 'streak', 'badge'];
    if (typeof isi === 'string') isi = isi.split(/[\s,]+/);
    var ada = function (nama) { return isi.indexOf(nama) >= 0; };
    el.classList.add('rw-widget');
    el.classList.toggle('rw-besar', !!opsi.besar);
    el.innerHTML =
      (ada('koin') ? '<span class="rw-pill rw-koin"><img src="' + aset('koin.svg') + '" alt=""><b data-rw="koin">0</b></span>' : '') +
      (ada('streak') ? '<span class="rw-pill rw-streak"><img src="' + aset('api.svg') + '" alt=""><b data-rw="streak">0</b>' +
        (opsi.label ? '<span class="rw-satuan">hari</span>' : '') + '</span>' +
        (opsi.pesan ? '<span class="rw-pesan" data-rw="pesan"></span>' : '') : '') +
      (ada('badge') ? '<button type="button" class="rw-pill rw-tombol-badge"><img src="' + aset('medali.svg') + '" alt="">' +
        '<b data-rw="badge">0/' + BADGES.length + '</b></button>' : '');

    var pilKoin = el.querySelector('.rw-koin');
    var pilStreak = el.querySelector('.rw-streak');
    var tombolBadge = el.querySelector('.rw-tombol-badge');
    var pesan = el.querySelector('[data-rw="pesan"]');
    var koinSebelum = null;
    var nyalaSebelum = null;

    function animasi(elm, kelas) {
      elm.classList.remove(kelas);
      void elm.offsetWidth; // ulang animasi
      elm.classList.add(kelas);
    }

    function perbarui(state) {
      if (pilKoin) {
        pilKoin.querySelector('[data-rw="koin"]').textContent = state.koin;
        pilKoin.setAttribute('aria-label', state.koin + ' koin');
        pilKoin.title = 'Koin';
        if (koinSebelum !== null && state.koin > koinSebelum) animasi(pilKoin, 'rw-loncat');
        koinSebelum = state.koin;
      }
      if (pilStreak) {
        var n = state.streakAktif;
        var nyala = n > 0 && state.mainHariIni;
        pilStreak.querySelector('[data-rw="streak"]').textContent = n;
        pilStreak.classList.toggle('rw-mati', n === 0);
        pilStreak.classList.toggle('rw-belum', n > 0 && !state.mainHariIni);
        var teks = n === 0 ? 'Belum ada streak. Main hari ini untuk menyalakan api!'
          : nyala ? 'Streak ' + n + ' hari berturut-turut. Kamu sudah main hari ini!'
          : 'Streak ' + n + ' hari. Main hari ini supaya api tetap menyala!';
        pilStreak.setAttribute('aria-label', teks);
        pilStreak.title = teks;
        if (pesan) {
          pesan.textContent = n === 0 ? 'Main hari ini untuk menyalakan api!'
            : nyala ? (n === 1 ? 'Api menyala! Main lagi besok ya.' : n + ' hari berturut-turut, hebat!')
            : 'Main hari ini supaya api tetap menyala!';
        }
        if (nyalaSebelum === false && nyala) animasi(pilStreak, 'rw-nyala');   // api baru dinyalakan hari ini
        nyalaSebelum = nyala;
      }
      if (tombolBadge) {
        var jumlahBadge = state.daftarBadge.filter(function (b) { return b.didapat; }).length;
        tombolBadge.querySelector('[data-rw="badge"]').textContent = jumlahBadge + '/' + BADGES.length;
        tombolBadge.setAttribute('aria-label', 'Lihat badge, sudah dapat ' + jumlahBadge + ' dari ' + BADGES.length);
      }
    }

    perbarui(Rewards.getState());
    var berhenti = Rewards.subscribe(perbarui);
    if (tombolBadge) tombolBadge.addEventListener('click', bukaPanelBadge);

    el._rwHapus = function () {
      berhenti();
      el.innerHTML = '';
      el.classList.remove('rw-widget', 'rw-besar');
      el._rwHapus = null;
    };
    return { hapus: el._rwHapus };
  }

  function teksTanggal(iso) {
    try {
      return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch (e) { return ''; }
  }

  function bukaPanelBadge() {
    pasangGaya();
    var state = Rewards.getState();
    var latar = document.createElement('div');
    latar.className = 'rw-latar';
    latar.setAttribute('role', 'dialog');
    latar.setAttribute('aria-modal', 'true');
    latar.setAttribute('aria-label', 'Koleksi badge');
    var isi = state.daftarBadge.map(function (b) {
      return '<div class="rw-item' + (b.didapat ? '' : ' rw-terkunci') + '">' +
        '<img src="' + aset(b.didapat ? b.ikon : 'gembok.svg') + '" alt="">' +
        '<div><b>' + b.nama + '</b><span>' + b.deskripsi + '</span>' +
        (b.didapat ? '<span>Didapat ' + teksTanggal(b.tanggal) + '</span>' : '') + '</div></div>';
    }).join('');
    var jumlah = state.daftarBadge.filter(function (b) { return b.didapat; }).length;
    latar.innerHTML = '<div class="rw-panel"><h2>Koleksi Badge</h2>' +
      '<p class="rw-sub">Sudah dapat ' + jumlah + ' dari ' + BADGES.length + '. Ayo kumpulkan semuanya!</p>' +
      isi + '<button type="button" class="rw-tutup">Tutup</button></div>';

    var fokusSebelum = document.activeElement;
    function tutup() {
      document.removeEventListener('keydown', tombolEsc);
      latar.remove();
      if (fokusSebelum && fokusSebelum.focus) fokusSebelum.focus();
    }
    function tombolEsc(e) { if (e.key === 'Escape') tutup(); }
    latar.addEventListener('click', function (e) { if (e.target === latar) tutup(); });
    latar.querySelector('.rw-tutup').addEventListener('click', tutup);
    document.addEventListener('keydown', tombolEsc);
    document.body.appendChild(latar);
    latar.querySelector('.rw-tutup').focus();
  }

  function tampilkanToast(badge) {
    pasangGaya();
    var t = document.createElement('div');
    t.className = 'rw-toast';
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    t.innerHTML = '<img src="' + aset(badge.ikon) + '" alt=""><div><small>Badge baru!</small><strong>' +
      badge.nama + '</strong><span>' + badge.deskripsi + '</span></div>';
    document.body.appendChild(t);
    if (window.Sound && window.Sound.badge) window.Sound.badge();
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { t.classList.add('rw-tampil'); });
    });
    setTimeout(function () {
      t.classList.remove('rw-tampil');
      setTimeout(function () { t.remove(); }, 600);
    }, 3200);
  }
  Rewards.tampilkanToast = tampilkanToast;

  function pasangOtomatis() {
    var semua = document.querySelectorAll('[data-rewards-widget]');
    for (var i = 0; i < semua.length; i++) {
      var isi = semua[i].getAttribute('data-rewards-widget');
      var opsi = ' ' + (semua[i].getAttribute('data-rewards-opsi') || '') + ' ';
      mountWidget(semua[i], {
        isi: isi ? isi : undefined,
        label: opsi.indexOf(' label ') >= 0,
        pesan: opsi.indexOf(' pesan ') >= 0,
        besar: opsi.indexOf(' besar ') >= 0
      });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pasangOtomatis);
  else pasangOtomatis();
})(typeof window !== 'undefined' ? window : globalThis);
