// Jalankan dari folder utama repo:  node --test
// Menguji quest harian, quest streak, quest bulanan, dan kalender di static/quests.js (tanpa browser).
const test = require('node:test');
const assert = require('node:assert/strict');
const { buatRewards } = require('../static/rewards.js');
const { buatQuests, ATURAN, QUEST_STREAK, petaMilestone, formatHitungMundur } = require('../static/quests.js');
const wib = (y, m0, d, h = 0, mi = 0) => new Date(Date.UTC(y, m0, d, h, mi) - 7 * 3600000);   // jam dinding WIB (UTC+7), tidak tergantung zona waktu perangkat

function storageMemori() {
  const data = {};
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, data };
}
function baru(tgl = [2026, 12, 7], opsi = {}) {
  let t = wib(tgl[0], tgl[1] - 1, tgl[2], 10);
  const sekarang = () => new Date(t.getTime());
  const sr = opsi.storageR || storageMemori(), sq = opsi.storageQ || storageMemori();
  const r = buatRewards({ storage: sr, sekarang });
  const q = buatQuests({ storage: sq, sekarang, rewards: r, minigame: opsi.minigame });
  return { r, q, sr, sq, ke(y, m, d) { t = wib(y, m - 1, d, 10); } };
}
const jawab = (r, n, benar = true, topik = 'pecahan') => { for (let i = 0; i < n; i++) r.onAnswer(benar, topik); };
const cari = (q, id) => q.getState().harian.find((x) => x.id === id);

test('quest harian: 3 quest, selalu ada quest api, tetap sama untuk tanggal yang sama', () => {
  const a = baru(), b = baru();
  const ids = a.q.getState().harian.map((x) => x.id);
  assert.equal(ids.length, 3);
  assert.equal(ids[0], 'api');
  assert.equal(new Set(ids).size, 3);
  assert.deepEqual(ids, b.q.getState().harian.map((x) => x.id));
});

test('quest mini-game hanya muncul kalau mini-game terpasang', () => {
  for (let d = 1; d <= 28; d++) {
    const { q } = baru([2026, 12, d]);
    assert.ok(!q.getState().harian.some((x) => x.id === 'minigame1'));
  }
  let ada = false;
  for (let d = 1; d <= 28; d++) if (baru([2026, 12, d], { minigame: true }).q.getState().harian.some((x) => x.id === 'minigame1')) ada = true;
  assert.ok(ada);
});

test('jawaban pertama menyelesaikan quest api, progres jawab/benar bertambah', () => {
  const { r, q } = baru([2026, 12, 7]);
  assert.equal(cari(q, 'api').selesai, false);
  r.onAnswer(true, 'pecahan');
  assert.equal(cari(q, 'api').selesai, true);
  const harian = q.getState().harian;
  for (const d of harian) if (d.id === 'jawab10') assert.equal(d.progres, 1);
});

test('klaim: koin masuk ke rewards, poin bulan naik, tidak bisa diklaim dua kali', () => {
  const { r, q } = baru();
  assert.equal(q.klaim('api'), null);                    // belum selesai
  r.onAnswer(true, 'x');
  const koinSebelum = r.getState().koin;
  const hasil = q.klaim('api');
  assert.equal(hasil.koin, 3);
  assert.equal(r.getState().koin, koinSebelum + 3);
  assert.equal(q.getState().bulan.poin, 5);
  assert.equal(q.klaim('api'), null);
  assert.equal(r.getState().koin, koinSebelum + 3);
  assert.equal(cari(q, 'api').diklaim, true);
});

test('quest berturut-turut: salah mengulang hitungan, progres tidak turun', () => {
  // cari tanggal yang memuat quest beruntun5
  let tgl = null;
  for (let d = 1; d <= 28 && !tgl; d++) if (baru([2026, 12, d]).q.getState().harian.some((x) => x.id === 'beruntun5')) tgl = [2026, 12, d];
  assert.ok(tgl);
  const { r, q } = baru(tgl);
  jawab(r, 3); r.onAnswer(false, 'x'); jawab(r, 2);
  assert.equal(cari(q, 'beruntun5').progres, 3);
  assert.equal(cari(q, 'beruntun5').selesai, false);
  jawab(r, 3);
  assert.equal(cari(q, 'beruntun5').selesai, true);
});

test('quest 2 topik berbeda dan quest kuis', () => {
  let tgl = null;
  for (let d = 1; d <= 28 && !tgl; d++) { const x = baru([2026, 12, d]).q.getState().harian.map((y) => y.id); if (x.includes('topik2')) tgl = [2026, 12, d]; }
  const { r, q } = baru(tgl);
  jawab(r, 3, true, 'a');
  assert.equal(cari(q, 'topik2').progres, 1);
  r.onAnswer(true, 'b');
  assert.equal(cari(q, 'topik2').selesai, true);
  assert.deepEqual(q.onKuisSelesai({ dijawab: 0 }), []);   // kuis kosong tidak dihitung
});

