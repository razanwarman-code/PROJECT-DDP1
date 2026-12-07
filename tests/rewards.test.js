// Jalankan dari folder utama repo:  node --test
// Menguji logika streak, badge, dan koin di static/rewards.js (tanpa browser).
const test = require('node:test');
const assert = require('node:assert/strict');
const { buatRewards, selisihHari, kunciHari, ATURAN } = require('../static/rewards.js');
const wib = (y, m0, d, h = 0, mi = 0) => new Date(Date.UTC(y, m0, d, h, mi) - 7 * 3600000);   // jam dinding WIB (UTC+7), tidak tergantung zona waktu perangkat

function storageMemori(awal) {
  const data = Object.assign({}, awal);
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
    data,
  };
}

// Jam palsu supaya tanggal bisa diatur di test.
function jam(tahun, bulan, tanggal, jamKe = 10) {
  let t = wib(tahun, bulan - 1, tanggal, jamKe);
  return {
    sekarang: () => new Date(t.getTime()),
    ke(tahunB, bulanB, tanggalB, jamB = 10) { t = wib(tahunB, bulanB - 1, tanggalB, jamB); },
  };
}

function baru(opsi = {}) {
  const storage = opsi.storage || storageMemori();
  const waktu = opsi.waktu || jam(2026, 12, 1);
  return { r: buatRewards({ storage, sekarang: waktu.sekarang }), storage, waktu };
}

function idBadge(hasil) { return hasil.badgeBaru.map((b) => b.id); }

// ---------------- Tanggal ----------------

test('selisihHari menghitung antar bulan dan tahun', () => {
  assert.equal(selisihHari('2026-01-31', '2026-02-01'), 1);
  assert.equal(selisihHari('2026-12-31', '2027-01-01'), 1);
  assert.equal(selisihHari('2028-02-28', '2028-03-01'), 2); // tahun kabisat
  assert.equal(selisihHari('2026-03-10', '2026-03-10'), 0);
  assert.equal(selisihHari('2026-03-10', '2026-03-08'), -2);
});

