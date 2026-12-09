/* GameStore: penyimpanan koin/streak/quest PER AKUN.
 *
 * rewards.js dan quests.js menyimpan datanya lewat objek ini (bukan langsung ke localStorage).
 *   - Guest      : kunci biasa ("rewards", "quests"), hanya di perangkat ini.
 *   - Akun login : kunci "rewards:u<id>" / "quests:u<id>", dan disalin ke server (/api/game) supaya ikut
 *                  ke perangkat lain. Akun baru otomatis mulai dari 0 karena kuncinya belum ada.
 *
 * Dipanggil dari app.js:  GameStore.pindah(idAkun | null)   saat login / logout / halaman dibuka.
 * Penyimpanan ini dipercaya apa adanya dari browser (belum ada pemeriksaan di server) -- sama seperti sebelumnya.
 */
(function (global) {
  'use strict';

  var KUNCI_PEMILIK = 'gs_pemilik';
  var KUNCI_DATA = ['rewards', 'quests'];
  var TUNDA_KIRIM = 1500;

  var ls = null;
  try { ls = global.localStorage; ls.getItem('__x'); } catch (e) { ls = null; }
  var mem = {};   // cadangan kalau localStorage diblokir

  function baca(k) { try { return ls ? ls.getItem(k) : (k in mem ? mem[k] : null); } catch (e) { return mem[k] || null; } }
  function tulis(k, v) { try { if (ls) ls.setItem(k, v); else mem[k] = v; } catch (e) { mem[k] = v; } }
  function hapus(k) { try { if (ls) ls.removeItem(k); else delete mem[k]; } catch (e) { delete mem[k]; } }

  // Pemilik terakhir diingat, supaya saat halaman dimuat ulang data akun yang benar langsung terbaca.
  var pemilik = baca(KUNCI_PEMILIK) || 'guest';
  if (!/^(guest|u\d+)$/.test(pemilik)) pemilik = 'guest';
  var sudahTarik = false;        // data server untuk pemilik ini sudah diambil -> baru boleh mengirim
  var timer = null;

  function kunci(k) { return pemilik === 'guest' ? k : k + ':' + pemilik; }

  function kirimSekarang(keepalive) {
    clearTimeout(timer); timer = null;
    if (pemilik === 'guest' || !sudahTarik || typeof fetch !== 'function') return Promise.resolve();
    var body = { akun: Number(pemilik.slice(1)) };   // server menolak kalau sesi sekarang bukan akun ini (mis. sudah ganti akun)
    KUNCI_DATA.forEach(function (k) { var v = baca(kunci(k)); if (v) body[k] = v; });
    return fetch('/api/game', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), keepalive: !!keepalive }).catch(function () { /* offline: terkirim pada simpanan berikutnya */ });
  }
  function jadwalKirim() {
    if (pemilik === 'guest' || !sudahTarik) return;
    clearTimeout(timer);
    timer = setTimeout(function () { kirimSekarang(false); }, TUNDA_KIRIM);
  }

  var penyimpanan = {
    getItem: function (k) { return baca(kunci(k)); },
    setItem: function (k, v) { tulis(kunci(k), v); jadwalKirim(); },
    removeItem: function (k) { hapus(kunci(k)); jadwalKirim(); }
  };

  function muatUlangSemua() {
    if (global.Rewards && global.Rewards.muatUlang) global.Rewards.muatUlang();   // dulu rewards (quest membacanya)
    if (global.Quests && global.Quests.muatUlang) global.Quests.muatUlang();
  }

  var versi = 0;   // mencegah balasan server lama menimpa pergantian akun yang lebih baru
  var GameStore = {
    storage: penyimpanan,
    get pemilik() { return pemilik; },

    // idAkun: angka id akun yang login, atau null untuk guest / belum login.
    pindah: function (idAkun) {
      var baru = idAkun ? 'u' + Number(idAkun) : 'guest';
      var ganti = baru !== pemilik;
      if (!ganti && (baru === 'guest' || sudahTarik)) return Promise.resolve();
      if (ganti) { kirimSekarang(false); pemilik = baru; tulis(KUNCI_PEMILIK, pemilik); sudahTarik = false; }
      var saya = ++versi;
      if (baru === 'guest') { muatUlangSemua(); return Promise.resolve(); }
      if (ganti) muatUlangSemua();   // tampilkan dulu data lokal akun ini (akun baru = kosong)
      return fetch('/api/game', { credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (saya !== versi) return;
          if (!j) return;                       // gagal/401: jangan kirim apa pun, pakai data lokal saja
          var d = j.data;
          if (d && typeof d === 'object') {     // server punya data akun ini: itu yang berlaku
            KUNCI_DATA.forEach(function (k) { if (typeof d[k] === 'string') tulis(kunci(k), d[k]); });
            muatUlangSemua();
          }
          sudahTarik = true;
          if (!d) kirimSekarang(false);         // pertama kali: simpan data lokal akun ini ke server
        })
        .catch(function () { /* offline: data lokal tetap dipakai */ });
    },
    kirimSekarang: kirimSekarang,

    // "Hapus data" (akun maupun Guest): kosongkan koin/streak/quest pemilik yang sedang aktif (lokal), tampilkan ulang, lalu
    // kirim keadaan kosong ke server supaya simpanan tertunda dari sebelum reset tidak menghidupkannya lagi.
    reset: function () {
      clearTimeout(timer); timer = null;
      KUNCI_DATA.forEach(function (k) { hapus(kunci(k)); });
      muatUlangSemua();
      return kirimSekarang(false);
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') kirimSekarang(true); });
    global.addEventListener('pagehide', function () { kirimSekarang(true); });
  }
  global.GameStore = GameStore;
})(typeof window !== 'undefined' ? window : globalThis);