test('quest harian diganti saat hari berganti dan progres kemarin tidak terbawa', () => {
  const t = baru([2026, 12, 7]);
  jawab(t.r, 4);
  assert.equal(cari(t.q, 'api').selesai, true);
  t.ke(2026, 12, 8);
  assert.equal(t.q.getState().hariIni, '2026-12-08');
  assert.equal(cari(t.q, 'api').selesai, false);
  assert.equal(cari(t.q, 'api').progres, 0);
});

test('poin bulanan: tercapai -> piala + koin sekali; bulan baru mulai dari nol', () => {
  const t = baru([2026, 12, 1]);
  let hari = 1;
  while (t.q.getState().bulan.poin < ATURAN.poinBulanan && hari <= 28) {
    t.ke(2026, 12, hari);
    jawab(t.r, 25);                                     // cukup untuk semua quest harian
    for (const d of t.q.getState().harian) t.q.klaim(d.id);
    hari++;
  }
  const b = t.q.getState().bulan;
  assert.equal(b.poin, ATURAN.poinBulanan);
  assert.equal(b.bisaDiklaim, true);
  const koin = t.r.getState().koin;
  assert.equal(t.q.klaimBulan().koin, ATURAN.hadiahBulanan);
  assert.equal(t.r.getState().koin, koin + ATURAN.hadiahBulanan);
  assert.equal(t.q.klaimBulan(), null);
  assert.deepEqual(t.q.getState().piala, ['Desember 2026']);
  t.ke(2027, 1, 2);
  assert.equal(t.q.getState().bulan.poin, 0);
  assert.equal(t.q.getState().bulan.bisaDiklaim, false);
});

test('quest streak: klaim sesuai streak terbaik, sekali saja', () => {
  const t = baru([2026, 12, 1]);
  for (let d = 1; d <= 3; d++) { t.ke(2026, 12, d); t.r.onAnswer(true, 'x'); }
  const s = t.q.getState().streak;
  assert.equal(s[0].selesai, true);
  assert.equal(s[1].selesai, false);
  assert.equal(t.q.klaimStreak(7), null);
  assert.equal(t.q.klaimStreak(3).koin, QUEST_STREAK[0].koin);
  assert.equal(t.q.klaimStreak(3), null);
  // streak putus tidak menghapus hak klaim yang sudah tercapai
  t.ke(2026, 12, 20);
  assert.equal(t.q.getState().streak[0].diklaim, true);
  assert.equal(t.q.getState().streakSekarang, 0);
});

test('kalender menandai hari main, Senin jadi kolom pertama, dan hari depan', () => {
  const t = baru([2026, 12, 7]);
  t.r.onAnswer(true, 'x');
  t.ke(2026, 12, 9); t.r.onAnswer(true, 'x');
  const k = t.q.kalender(2026, 11);
  assert.equal(k.nama, 'Desember 2026');
  assert.equal(k.kolomAwal, 1);                          // 1 Des 2026 = Selasa
  assert.equal(k.sel.length, 31);
  assert.deepEqual(k.sel.filter((c) => c.main).map((c) => c.tgl), [7, 9]);
  assert.equal(k.sel[8].hariIni, true);
  assert.equal(k.sel[9].depan, true);
  assert.equal(k.mainBulanIni, 2);
});

test('kalender memuat data lama dari rewards (impor pertama kali)', () => {
  const sr = storageMemori();
  let t = wib(2026, 11, 7, 10);
  const sekarang = () => new Date(t.getTime());
  const r = buatRewards({ storage: sr, sekarang });
  for (let d = 5; d <= 7; d++) { t = wib(2026, 11, d, 10); r.onAnswer(true, 'x'); }
  const q = buatQuests({ storage: storageMemori(), sekarang, rewards: r });   // quests baru dipasang setelah anak main
  assert.deepEqual(q.kalender(2026, 11).sel.filter((c) => c.main).map((c) => c.tgl), [5, 6, 7]);
});

test('data tersimpan dan dimuat ulang; data rusak tidak membuat crash', () => {
  const t = baru();
  jawab(t.r, 2);
  const q2 = buatQuests({ storage: t.sq, sekarang: () => wib(2026, 11, 7, 11), rewards: t.r });
  assert.equal(q2.getState().harian.find((x) => x.id === 'api').selesai, true);
  const rusak = storageMemori(); rusak.setItem('quests', '{{bukan json');
  assert.doesNotThrow(() => buatQuests({ storage: rusak, rewards: t.r }).getState());
  const aneh = storageMemori(); aneh.setItem('quests', JSON.stringify({ harian: { tanggal: 5, daftar: 'x' }, poin: { a: 'zz' }, hari: { bukan: 1 } }));
  assert.doesNotThrow(() => buatQuests({ storage: aneh, rewards: t.r }).getState());
});

test('adaHadiah menghitung hadiah yang belum diambil', () => {
  const { r, q } = baru();
  assert.equal(q.getState().adaHadiah, 0);
  r.onAnswer(true, 'x');
  assert.equal(q.getState().adaHadiah, 1);
  q.klaim('api');
  assert.equal(q.getState().adaHadiah, 0);
});

test('pendengar dikabari saat quest baru tuntas', () => {
  const { r, q } = baru();
  const kejadian = [];
  q.subscribe((_s, e) => kejadian.push(e));
  r.onAnswer(true, 'x');
  assert.deepEqual(kejadian[0].selesai, ['api']);
});