test('kunciHari memakai tanggal WIB', () => {
  assert.equal(kunciHari(wib(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(kunciHari(wib(2026, 0, 6, 0, 1)), '2026-01-06');
});

// ---------------- Koin dan jawaban ----------------

test('state awal kosong', () => {
  const { r } = baru();
  const s = r.getState();
  assert.equal(s.koin, 0);
  assert.equal(s.streakAktif, 0);
  assert.equal(s.daftarBadge.length, 5);
  assert.ok(s.daftarBadge.every((b) => !b.didapat));
});

test('jawaban benar memberi koin, salah tidak', () => {
  const { r } = baru();
  assert.equal(r.onAnswer(true, 'penjumlahan').koin, ATURAN.koinPerBenar);
  assert.equal(r.onAnswer(false, 'penjumlahan').koin, 0);
  const s = r.getState();
  assert.equal(s.koin, ATURAN.koinPerBenar);
  assert.equal(s.totalJawab, 2);
  assert.equal(s.totalBenar, 1);
  assert.deepEqual(s.topik.penjumlahan, { benar: 1, salah: 1 });
});

test('nilai "false" (string) tidak dianggap benar', () => {
  const { r } = baru();
  r.onAnswer('false', 'x');
  r.onAnswer(0, 'x');
  assert.equal(r.getState().totalBenar, 0);
  r.onAnswer('true', 'x');
  assert.equal(r.getState().totalBenar, 1);
});

test('bonus koin tiap 5 benar berturut-turut', () => {
  const { r } = baru();
  let total = 0;
  for (let i = 0; i < 5; i++) total += r.onAnswer(true, 'a').koin;
  assert.equal(total, 5 * ATURAN.koinPerBenar + ATURAN.bonusBeruntun);
});

test('topik kosong dicatat sebagai "lainnya"', () => {
  const { r } = baru();
  r.onAnswer(true);
  assert.ok(r.getState().topik.lainnya);
});

// ---------------- Badge ----------------

test('badge pertama benar hanya diberikan sekali', () => {
  const { r } = baru();
  assert.deepEqual(idBadge(r.onAnswer(false, 'a')), []);
  assert.deepEqual(idBadge(r.onAnswer(true, 'a')), ['pertama-benar']);
  assert.deepEqual(idBadge(r.onAnswer(true, 'a')), []);
});

test('badge 5 beruntun: jawaban salah mengulang hitungan', () => {
  const { r } = baru();
  for (let i = 0; i < 4; i++) r.onAnswer(true, 'a');
  r.onAnswer(false, 'a');
  for (let i = 0; i < 4; i++) assert.ok(!idBadge(r.onAnswer(true, 'a')).includes('lima-beruntun'));
  assert.ok(idBadge(r.onAnswer(true, 'a')).includes('lima-beruntun'));
  assert.equal(r.getState().beruntunTerbaik, 5);
});

test('badge tiga bintang dan bintang dibatasi 0-3', () => {
  const { r } = baru();
  assert.equal(r.onLevelComplete(2).koin, 2 * ATURAN.koinPerBintang);
  assert.equal(r.onLevelComplete(99).koin, 3 * ATURAN.koinPerBintang);
  assert.ok(r.getState().badge['tiga-bintang']);
  assert.equal(r.onLevelComplete(-4).koin, 0);
  assert.equal(r.onLevelComplete('abc').koin, 0);
});

test('badge semua level butuh levelId berbeda sebanyak totalLevel', () => {
  const { r } = baru();
  r.onLevelComplete(1, { levelId: 'tambah-1', totalLevel: 2 });
  r.onLevelComplete(3, { levelId: 'tambah-1' }); // level yang sama tidak dihitung dua kali
  assert.ok(!r.getState().badge['semua-level']);
  r.onLevelComplete(0, { levelId: 'kurang-1' });  // 0 bintang belum dihitung selesai
  assert.ok(!r.getState().badge['semua-level']);
  assert.ok(idBadge(r.onLevelComplete(2, { levelId: 'kurang-1' })).includes('semua-level'));
  assert.equal(r.getState().level.selesai['tambah-1'], 3);
});

test('badge semua level lewat setTotalLevel atau semuaSelesai', () => {
  const a = baru().r;
  a.onLevelComplete(2, { levelId: 'x' });
  a.setTotalLevel(1);
  assert.ok(a.getState().badge['semua-level']);

  const b = baru().r;
  assert.ok(idBadge(b.onLevelComplete(1, { semuaSelesai: true })).includes('semua-level'));
});

test('onLevelComplete tanpa argumen kedua tetap jalan (kontrak asli)', () => {
  const { r } = baru();
  assert.doesNotThrow(() => r.onLevelComplete(3));
  assert.equal(r.getState().level.jumlahSelesai, 1);
});

// ---------------- Streak harian ----------------

test('streak naik tiap hari berturut-turut dan memberi badge di hari ke-3', () => {
  const waktu = jam(2026, 12, 1);
  const { r } = baru({ waktu });
  r.onAnswer(true, 'a');
  r.onAnswer(false, 'a'); // hari yang sama tidak menambah streak
  assert.equal(r.getState().streak.hari, 1);
  waktu.ke(2026, 12, 2);
  assert.ok(!idBadge(r.onAnswer(true, 'a')).includes('streak-3-hari'));
  waktu.ke(2026, 12, 3, 21);
  assert.ok(idBadge(r.onAnswer(false, 'a')).includes('streak-3-hari')); // jawaban salah tetap dihitung main
  assert.equal(r.getState().streak.hari, 3);
});

test('streak lewat tengah malam dan pergantian bulan', () => {
  const waktu = jam(2026, 1, 31, 23);
  const { r } = baru({ waktu });
  r.onAnswer(true, 'a');
  waktu.ke(2026, 2, 1, 0);
  r.onAnswer(true, 'a');
  assert.equal(r.getState().streak.hari, 2);
});

test('bolos sehari membuat streak mulai dari 1 lagi', () => {
  const waktu = jam(2026, 12, 1);
  const { r } = baru({ waktu });
  r.onAnswer(true, 'a');
  waktu.ke(2026, 12, 2);
  r.onAnswer(true, 'a');
  waktu.ke(2026, 12, 4);
  r.onAnswer(true, 'a');
  const s = r.getState();
  assert.equal(s.streak.hari, 1);
  assert.equal(s.streak.terbaik, 2);
  assert.ok(!s.badge['streak-3-hari']);
});

test('streakAktif jadi 0 kalau sudah lewat lebih dari sehari', () => {
  const waktu = jam(2026, 12, 1);
  const { r } = baru({ waktu });
  r.onAnswer(true, 'a');
  waktu.ke(2026, 12, 2);
  assert.equal(r.getState().streakAktif, 1); // kemarin main, hari ini belum: masih hidup
  waktu.ke(2026, 12, 3);
  assert.equal(r.getState().streakAktif, 0);
  assert.equal(r.getState().streak.terbaik, 1);
});

test('jam perangkat mundur tidak merusak streak', () => {
  const waktu = jam(2026, 12, 5);
  const { r } = baru({ waktu });
  r.onAnswer(true, 'a');
  waktu.ke(2026, 12, 3);
  r.onAnswer(true, 'a');
  assert.equal(r.getState().streak.hari, 1);
  assert.equal(r.getState().streak.terakhir, '2026-12-05');
});

test('mini-game ikut dihitung sebagai hari main', () => {
  const waktu = jam(2026, 12, 1);
  const { r } = baru({ waktu });
  r.recordMinigame(3, 'a');
  waktu.ke(2026, 12, 2);
  r.recordMinigame(1, 'a');
  assert.equal(r.getState().streak.hari, 2);
});

// ---------------- Penyimpanan ----------------

test('data bertahan setelah "refresh" (objek baru, storage sama)', () => {
  const storage = storageMemori();
  const waktu = jam(2026, 12, 1);
  const a = buatRewards({ storage, sekarang: waktu.sekarang });
  for (let i = 0; i < 5; i++) a.onAnswer(true, 'perkalian');
  a.onLevelComplete(3, { levelId: 'kali-1' });
  const b = buatRewards({ storage, sekarang: waktu.sekarang });
  assert.deepEqual(b.getState(), a.getState());
  assert.ok(JSON.parse(storage.data.rewards).badge['lima-beruntun']);
});

test('data rusak di localStorage tidak membuat error', () => {
  const r1 = buatRewards({ storage: storageMemori({ rewards: '{rusak' }) });
  assert.equal(r1.getState().koin, 0);
  const r2 = buatRewards({ storage: storageMemori({ rewards: JSON.stringify({ koin: -5, streak: 'x', riwayat: [1, 2], badge: { palsu: 'x' } }) }) });
  const s = r2.getState();
  assert.equal(s.koin, 0);
  assert.equal(s.streak.hari, 0);
  assert.deepEqual(s.riwayat, []);
  assert.equal(s.badge.palsu, undefined);
});

test('storage yang error (mode privat/penuh) tetap jalan di memori', () => {
  const rusak = { getItem() { throw new Error('diblokir'); }, setItem() { throw new Error('penuh'); } };
  const r = buatRewards({ storage: rusak });
  assert.doesNotThrow(() => r.onAnswer(true, 'a'));
  assert.equal(r.getState().koin, ATURAN.koinPerBenar);
});

test('riwayat dibatasi maksRiwayat', () => {
  const { r } = baru();
  for (let i = 0; i < ATURAN.maksRiwayat + 25; i++) r.onAnswer(i % 2 === 0, 'a');
  assert.equal(r.getState().riwayat.length, ATURAN.maksRiwayat);
  assert.equal(r.getState().totalJawab, ATURAN.maksRiwayat + 25);
});

test('reset menghapus semua data', () => {
  const { r, storage } = baru();
  r.onAnswer(true, 'a');
  r.reset();
  assert.equal(r.getState().koin, 0);
  assert.equal(JSON.parse(storage.data.rewards).totalJawab, 0);
});

// ---------------- Mini-game, ringkasan topik, subscribe ----------------

test('koin mini-game dibatasi dan skor terbaik disimpan', () => {
  const { r } = baru();
  assert.equal(r.recordMinigame(7, 'a').koin, 7);
  assert.equal(r.recordMinigame(500, 'a').koin, ATURAN.koinMinigameMaks);
  r.recordMinigame(2, 'a');
  const s = r.getState();
  assert.equal(s.minigame.main, 3);
  assert.equal(s.minigame.skorTerbaik, 500);
});

test('ringkasan topik: dikuasai, sering salah, baru mulai', () => {
  const { r } = baru();
  for (let i = 0; i < 10; i++) r.onAnswer(i !== 0, 'penjumlahan');    // 9/10
  for (let i = 0; i < 6; i++) r.onAnswer(i < 2, 'pecahan');           // 2/6
  for (let i = 0; i < 3; i++) r.onAnswer(true, 'perkalian');           // terlalu sedikit
  const peta = Object.fromEntries(r.getState().ringkasanTopik.map((t) => [t.topik, t.status]));
  assert.equal(peta.penjumlahan, 'dikuasai');
  assert.equal(peta.pecahan, 'sering-salah');
  assert.equal(peta.perkalian, 'baru-mulai');
});

test('ringkasan topik memakai 10 jawaban terakhir (anak yang membaik)', () => {
  const { r } = baru();
  for (let i = 0; i < 10; i++) r.onAnswer(false, 'pembagian');
  for (let i = 0; i < 10; i++) r.onAnswer(true, 'pembagian');
  const t = r.getState().ringkasanTopik[0];
  assert.equal(t.akurasi, 0.5);
  assert.equal(t.akurasiTerbaru, 1);
  assert.equal(t.status, 'dikuasai');
});

test('subscribe dipanggil tiap perubahan dan bisa dilepas', () => {
  const { r } = baru();
  const peristiwa = [];
  const lepas = r.subscribe((state, ev) => peristiwa.push([ev.jenis, state.koin]));
  r.onAnswer(true, 'a');
  r.onLevelComplete(1);
  lepas();
  r.onAnswer(true, 'a');
  assert.deepEqual(peristiwa.map((p) => p[0]), ['jawab', 'level']);
});

test('getState mengembalikan salinan (tidak bisa mengubah data asli)', () => {
  const { r } = baru();
  const s = r.getState();
  s.koin = 9999;
  s.badge['pertama-benar'] = 'curang';
  assert.equal(r.getState().koin, 0);
  assert.equal(r.getState().badge['pertama-benar'], undefined);
});

// ---------------- Api streak di layar (mainHariIni, hariBaru) ----------------

test('mainHariIni dan hariBaru untuk api streak', () => {
  const waktu = jam(2026, 12, 1);
  const { r } = baru({ waktu });
  assert.equal(r.getState().mainHariIni, false);
  const a = r.onAnswer(false, 'a');
  assert.equal(a.hariBaru, true);           // jawaban pertama hari ini (benar/salah sama saja)
  assert.equal(a.streak, 1);
  assert.equal(r.onAnswer(true, 'a').hariBaru, false);
  assert.equal(r.getState().mainHariIni, true);

  waktu.ke(2026, 12, 2);
  let s = r.getState();
  assert.equal(s.mainHariIni, false);       // besoknya: api abu-abu, angka masih 1
  assert.equal(s.streakAktif, 1);
  const b = r.onAnswer(true, 'a');
  assert.equal(b.hariBaru, true);
  assert.equal(b.streak, 2);
  assert.equal(r.getState().mainHariIni, true);
});

// ---------------------------------------------------------------- koin: buka materi bonus & bonus usaha
test('buka materi bonus: koin berkurang, terbuka permanen, membeli lagi gratis', () => {
  const { r } = baru();
  r.addCoins(70);
  const hasil = r.buka('perkalian-cepat', 30);
  assert.deepEqual(hasil, { ok: true, sudah: false });
  assert.equal(r.getState().koin, 40);
  assert.equal(r.getState().koinDipakai, 30);
  assert.equal(r.sudahBuka('perkalian-cepat'), true);
  assert.deepEqual(r.buka('perkalian-cepat', 30), { ok: true, sudah: true });   // tidak dipotong dua kali
  assert.equal(r.getState().koin, 40);
});

test('buka materi bonus: koin kurang -> ditolak dan koin tidak berubah', () => {
  const { r } = baru();
  r.addCoins(20);
  assert.deepEqual(r.buka('fpb-kpk', 100), { ok: false, kurang: 80 });
  assert.equal(r.getState().koin, 20);
  assert.equal(r.sudahBuka('fpb-kpk'), false);
  assert.deepEqual(r.buka('', 10), { ok: false, kurang: 0 });
});

test('materi yang sudah dibuka tersimpan setelah dimuat ulang', () => {
  const { r, storage, waktu } = baru();
  r.addCoins(60);
  r.buka('pola-bilangan', 60);
  const r2 = buatRewards({ storage, sekarang: waktu.sekarang });
  assert.equal(r2.sudahBuka('pola-bilangan'), true);
  assert.equal(r2.getState().koin, 0);
});

test('data terbuka yang rusak tidak membuat crash', () => {
  const storage = storageMemori({ rewards: JSON.stringify({ koin: 5, terbuka: { a: 1, ['x'.repeat(80)]: 'z', ok: '2026-01-01' } }) });
  const r = buatRewards({ storage });
  assert.equal(r.sudahBuka('a'), false);
  assert.equal(r.sudahBuka('ok'), true);
  assert.equal(r.getState().koin, 5);
});

test('bonus selesai kuis: hanya kalau dikerjakan sampai habis dan cukup panjang', () => {
  const { r } = baru();
  assert.equal(r.onKuisSelesai({ dijawab: 10, total: 10 }).koin, ATURAN.bonusSelesaiKuis);
  assert.equal(r.getState().koin, ATURAN.bonusSelesaiKuis);
  assert.equal(r.onKuisSelesai({ dijawab: 4, total: 10 }).koin, 0);                    // belum selesai
  assert.equal(r.onKuisSelesai({ dijawab: 10, total: 10, gameOver: true }).koin, 0);   // nyawa habis
  assert.equal(r.onKuisSelesai({ dijawab: 3, total: 3 }).koin, 0);                     // terlalu pendek
  assert.equal(r.onKuisSelesai(null).koin, 0);
});

test('koin perbaikan sama dengan koin jawaban benar (tidak menguntungkan salah dulu)', () => {
  const { r } = baru();
  assert.equal(r.onPerbaikan(3).koin, 3 * ATURAN.koinPerBenar);
  assert.equal(r.onPerbaikan(0).koin, 0);
  assert.equal(r.onPerbaikan(-5).koin, 0);
});
