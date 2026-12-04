/*
 * sound.js — Efek suara, "bacakan soal", dan tombol mute
 * Pemilik: Orang 3 (branch feature/rewards-minigame)
 *
 * Jawaban benar/salah memakai file audio di aset/suara/ (benar.mp3 dan salah.mp3, sumbernya di aset/LISENSI.md).
 * Efek lain (koin, badge, menang, klik) dibuat langsung dengan Web Audio API, tanpa file.
 * Kalau file audio gagal dimuat, benar/salah otomatis memakai nada buatan sebagai cadangan.
 * Bacakan soal memakai speechSynthesis bawaan browser (gratis, suara Bahasa Indonesia kalau ada di perangkat).
 *
 * Cara pakai:
 *   Sound.benar()  Sound.salah()  Sound.koin()  Sound.badge()  Sound.menang()  Sound.klik()
 *   Sound.bacakan("{1/2} + {1/4} = ?")      -> dibaca "1 per 2 tambah 1 per 4 sama dengan berapa?"
 *   Sound.setMuted(true/false)  Sound.toggleMute()  Sound.isMuted()
 *   Sound.mountMuteButton(elemen)                    -> tombol 🔊/🔇
 *   Sound.mountReadButton(elemen, function () { return teksSoal; })
 *
 * Atau tanpa JavaScript, cukup taruh di HTML:
 *   <span data-sound-mute></span>
 *   <span data-sound-read="#soal"></span>   (dibaca dari atribut data-soal pada #soal kalau ada, kalau tidak dari teksnya)
 *
 * Status mute disimpan di localStorage dengan kunci "sound".
 */