// ---------------- WIB: pergantian hari & acak harian ----------------

test('pergantian hari tepat pukul 00:00 WIB (17:00 UTC), bukan tengah malam zona perangkat', () => {
  let t = new Date(Date.UTC(2026, 11, 7, 16, 59));          // 23:59 WIB, 7 Des
  const sekarang = () => new Date(t.getTime());
  const r = buatRewards({ storage: storageMemori(), sekarang });
  const q = buatQuests({ storage: storageMemori(), sekarang, rewards: r });
  assert.equal(q.getState().hariIni, '2026-12-07');
  assert.equal(q.getState().sisaJam, 1);
  t = new Date(Date.UTC(2026, 11, 7, 17, 0));               // 00:00 WIB, 8 Des
  assert.equal(q.getState().hariIni, '2026-12-08');
  assert.equal(q.getState().sisaJam, 24);
});

test('quest harian diacak ulang tiap hari WIB (komposisinya berganti-ganti), tapi stabil dalam satu hari', () => {
  const himpunan = new Set();
  for (let d = 1; d <= 21; d++) {
    const a = baru([2026, 12, d]), b = baru([2026, 12, d]);
    const ids = a.q.getState().harian.map((x) => x.id);
    assert.deepEqual(ids, b.q.getState().harian.map((x) => x.id));       // hari yang sama -> sama
    himpunan.add(ids.slice(1).sort().join(','));
  }
  assert.ok(himpunan.size >= 6, `komposisi quest harus bervariasi antar hari, dapat ${himpunan.size}`);
});

test('quest hari ini tidak berubah walau dibuka dari zona waktu lain, dan kemarin tidak terbawa', () => {
  const t = baru([2026, 12, 7]);
  jawab(t.r, 10);
  const sebelum = t.q.getState().harian.map((x) => [x.id, x.progres]);
  const q2 = buatQuests({ storage: t.sq, sekarang: () => new Date(Date.UTC(2026, 11, 7, 3, 0)), rewards: t.r });   // 10:00 WIB
  assert.deepEqual(q2.getState().harian.map((x) => [x.id, x.progres]), sebelum);
  t.ke(2026, 12, 8);
  assert.ok(t.q.getState().harian.every((x) => x.progres === 0 || x.id === 'api' && x.progres === 0));
});

test('muatUlang: pindah akun mengganti seluruh progres quest (akun baru mulai dari 0)', () => {
  const sq = storageMemori();
  const sekarang = () => wib(2026, 11, 7, 10);
  const r = buatRewards({ storage: storageMemori(), sekarang });
  const q = buatQuests({ storage: sq, sekarang, rewards: r });
  jawab(r, 3);
  assert.equal(q.getState().harian.find((x) => x.id === 'api').selesai, true);
  delete sq.data.quests;                                // "akun lain": kunci belum ada
  q.muatUlang();
  assert.equal(q.getState().harian.find((x) => x.id === 'api').progres, 0);
});

test('hitung mundur: format jam:menit:detik', () => {
  assert.equal(formatHitungMundur((9 * 3600 + 21 * 60 + 22) * 1000), '9:21:22');
  assert.equal(formatHitungMundur(59 * 1000), '0:00:59');
  assert.equal(formatHitungMundur(23 * 3600000 + 59 * 60000 + 59999), '23:59:59');   // pecahan detik dibulatkan ke bawah
  assert.equal(formatHitungMundur(-5000), '0:00:00');
});

test('state memuat waktu pergantian quest (00:00 WIB berikutnya)', () => {
  const skrg = new Date(wib(2026, 11, 9, 14, 38).getTime() + 38000);   // 14:38:38 WIB
  const sekarang = () => skrg;
  const q = buatQuests({ storage: storageMemori(), sekarang, rewards: buatRewards({ storage: storageMemori(), sekarang }) });
  const st = q.getState();
  assert.equal(st.akhirHari, wib(2026, 11, 10, 0, 0).getTime());
  assert.equal(formatHitungMundur(st.akhirHari - skrg.getTime()), '9:21:22');
});

test('streak milestone: titik rata, garis terisi sesuai streak terbaik', () => {
  const targets = QUEST_STREAK.map((q) => q.target);   // 3, 7, 14, 30
  const p = petaMilestone(0, targets);
  assert.deepEqual(p.posisi.map((x) => Math.round(x * 100) / 100), [10, 36.67, 63.33, 90]);
  assert.equal(p.isi, 0);
  assert.equal(petaMilestone(1, targets).isi.toFixed(2), '3.33');                 // 1/3 dari pangkal ke titik 3
  assert.equal(petaMilestone(3, targets).isi, p.posisi[0]);                       // tepat di titik pertama
  assert.equal(petaMilestone(5, targets).isi.toFixed(2), '23.33');                // setengah jalan antara 3 dan 7
  assert.equal(petaMilestone(14, targets).isi.toFixed(2), '63.33');
  assert.equal(petaMilestone(30, targets).isi, 100);
  assert.equal(petaMilestone(99, targets).isi, 100);
});
