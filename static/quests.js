/*
 * quests.js — Quest harian, quest streak, quest bulanan, dan kalender streak
 *
 * Bergantung pada rewards.js (koin & streak). Tidak mengubah data rewards, hanya:
 *   - mendengarkan Rewards.subscribe (jawaban, mini-game) untuk menghitung progres quest
 *   - memberi koin lewat Rewards.addCoins saat hadiah diambil
 *
 * Yang perlu dipanggil dari app.js:
 *   Quests.onKuisSelesai({ dijawab: n })   di layar hasil (dihitung kalau n >= 1)
 *   Quests.subscribe(fn)                   fn(state, peristiwa); peristiwa.selesai = id quest yang baru tuntas
 *   Quests.render()                        menggambar layar #quest
 *
 * Data disimpan di localStorage kunci "quests" (hanya di perangkat anak).
 */
(function (global) {
  'use strict';

  var KUNCI = 'quests';
  var VERSI = 1;
  var SATU_HARI = 86400000;

  var ATURAN = {
    poinBulanan: 150,       // target poin per bulan
    hadiahBulanan: 50,      // koin untuk piala bulanan
    maksHari: 800,          // batas hari main yang disimpan
    jumlahHarian: 3         // 1 quest api + sisanya dari kolam
  };

  // metrik: api (main hari ini) | jawab | benar | beruntun | kuis | minigame | topik
  var QUEST_API = { id: 'api', judul: 'Nyalakan api streak hari ini', metrik: 'api', target: 1, koin: 3, poin: 5 };
  var KOLAM = [
    { id: 'jawab10', judul: 'Jawab 10 soal', metrik: 'jawab', target: 10, koin: 5, poin: 10 },
    { id: 'jawab20', judul: 'Jawab 20 soal', metrik: 'jawab', target: 20, koin: 8, poin: 10 },
    { id: 'benar7', judul: 'Dapat 7 jawaban benar', metrik: 'benar', target: 7, koin: 5, poin: 10 },
    { id: 'beruntun5', judul: '5 jawaban benar berturut-turut', metrik: 'beruntun', target: 5, koin: 6, poin: 10 },
    { id: 'kuis1', judul: 'Selesaikan 1 kuis', metrik: 'kuis', target: 1, koin: 5, poin: 10 },
    { id: 'topik2', judul: 'Latihan 2 topik berbeda', metrik: 'topik', target: 2, koin: 6, poin: 10 },
    { id: 'minigame1', judul: 'Main 1 mini-game', metrik: 'minigame', target: 1, koin: 5, poin: 10, butuhMinigame: true }
  ];

  var QUEST_STREAK = [
    { target: 3, koin: 5, judul: 'Streak 3 hari' },
    { target: 7, koin: 15, judul: 'Streak 7 hari' },
    { target: 14, koin: 30, judul: 'Streak 14 hari' },
    { target: 30, koin: 75, judul: 'Streak 30 hari' }
  ];

  var NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus',
    'September', 'Oktober', 'November', 'Desember'];

  // ---------- Streak Milestone ----------
  // Titik milestone dibagi rata di sepanjang garis (bukan sebanding dengan jumlah harinya), dengan sisa garis
  // di kiri titik pertama dan di kanan titik terakhir sebesar MS_UJUNG persen. isi = lebar garis yang sudah terisi (%).
  var MS_UJUNG = 10;
  function petaMilestone(terbaik, targets) {
    var n = targets.length;
    var langkah = n > 1 ? (100 - 2 * MS_UJUNG) / (n - 1) : 0;
    var posisi = targets.map(function (t, i) { return MS_UJUNG + i * langkah; });
    var isi;
    if (!n || terbaik <= 0) isi = 0;
    else if (terbaik <= targets[0]) isi = posisi[0] * terbaik / targets[0];     // dari pangkal garis ke titik pertama
    else if (terbaik >= targets[n - 1]) isi = 100;
    else {
      var i = 0;
      while (terbaik > targets[i + 1]) i++;
      isi = posisi[i] + (posisi[i + 1] - posisi[i]) * (terbaik - targets[i]) / (targets[i + 1] - targets[i]);
    }
    return { posisi: posisi, isi: isi };
  }

  // Hitung mundur: 33082000 ms -> "9:11:22" (jam tanpa nol di depan, menit & detik 2 digit)
  function formatHitungMundur(ms) {
    var d = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(d / 3600) + ':' + dua(Math.floor((d % 3600) / 60)) + ':' + dua(d % 60);
  }

  // ---------- Tanggal (patokan WIB = UTC+7, apa pun zona waktu perangkat) ----------
  // Quest harian berganti (diacak ulang) tiap pukul 00:00 WIB.
  var WIB_MS = 7 * 3600000;
  function dua(n) { return (n < 10 ? '0' : '') + n; }
  // Bagian tanggal WIB: { y, m0 (0-11), d }
  function wib(t) { var x = new Date(t.getTime() + WIB_MS); return { y: x.getUTCFullYear(), m0: x.getUTCMonth(), d: x.getUTCDate() }; }
  function kunciHari(t) { var w = wib(t); return w.y + '-' + dua(w.m0 + 1) + '-' + dua(w.d); }
  function kunciBulan(t) { var w = wib(t); return w.y + '-' + dua(w.m0 + 1); }
  function keUTC(k) { var p = k.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  function geser(k, n) {
    var d = new Date(keUTC(k) + n * SATU_HARI);
    return d.getUTCFullYear() + '-' + dua(d.getUTCMonth() + 1) + '-' + dua(d.getUTCDate());
  }
  function salin(x) { return JSON.parse(JSON.stringify(x)); }
  function objek(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  function bil(x, min, maks) {
    x = Number(x);
    if (!isFinite(x)) return min;
    return Math.min(maks, Math.max(min, Math.floor(x)));
  }

  // Acak yang selalu sama untuk tanggal yang sama (quest hari ini tidak berubah kalau halaman dimuat ulang)
  function benih(teks) {
    var h = 2166136261;
    for (var i = 0; i < teks.length; i++) { h ^= teks.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function acakBenih(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function stateAwal() {
    return {
      versi: VERSI,
      sudahImpor: false,
      hari: {},                                   // 'YYYY-MM-DD' -> 1 (hari anak bermain)
      harian: { tanggal: null, daftar: [], beruntun: 0, topik: [] },
      poin: {},                                   // 'YYYY-MM' -> poin quest
      bulanDiklaim: {},                           // 'YYYY-MM' -> true
      piala: [],                                  // bulan yang pialanya sudah diambil
      streakDiklaim: {}                           // '3' -> true
    };
  }

  function rapikan(d) {
    var s = stateAwal();
    if (!objek(d)) return s;
    s.sudahImpor = d.sudahImpor === true;
    if (objek(d.hari)) Object.keys(d.hari).forEach(function (k) { if (/^\d{4}-\d{2}-\d{2}$/.test(k)) s.hari[k] = 1; });
    if (objek(d.harian) && typeof d.harian.tanggal === 'string' && Array.isArray(d.harian.daftar)) {
      s.harian.tanggal = d.harian.tanggal;
      s.harian.beruntun = bil(d.harian.beruntun, 0, 100000);
      s.harian.topik = Array.isArray(d.harian.topik) ? d.harian.topik.slice(0, 50).map(String) : [];
      s.harian.daftar = d.harian.daftar.filter(objek).map(function (q) {
        return { id: String(q.id), progres: bil(q.progres, 0, 100000), diklaim: q.diklaim === true };
      });
    }
    if (objek(d.poin)) Object.keys(d.poin).forEach(function (k) { s.poin[k] = bil(d.poin[k], 0, 1000000); });
    if (objek(d.bulanDiklaim)) Object.keys(d.bulanDiklaim).forEach(function (k) { if (d.bulanDiklaim[k] === true) s.bulanDiklaim[k] = true; });
    if (Array.isArray(d.piala)) s.piala = d.piala.filter(function (x) { return typeof x === 'string'; }).slice(0, 120);
    if (objek(d.streakDiklaim)) Object.keys(d.streakDiklaim).forEach(function (k) { if (d.streakDiklaim[k] === true) s.streakDiklaim[k] = true; });
    return s;
  }

  function cariQuest(id) {
    if (id === QUEST_API.id) return QUEST_API;
    for (var i = 0; i < KOLAM.length; i++) if (KOLAM[i].id === id) return KOLAM[i];
    return null;
  }

  // =====================================================================
  // Inti (dites dengan node --test)
  // =====================================================================
  function buatQuests(opsi) {
    opsi = opsi || {};
    var storage = opsi.storage || null;
    var sekarang = opsi.sekarang || function () { return new Date(); };
    var rewards = opsi.rewards || null;
    var adaMinigame = opsi.minigame === true;
    var pendengar = [];
    var s = muat();
    impor();
    pastikanHari();

    function muat() {
      var mentah = null;
      try { mentah = storage ? storage.getItem(KUNCI) : null; } catch (e) { mentah = null; }
      if (!mentah) return stateAwal();
      try { return rapikan(JSON.parse(mentah)); } catch (e) { return stateAwal(); }
    }
    function simpan() {
      if (!storage) return;
      try { storage.setItem(KUNCI, JSON.stringify(s)); } catch (e) { /* penuh/diblokir: tetap jalan di memori */ }
    }
    function kabari(peristiwa) {
      var st = getState();
      pendengar.slice().forEach(function (fn) {
        try { fn(st, peristiwa || {}); } catch (e) { if (typeof console !== 'undefined') console.error(e); }
      });
    }

    // Isi kalender dari data rewards yang sudah ada (anak yang sudah main sebelum fitur ini ada).
    function impor() {
      if (s.sudahImpor || !rewards) return;
      var st = rewards.getState();
      (st.riwayat || []).forEach(function (r) { s.hari[kunciHari(new Date(r.w))] = 1; });
      if (st.streak && st.streak.terakhir && st.streak.hari > 0) {
        for (var i = 0; i < st.streak.hari; i++) s.hari[geser(st.streak.terakhir, -i)] = 1;
      }
      s.sudahImpor = true;
      simpan();
    }

    function buatHarian(tanggal) {
      var acak = acakBenih(benih(tanggal));
      var kolam = KOLAM.filter(function (q) { return !q.butuhMinigame || adaMinigame; });
      for (var i = kolam.length - 1; i > 0; i--) {
        var j = Math.floor(acak() * (i + 1));
        var t = kolam[i]; kolam[i] = kolam[j]; kolam[j] = t;
      }
      var ids = [QUEST_API.id].concat(kolam.slice(0, ATURAN.jumlahHarian - 1).map(function (q) { return q.id; }));
      return { tanggal: tanggal, beruntun: 0, topik: [],
        daftar: ids.map(function (id) { return { id: id, progres: 0, diklaim: false }; }) };
    }

    function pastikanHari() {
      var hariIni = kunciHari(sekarang());
      if (s.harian.tanggal !== hariIni) { s.harian = buatHarian(hariIni); simpan(); }
      return hariIni;
    }

    // Naikkan progres semua quest dengan metrik tertentu. mode 'tambah' atau 'maks'. Mengembalikan id yang baru tuntas.
    function naik(metrik, nilai, mode) {
      var tuntas = [];
      s.harian.daftar.forEach(function (q) {
        var def = cariQuest(q.id);
        if (!def || def.metrik !== metrik) return;
        var sebelum = q.progres >= def.target;
        q.progres = Math.min(def.target, mode === 'maks' ? Math.max(q.progres, nilai) : q.progres + nilai);
        if (!sebelum && q.progres >= def.target) tuntas.push(q.id);
      });
      return tuntas;
    }

    function tandaiHari(hariIni) {
      s.hari[hariIni] = 1;
      var keys = Object.keys(s.hari);
      if (keys.length > ATURAN.maksHari) {
        keys.sort().slice(0, keys.length - ATURAN.maksHari).forEach(function (k) { delete s.hari[k]; });
      }
      return naik('api', 1, 'maks');
    }

    // Dipanggil oleh Rewards.subscribe
    function onRewards(_state, p) {
      if (!p) return;
      if (p.jenis === 'jawab') {
        var hariIni = pastikanHari();
        var tuntas = tandaiHari(hariIni);
        tuntas = tuntas.concat(naik('jawab', 1, 'tambah'));
        if (p.benar) {
          tuntas = tuntas.concat(naik('benar', 1, 'tambah'));
          s.harian.beruntun += 1;
          tuntas = tuntas.concat(naik('beruntun', s.harian.beruntun, 'maks'));
        } else {
          s.harian.beruntun = 0;
        }
        if (p.topik && s.harian.topik.indexOf(p.topik) < 0 && s.harian.topik.length < 50) s.harian.topik.push(p.topik);
        tuntas = tuntas.concat(naik('topik', s.harian.topik.length, 'maks'));
        simpan();
        kabari({ jenis: 'jawab', selesai: tuntas });
      } else if (p.jenis === 'minigame') {
        var h2 = pastikanHari();
        var t2 = tandaiHari(h2).concat(naik('minigame', 1, 'tambah'));
        simpan();
        kabari({ jenis: 'minigame', selesai: t2 });
      }
    }
    if (rewards && rewards.subscribe) rewards.subscribe(onRewards);

    function onKuisSelesai(info) {
      info = objek(info) ? info : {};
      if (bil(info.dijawab, 0, 100000) < 1) return [];
      var hariIni = pastikanHari();
      var tuntas = tandaiHari(hariIni).concat(naik('kuis', 1, 'tambah'));
      simpan();
      kabari({ jenis: 'kuis', selesai: tuntas });
      return tuntas;
    }

    function beri(koin, alasan) {
      if (rewards && rewards.addCoins) rewards.addCoins(koin, alasan);
    }

    function klaim(id) {
      pastikanHari();
      var q = s.harian.daftar.filter(function (x) { return x.id === id; })[0];
      var def = cariQuest(id);
      if (!q || !def || q.diklaim || q.progres < def.target) return null;
      q.diklaim = true;
      var bulan = kunciBulan(sekarang());
      s.poin[bulan] = (s.poin[bulan] || 0) + def.poin;
      beri(def.koin, 'quest');
      simpan();
      kabari({ jenis: 'klaim', id: id });
      return { koin: def.koin, poin: def.poin };
    }

    function klaimBulan(bulan) {
      bulan = bulan || kunciBulan(sekarang());
      if (s.bulanDiklaim[bulan] || (s.poin[bulan] || 0) < ATURAN.poinBulanan) return null;
      s.bulanDiklaim[bulan] = true;
      if (s.piala.indexOf(bulan) < 0) s.piala.push(bulan);
      beri(ATURAN.hadiahBulanan, 'quest-bulanan');
      simpan();
      kabari({ jenis: 'klaim-bulan', bulan: bulan });
      return { koin: ATURAN.hadiahBulanan };
    }

    function terbaikStreak() {
      var st = rewards ? rewards.getState() : null;
      return st && st.streak ? st.streak.terbaik || 0 : 0;
    }

    function klaimStreak(target) {
      var def = QUEST_STREAK.filter(function (x) { return x.target === target; })[0];
      if (!def || s.streakDiklaim[String(target)] || terbaikStreak() < target) return null;
      s.streakDiklaim[String(target)] = true;
      beri(def.koin, 'quest-streak');
      simpan();
      kabari({ jenis: 'klaim-streak', target: target });
      return { koin: def.koin };
    }

    // Kalender satu bulan. bulan0 = 0..11. Minggu dimulai Senin.
    function kalender(tahun, bulan0) {
      var hariIni = kunciHari(sekarang());
      var awal = new Date(tahun, bulan0, 1);
      var jumlah = new Date(tahun, bulan0 + 1, 0).getDate();
      var sel = [];
      var mainBulanIni = 0;
      for (var t = 1; t <= jumlah; t++) {
        var k = tahun + '-' + dua(bulan0 + 1) + '-' + dua(t);
        var main = s.hari[k] === 1;
        if (main) mainBulanIni++;
        sel.push({ tgl: t, kunci: k, main: main, hariIni: k === hariIni, depan: k > hariIni });
      }
      return { tahun: tahun, bulan0: bulan0, nama: NAMA_BULAN[bulan0] + ' ' + tahun,
        kolomAwal: (awal.getDay() + 6) % 7, sel: sel, mainBulanIni: mainBulanIni };
    }

    function getState() {
      var skrg = sekarang();
      var hariIni = pastikanHari();
      var bulan = kunciBulan(skrg);
      var rs = rewards ? rewards.getState() : { streak: { hari: 0, terbaik: 0 }, streakAktif: false };
      var w = wib(skrg);
      var akhirBulan = new Date(Date.UTC(w.y, w.m0 + 1, 0)).getUTCDate();
      var akhirHari = new Date(Date.UTC(w.y, w.m0, w.d + 1) - WIB_MS);   // 00:00 WIB berikutnya
      var poin = Math.min(ATURAN.poinBulanan, s.poin[bulan] || 0);
      var harian = s.harian.daftar.map(function (q) {
        var def = cariQuest(q.id) || { judul: q.id, target: 1, koin: 0, poin: 0 };
        return { id: q.id, judul: def.judul, target: def.target, koin: def.koin, poin: def.poin,
          progres: Math.min(def.target, q.progres), selesai: q.progres >= def.target, diklaim: q.diklaim };
      });
      var terbaik = rs.streak ? rs.streak.terbaik || 0 : 0;
      var streak = QUEST_STREAK.map(function (d) {
        return { target: d.target, judul: d.judul, koin: d.koin, progres: Math.min(d.target, terbaik),
          selesai: terbaik >= d.target, diklaim: s.streakDiklaim[String(d.target)] === true };
      });
      var bisaBulan = poin >= ATURAN.poinBulanan && !s.bulanDiklaim[bulan];
      var adaHadiah = harian.filter(function (q) { return q.selesai && !q.diklaim; }).length +
        streak.filter(function (q) { return q.selesai && !q.diklaim; }).length + (bisaBulan ? 1 : 0);
      var kal = kalender(w.y, w.m0);
      return {
        hariIni: hariIni,
        harian: harian,
        sisaJam: Math.max(1, Math.ceil((akhirHari.getTime() - skrg.getTime()) / 3600000)),
        akhirHari: akhirHari.getTime(),     // kapan quest harian berganti (epoch ms), untuk hitung mundur
        bulan: { kunci: bulan, nama: NAMA_BULAN[w.m0], poin: poin, target: ATURAN.poinBulanan,
          hadiah: ATURAN.hadiahBulanan, sisaHari: akhirBulan - w.d + 1,
          diklaim: s.bulanDiklaim[bulan] === true, bisaDiklaim: bisaBulan },
        streak: streak,
        streakSekarang: rs.streakAktif ? rs.streak.hari : 0,
        streakTerbaik: terbaik,
        mainBulanIni: kal.mainBulanIni,
        piala: s.piala.slice().sort().reverse().map(function (k) {
          return NAMA_BULAN[+k.split('-')[1] - 1] + ' ' + k.split('-')[0];
        }),
        adaHadiah: adaHadiah
      };
    }

    function subscribe(fn) {
      if (typeof fn !== 'function') return function () {};
      pendengar.push(fn);
      return function () { var i = pendengar.indexOf(fn); if (i >= 0) pendengar.splice(i, 1); };
    }

    function reset() { s = stateAwal(); impor(); pastikanHari(); simpan(); kabari({ jenis: 'reset' }); }

    // Muat ulang dari penyimpanan (dipanggil saat pindah akun atau data akun datang dari server).
    function muatUlang() { s = muat(); impor(); pastikanHari(); kabari({ jenis: 'sinkron' }); }

    return { getState: getState, kalender: kalender, onKuisSelesai: onKuisSelesai, onRewards: onRewards,
      klaim: klaim, klaimBulan: klaimBulan, klaimStreak: klaimStreak, subscribe: subscribe, reset: reset, muatUlang: muatUlang };
  }

  var inti = { buatQuests: buatQuests, ATURAN: ATURAN, KOLAM: KOLAM, QUEST_API: QUEST_API,
    QUEST_STREAK: QUEST_STREAK, KUNCI: KUNCI, NAMA_BULAN: NAMA_BULAN, WIB_MS: WIB_MS, kunciHari: kunciHari,
    petaMilestone: petaMilestone, formatHitungMundur: formatHitungMundur };

  if (typeof module !== 'undefined' && module.exports) module.exports = inti;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // =====================================================================
  // Bagian browser: layar #quest
  // =====================================================================
  var storage = null;
  if (global.GameStore) storage = global.GameStore.storage;   // per akun (lihat gamestore.js)
  else { try { storage = global.localStorage; storage.getItem(KUNCI); } catch (e) { storage = null; } }

  var Q = buatQuests({ storage: storage, rewards: global.Rewards || null, minigame: !!global.MiniGame });
  var lihatTahun = null, lihatBulan = null;   // bulan yang tampil di kalender

  var PETI = '<svg viewBox="0 0 48 40" aria-hidden="true"><rect x="4" y="14" width="40" height="22" rx="4" fill="#b8651b" stroke="#5b2f0a" stroke-width="2.5"/>' +
    '<path d="M4 18a4 4 0 0 1 4-4h32a4 4 0 0 1 4 4v3H4z" fill="#e08a2c" stroke="#5b2f0a" stroke-width="2.5"/>' +
    '<rect x="20" y="17" width="8" height="10" rx="2" fill="#ffd23f" stroke="#5b2f0a" stroke-width="2"/></svg>';

  function $(id) { return document.getElementById(id); }
  function persen(a, b) { return Math.round((a / b) * 100); }
  function aset(n) { return 'assets/' + n; }

  function barisQuest(q, jenis, kunci) {
    var tombol;
    if (q.diklaim) tombol = '<span class="qs-cek" aria-label="Sudah diambil">✓</span>';
    else if (q.selesai) tombol = '<button type="button" class="qs-ambil" data-klaim="' + jenis + '" data-id="' + kunci + '">' + PETI + '<span>Ambil</span></button>';
    else tombol = '<span class="qs-peti" aria-hidden="true">' + PETI + '</span>';
    return '<li class="qs-row' + (q.diklaim ? ' done' : '') + '">' +
      '<div class="qs-main"><div class="qs-judul">' + q.judul + '</div>' +
      '<div class="qs-bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + q.target + '" aria-valuenow="' + q.progres + '">' +
      '<i style="width:' + persen(q.progres, q.target) + '%"></i><b>' + q.progres + ' / ' + q.target + '</b></div>' +
      '<div class="qs-hadiah"><img src="' + aset('koin.svg') + '" alt="" width="18" height="18"> +' + q.koin + ' koin' +
      (q.poin ? ' · +' + q.poin + ' poin' : '') + '</div></div>' + tombol + '</li>';
  }

  function gambarKalender() {
    var skrg = wib(new Date());
    if (lihatTahun === null) { lihatTahun = skrg.y; lihatBulan = skrg.m0; }
    var k = Q.kalender(lihatTahun, lihatBulan);
    var ini = lihatTahun === skrg.y && lihatBulan === skrg.m0;
    var h = '';
    ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].forEach(function (n) { h += '<span class="kal-h">' + n + '</span>'; });
    for (var i = 0; i < k.kolomAwal; i++) h += '<span class="kal-kosong"></span>';
    k.sel.forEach(function (c) {
      var kelas = 'kal-sel' + (c.main ? ' main' : '') + (c.hariIni ? ' ini' : '') + (c.depan ? ' depan' : '');
      h += '<span class="' + kelas + '" ' + (c.main ? 'aria-label="Tanggal ' + c.tgl + ': main"' : '') + '>' +
        (c.main ? '<img src="' + aset('api.svg') + '" alt="" width="26" height="26">' : '') + '<em>' + c.tgl + '</em></span>';
    });
    return '<div class="kal-head"><button type="button" class="kal-nav" data-bulan="-1" aria-label="Bulan sebelumnya">‹</button>' +
      '<strong>' + k.nama + '</strong>' +
      '<button type="button" class="kal-nav" data-bulan="1" aria-label="Bulan berikutnya"' + (ini ? ' disabled' : '') + '>›</button></div>' +
      '<div class="kal-grid">' + h + '</div>' +
      '<p class="kal-info">' + k.mainBulanIni + ' hari main di bulan ini</p>';
  }

  function render() {
    var el = $('quest-isi');
    if (!el) return;
    var st = Q.getState();
    var b = st.bulan;
    var html = '<div class="qs-kol">';

    // Quest bulanan
    html += '<section class="qs-bulan"><h2>Quest ' + b.nama + '</h2>' +
      '<p class="qs-sisa">⏱ ' + b.sisaHari + ' hari lagi</p>' +
      '<div class="qs-kotak"><div class="qs-judul">Kumpulkan ' + b.target + ' poin quest</div>' +
      '<div class="qs-bar"><i style="width:' + persen(b.poin, b.target) + '%"></i><b>' + b.poin + ' / ' + b.target + '</b></div>' +
      '<div class="qs-hadiah qs-terang"><img src="' + aset('medali.svg') + '" alt="" width="20" height="20"> Piala ' + b.nama + ' + ' + b.hadiah + ' koin</div>' +
      (b.bisaDiklaim ? '<button type="button" class="qs-ambil qs-besar" data-klaim="bulan">' + PETI + '<span>Ambil piala!</span></button>' : '') +
      (b.diklaim ? '<p class="qs-lunas">🏆 Piala bulan ini sudah kamu dapat!</p>' : '') +
      '</div></section>';

    // Quest harian
    html += '<section class="qs-blok"><div class="qs-judul-blok"><h2>Quest Harian</h2><span class="qs-sisa">⏱ <span id="qs-hitung" class="qs-hitung" data-akhir="' + st.akhirHari + '">' +
      formatHitungMundur(st.akhirHari - Date.now()) + '</span></span></div><ul class="qs-list">';
    st.harian.forEach(function (q) { html += barisQuest(q, 'harian', q.id); });
    html += '</ul></section>';

    // Streak milestone: garis dengan titik 3 / 7 / 14 / 30 hari
    var peta = petaMilestone(st.streakTerbaik, st.streak.map(function (q) { return q.target; }));
    html += '<section class="qs-blok"><div class="qs-judul-blok"><h2>Streak Milestone</h2>' +
      '<span class="qs-sisa"><img src="' + aset('api.svg') + '" alt="" width="18" height="18"> Terbaik ' + st.streakTerbaik + ' hari</span></div>' +
      '<div class="ms"><div class="ms-track"><i class="ms-fill" style="width:' + peta.isi.toFixed(2) + '%"></i></div>';
    st.streak.forEach(function (q, i) {
      var titik;
      if (q.diklaim) titik = '<span class="ms-node sudah" role="img" aria-label="Hadiah streak ' + q.target + ' hari sudah diambil">✓</span>';
      else if (q.selesai) titik = '<button type="button" class="ms-node siap" data-klaim="streak" data-id="' + q.target + '" aria-label="Ambil hadiah streak ' + q.target + ' hari, ' + q.koin + ' koin">' + PETI + '</button>';
      else titik = '<span class="ms-node" role="img" aria-label="Streak ' + q.target + ' hari belum tercapai"></span>';
      html += '<div class="ms-item' + (q.selesai ? ' capai' : '') + '" style="left:' + peta.posisi[i].toFixed(2) + '%">' + titik +
        '<b class="ms-hari">' + q.target + ' <small>hari</small></b>' +
        '<span class="ms-koin"><img src="' + aset('koin.svg') + '" alt="" width="16" height="16">+' + q.koin + '</span>' +
        (q.selesai && !q.diklaim ? '<span class="ms-ambil">Ambil!</span>' : '') + '</div>';
    });
    html += '</div></section>';

    html += '</div><div class="qs-kol">';

    // Kalender
    html += '<section class="qs-blok"><div class="qs-judul-blok"><h2>Kalender Streak</h2>' +
      '<span class="qs-sisa"><img src="' + aset('api.svg') + '" alt="" width="18" height="18"> ' + st.streakSekarang + ' hari</span></div>' +
      '<div class="kal">' + gambarKalender() + '</div></section>';

    if (st.piala.length) {
      html += '<section class="qs-blok"><h2>Koleksi Piala</h2><div class="qs-piala">' +
        st.piala.map(function (n) { return '<span><img src="' + aset('medali.svg') + '" alt="" width="34" height="34">' + n + '</span>'; }).join('') +
        '</div></section>';
    }
    el.innerHTML = html + '</div>';
  }

  function tandaiNav() {
    var n = Q.getState().adaHadiah;
    var tombol = document.querySelector('.nav-btn[data-go="quest"]');
    if (tombol) tombol.classList.toggle('ada-hadiah', n > 0);
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-klaim],[data-bulan]') : null;
    if (!t) return;
    if (t.hasAttribute('data-bulan')) {
      lihatBulan += Number(t.getAttribute('data-bulan'));
      if (lihatBulan < 0) { lihatBulan = 11; lihatTahun--; }
      if (lihatBulan > 11) { lihatBulan = 0; lihatTahun++; }
      render();
      return;
    }
    var jenis = t.getAttribute('data-klaim');
    var hasil = null;
    if (jenis === 'harian') hasil = Q.klaim(t.getAttribute('data-id'));
    else if (jenis === 'streak') hasil = Q.klaimStreak(Number(t.getAttribute('data-id')));
    else if (jenis === 'bulan') hasil = Q.klaimBulan();
    if (hasil) {
      if (global.Sound && global.Sound.benar) global.Sound.benar();
      if (typeof global.toast === 'function') global.toast('🎁 +' + hasil.koin + ' koin!');
    }
    render();
  });

  Q.subscribe(function () { tandaiNav(); if ($('quest') && !$('quest').classList.contains('hidden')) render(); });
  // Hitung mundur pergantian quest harian: jalan tiap detik selama layar Quest terbuka
  setInterval(function () {
    var el = $('qs-hitung'), layar = $('quest');
    if (!el || !layar || layar.classList.contains('hidden')) return;
    var sisa = Number(el.getAttribute('data-akhir')) - Date.now();
    if (sisa <= 0) { render(); return; }    // lewat tengah malam WIB: quest baru
    el.textContent = formatHitungMundur(sisa);
  }, 1000);

  function awal() { tandaiNav(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', awal); else awal();

  var publik = {
    render: render,
    getState: Q.getState,
    onKuisSelesai: Q.onKuisSelesai,
    subscribe: Q.subscribe,
    reset: Q.reset,
    muatUlang: Q.muatUlang,
    bukaBulanIni: function () { lihatTahun = null; lihatBulan = null; }
  };
  global.Quests = publik;
})(typeof window !== 'undefined' ? window : globalThis);