(function (global) {
  'use strict';

  var KUNCI = 'sound';

  // Mengubah teks soal supaya enak dibacakan dalam Bahasa Indonesia.
  function ubahUntukDibaca(teks) {
    var t = String(teks === undefined || teks === null ? '' : teks);
    t = t.replace(/\{\s*([^/{}]+?)\s*\/\s*([^/{}]+?)\s*\}/g, ' $1 per $2 ');  // {1/2} -> 1 per 2
    t = t.replace(/\?(?=\s*per )/g, 'berapa');                           // {?/12} -> berapa per 12
    t = t.replace(/(\d)\s*\/\s*(?=\d)/g, '$1 per ');                      // 3/4 -> 3 per 4
    t = t.replace(/([\d)])\s*[×*]\s*(?=[\d(−-])/g, '$1 kali ');            // 3 × 4, (−2) × (−3)
    t = t.replace(/(\d)\s*[xX]\s*(?=\d)/g, '$1 kali ');                    // 3 x 4 (huruf x di 2x + 3 aman)
    t = t.replace(/([\d)])\s*÷\s*(?=[\d(−-])/g, '$1 dibagi ');             // 12 ÷ 3
    t = t.replace(/(\d)\s+:\s+(?=\d)/g, '$1 dibagi ');                     // 12 : 3 (pakai spasi, supaya jam 10:30 aman)
    t = t.replace(/([\dx)])\s+[−–-]\s*(?=[\d(x])/g, '$1 kurang ');         // 7 − 3, 2x − 5
    t = t.replace(/(\d)[−–-](?=\d)/g, '$1 kurang ');                        // 7-3
    t = t.replace(/[−-](?=\s*[\dx])/g, ' negatif ');                         // −5, −x
    t = t.replace(/≤/g, ' kurang dari atau sama dengan ');
    t = t.replace(/≥/g, ' lebih dari atau sama dengan ');
    t = t.replace(/</g, ' kurang dari ').replace(/>/g, ' lebih dari ');
    t = t.replace(/\+/g, ' tambah ');
    t = t.replace(/(_{2,}|\.{3,}|…|□|\[\s*\])/g, ' berapa ');           // titik-titik / kotak kosong
    t = t.replace(/=\s*\?/g, ' sama dengan berapa?');
    t = t.replace(/=/g, ' sama dengan ');
    t = t.replace(/[()]/g, ' ');
    t = t.replace(/\s+([?.,!])/g, '$1');
    t = t.replace(/\s+/g, ' ').trim();
    return t;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { ubahUntukDibaca: ubahUntukDibaca };
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // ---------------- Mute ----------------

  function bacaMute() {
    try {
      var d = JSON.parse(window.localStorage.getItem(KUNCI) || '{}');
      return !!(d && d.muted);
    } catch (e) { return false; }
  }

  var muted = bacaMute();
  var pendengar = [];

  function kabari() {
    pendengar.slice().forEach(function (fn) { try { fn(muted); } catch (e) { console.error(e); } });
  }

  function setMuted(nilai) {
    muted = !!nilai;
    try { window.localStorage.setItem(KUNCI, JSON.stringify({ muted: muted })); } catch (e) { /* abaikan */ }
    if (muted) berhentiBaca();
    kabari();
    return muted;
  }

  window.addEventListener('storage', function (e) {
    if (e.key === KUNCI) { muted = bacaMute(); kabari(); }
  });

  // ---------------- Efek (Web Audio) ----------------

  var ctx = null;

  // Folder aset dihitung dari lokasi sound.js, jadi tetap benar walau static/ disajikan di /static/.
  var BASE_ASET = (function () {
    try {
      var skrip = document.currentScript;
      if (skrip && skrip.src) return new URL('aset/', skrip.src).href;
    } catch (e) { /* abaikan */ }
    return 'aset/';
  })();

  // File audio untuk jawaban benar dan salah. Ganti di sini kalau filenya diganti.
  var BERKAS = {
    benar: { url: BASE_ASET + 'suara/benar.mp3', volume: 0.75 },
    salah: { url: BASE_ASET + 'suara/salah.mp3', volume: 0.85 }
  };
  var dataMentah = {};   // nama -> ArrayBuffer (diunduh saat halaman dibuka)
  var bufferSiap = {};   // nama -> AudioBuffer (siap diputar tanpa jeda)
  var elemenAudio = {};  // nama -> <audio> cadangan (misalnya saat halaman dibuka dari file://)
  var terakhirDiputar = { nama: null, cara: null };

  function konteks() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      try { ctx = new AC(); } catch (e) { return null; }
    }
    if (ctx.state === 'suspended' && ctx.resume) {
      var p = ctx.resume();
      if (p && p.catch) p.catch(function () {});
    }
    return ctx;
  }

  // HP (terutama iPhone) baru mengizinkan suara setelah layar disentuh sekali.
  function dekode(nama) {
    var c = ctx;
    if (!c || bufferSiap[nama] || !dataMentah[nama] || dataMentah[nama] === 'proses') return;
    var data = dataMentah[nama];
    dataMentah[nama] = 'proses';
    var selesai = function (buf) { bufferSiap[nama] = buf; };
    var gagal = function () { dataMentah[nama] = null; };   // pakai <audio> atau nada cadangan
    try {
      var p = c.decodeAudioData(data, selesai, gagal);      // bentuk callback supaya jalan di Safari lama
      if (p && p.catch) p.catch(gagal);
    } catch (e) { gagal(); }
  }

  function muatBerkas() {
    Object.keys(BERKAS).forEach(function (nama) {
      var url = BERKAS[nama].url;
      try {
        var el = new window.Audio();
        el.preload = 'auto';
        el.src = url;
        el.volume = BERKAS[nama].volume;
        elemenAudio[nama] = el;
      } catch (e) { /* browser tanpa <audio> */ }
      if (!window.fetch || location.protocol === 'file:') return;
      fetch(url).then(function (r) { return r.ok ? r.arrayBuffer() : null; }).then(function (ab) {
        if (!ab) return;
        dataMentah[nama] = ab;
        dekode(nama);
      }).catch(function () { /* tetap ada <audio> dan nada cadangan */ });
    });
  }
  muatBerkas();

  function bukaKunciAudio() {
    konteks();
    Object.keys(BERKAS).forEach(dekode);
    window.removeEventListener('pointerdown', bukaKunciAudio, true);
    window.removeEventListener('keydown', bukaKunciAudio, true);
  }
  window.addEventListener('pointerdown', bukaKunciAudio, true);
  window.addEventListener('keydown', bukaKunciAudio, true);

  function nada(frek, mulai, durasi, opsi) {
    var c = konteks();
    if (!c) return;
    opsi = opsi || {};
    var t0 = c.currentTime + mulai;
    var osc = c.createOscillator();
    var g = c.createGain();
    osc.type = opsi.tipe || 'sine';
    osc.frequency.setValueAtTime(frek, t0);
    if (opsi.ke) osc.frequency.exponentialRampToValueAtTime(opsi.ke, t0 + durasi);
    var vol = opsi.volume || 0.18;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + durasi);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + durasi + 0.05);
  }

  // [frekuensi Hz, mulai detik, durasi detik, opsi]
  var EFEK = {
    benar: [[523.25, 0, 0.12], [659.25, 0.1, 0.12], [783.99, 0.2, 0.26]],
    salah: [[392, 0, 0.2, { tipe: 'triangle', ke: 349.23, volume: 0.16 }], [329.63, 0.2, 0.3, { tipe: 'triangle', ke: 293.66, volume: 0.16 }]],
    koin: [[987.77, 0, 0.08, { tipe: 'square', volume: 0.06 }], [1318.51, 0.07, 0.2, { tipe: 'square', volume: 0.06 }]],
    badge: [[523.25, 0, 0.12], [659.25, 0.12, 0.12], [783.99, 0.24, 0.12], [1046.5, 0.36, 0.45, { tipe: 'triangle', volume: 0.2 }]],
    menang: [[392, 0, 0.14], [523.25, 0.14, 0.14], [659.25, 0.28, 0.14], [783.99, 0.42, 0.14], [1046.5, 0.56, 0.5, { tipe: 'triangle', volume: 0.2 }]],
    klik: [[660, 0, 0.05, { volume: 0.07 }]]
  };

  function putarNada(nama) {
    var daftar = EFEK[nama];
    if (!daftar) return false;
    try {
      daftar.forEach(function (n) { nada(n[0], n[1], n[2], n[3]); });
    } catch (e) { return false; }
    terakhirDiputar = { nama: nama, cara: 'nada' };
    return true;
  }

  function putarBerkas(nama) {
    var info = BERKAS[nama];
    var c = konteks();
    if (c && bufferSiap[nama]) {
      try {
        var sumber = c.createBufferSource();
        var g = c.createGain();
        sumber.buffer = bufferSiap[nama];
        g.gain.value = info.volume;
        sumber.connect(g);
        g.connect(c.destination);
        sumber.start(0);
        terakhirDiputar = { nama: nama, cara: 'berkas' };
        return true;
      } catch (e) { /* coba <audio> */ }
    }
    var el = elemenAudio[nama];
    if (!el) return false;
    try { el.pause(); el.currentTime = 0; } catch (e) { /* abaikan */ }
    var p = el.play();
    if (p && p.catch) p.catch(function () { putarNada(nama); });   // diblokir/gagal dimuat: pakai nada
    terakhirDiputar = { nama: nama, cara: 'audio' };
    return true;
  }

  var waktuTerakhir = {};
  function putar(nama) {
    if (muted) return false;
    // Cegah bunyi dobel kalau dua bagian kode memanggil suara yang sama bersamaan
    // (misalnya app.js memanggil Sound.benar() dan Rewards.onAnswer() juga memutarnya).
    var kini = Date.now();
    if (waktuTerakhir[nama] && kini - waktuTerakhir[nama] < 250) return true;
    waktuTerakhir[nama] = kini;
    if (BERKAS[nama] && putarBerkas(nama)) return true;
    return putarNada(nama);
  }

  // ---------------- Bacakan soal (speechSynthesis) ----------------

  var bisaBacakan = !!(window.speechSynthesis && window.SpeechSynthesisUtterance);
  var suaraIndonesia = null;

  function pilihSuara() {
    if (!bisaBacakan) return;
    var semua = window.speechSynthesis.getVoices() || [];
    suaraIndonesia = null;
    for (var i = 0; i < semua.length; i++) {
      if (/^id([-_]|$)/i.test(semua[i].lang) || /indones/i.test(semua[i].name)) { suaraIndonesia = semua[i]; break; }
    }
  }
  if (bisaBacakan) {
    pilihSuara();
    if (window.speechSynthesis.addEventListener) window.speechSynthesis.addEventListener('voiceschanged', pilihSuara);
    else window.speechSynthesis.onvoiceschanged = pilihSuara;
  }

  function berhentiBaca() {
    if (bisaBacakan) window.speechSynthesis.cancel();
  }

  function bacakan(teks, opsi) {
    if (!bisaBacakan || muted) return false;
    var kalimat = ubahUntukDibaca(teks);
    if (!kalimat) return false;
    opsi = opsi || {};
    var ss = window.speechSynthesis;
    var u = new window.SpeechSynthesisUtterance(kalimat);
    u.lang = 'id-ID';
    if (suaraIndonesia) u.voice = suaraIndonesia;
    u.rate = opsi.kecepatan || 0.9;
    u.pitch = 1.05;
    if (opsi.selesai) u.onend = opsi.selesai;
    if (ss.speaking || ss.pending) {
      ss.cancel();
      setTimeout(function () { ss.speak(u); }, 80); // Chrome kadang menelan kalimat kalau langsung speak setelah cancel
    } else {
      ss.speak(u);
    }
    return true;
  }

  // ---------------- Tombol siap pakai ----------------

  var CSS = [
    '.snd-tombol{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:48px;min-height:48px;',
    'padding:6px 14px;border-radius:999px;border:2px solid rgba(0,0,0,.08);background:#fff;color:#333;',
    'box-shadow:0 2px 0 rgba(0,0,0,.08);font:inherit;font-weight:800;font-size:1rem;cursor:pointer;line-height:1}',
    '.snd-tombol:focus-visible{outline:3px solid #2f80ed;outline-offset:2px}',
    '.snd-tombol .snd-ikon{font-size:1.35rem}',
    '.snd-tombol[disabled]{opacity:.45;cursor:not-allowed}',
    '.snd-tombol.snd-bicara{background:#fff3c4}'
  ].join('');

  function pasangGaya() {
    if (document.getElementById('snd-gaya')) return;
    var el = document.createElement('style');
    el.id = 'snd-gaya';
    el.textContent = CSS;
    document.head.appendChild(el);
  }

  function elemen(target) { return typeof target === 'string' ? document.querySelector(target) : target; }

  function mountMuteButton(target) {
    var wadah = elemen(target);
    if (!wadah) return null;
    pasangGaya();
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'snd-tombol snd-mute';
    function perbarui() {
      b.innerHTML = '<span class="snd-ikon" aria-hidden="true">' + (muted ? '🔇' : '🔊') + '</span>';
      b.setAttribute('aria-pressed', muted ? 'true' : 'false');
      b.setAttribute('aria-label', muted ? 'Suara mati. Ketuk untuk menyalakan' : 'Suara nyala. Ketuk untuk mematikan');
      b.title = muted ? 'Nyalakan suara' : 'Matikan suara';
    }
    b.addEventListener('click', function () {
      setMuted(!muted);
      if (!muted) putar('klik');
    });
    pendengar.push(perbarui);
    perbarui();
    wadah.appendChild(b);
    return b;
  }

  // sumber: fungsi yang mengembalikan teks, selector CSS, atau elemen.
  function ambilTeks(sumber) {
    if (typeof sumber === 'function') return sumber();
    var el = elemen(sumber);
    if (!el) return '';
    return el.getAttribute('data-soal') || el.textContent || '';
  }

  function mountReadButton(target, sumber, opsi) {
    var wadah = elemen(target);
    if (!wadah) return null;
    pasangGaya();
    opsi = opsi || {};
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'snd-tombol snd-baca';
    b.innerHTML = '<span class="snd-ikon" aria-hidden="true">🗣️</span>' + (opsi.tanpaLabel ? '' : '<span>Bacakan</span>');
    b.setAttribute('aria-label', 'Bacakan soal');
    function perbarui() {
      b.disabled = !bisaBacakan || muted;
      b.title = !bisaBacakan ? 'Browser ini belum bisa membacakan soal' : (muted ? 'Nyalakan suara dulu' : 'Bacakan soal');
    }
    b.addEventListener('click', function () {
      var ok = bacakan(ambilTeks(sumber), {
        selesai: function () { b.classList.remove('snd-bicara'); }
      });
      if (ok) b.classList.add('snd-bicara');
    });
    pendengar.push(perbarui);
    perbarui();
    wadah.appendChild(b);
    return b;
  }

  function pasangOtomatis() {
    var i;
    var mute = document.querySelectorAll('[data-sound-mute]');
    for (i = 0; i < mute.length; i++) if (!mute[i].firstChild) mountMuteButton(mute[i]);
    var baca = document.querySelectorAll('[data-sound-read]');
    for (i = 0; i < baca.length; i++) {
      if (!baca[i].firstChild) mountReadButton(baca[i], baca[i].getAttribute('data-sound-read'));
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pasangOtomatis);
  else pasangOtomatis();

  window.Sound = {
    benar: function () { return putar('benar'); },
    salah: function () { return putar('salah'); },
    koin: function () { return putar('koin'); },
    badge: function () { return putar('badge'); },
    menang: function () { return putar('menang'); },
    klik: function () { return putar('klik'); },
    berkas: { benar: BERKAS.benar.url, salah: BERKAS.salah.url },
    terakhirDiputar: function () { return { nama: terakhirDiputar.nama, cara: terakhirDiputar.cara }; },
    bacakan: bacakan,
    berhentiBaca: berhentiBaca,
    bisaBacakan: bisaBacakan,
    ubahUntukDibaca: ubahUntukDibaca,
    isMuted: function () { return muted; },
    setMuted: setMuted,
    toggleMute: function () { return setMuted(!muted); },
    onMuteChange: function (fn) {
      pendengar.push(fn);
      return function () { var i = pendengar.indexOf(fn); if (i >= 0) pendengar.splice(i, 1); };
    },
    mountMuteButton: mountMuteButton,
    mountReadButton: mountReadButton
  };
})(typeof window !== 'undefined' ? window : globalThis);
