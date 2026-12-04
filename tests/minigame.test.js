// Menguji bagian logika mini-game dan pengubah teks "bacakan soal" (tanpa browser).
const test = require('node:test');
const assert = require('node:assert/strict');
const mg = require('../static/minigame.js');
const { ubahUntukDibaca } = require('../static/sound.js');

// Angka acak yang bisa diulang supaya test tidak berubah-ubah.
function rngTetap(benih = 42) {
  let s = benih;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

// ---------------- Normalisasi respons API ----------------

test('normalisasiSoal menerima beberapa bentuk respons', () => {
  const a = mg.normalisasiSoal([{ id: 'q1', text: '2 + 3 = ?', answer: 5 }]);
  assert.deepEqual(a[0], { id: 'q1', teks: '2 + 3 = ?', pilihan: null, jawaban: '5', topik: null });

  const b = mg.normalisasiSoal({ questions: [{ id: 7, question: '{1/2} + {1/2} = ?', choices: ['1', '2', '{1/4}'] }] });
  assert.equal(b[0].teks, '{1/2} + {1/2} = ?');
  assert.deepEqual(b[0].pilihan, ['1', '2', '{1/4}']);
  assert.equal(b[0].jawaban, null);

  const c = mg.normalisasiSoal([{ id: 1, prompt: '3 x 3', options: [{ label: '6' }, { label: '9' }], answer_index: 1 }]);
  assert.equal(c[0].jawaban, '9');

  assert.deepEqual(mg.normalisasiSoal(null), []);
  assert.deepEqual(mg.normalisasiSoal([{ id: 1 }, null, 'x']), []); // tanpa teks soal dibuang
});

test('format asli server.py: {questions: [{id, type, prompt, options}]}', () => {
  const data = {
    topic: 'pertidaksamaan',
    questions: [
      { id: 'a1', type: 'choice', prompt: 'x + 8 ≤ 4', options: ['x ≥ −4', 'x < −4', 'x ≤ 4', 'x ≤ −4'] },
      { id: 'a2', type: 'input', prompt: 'Hitunglah: 3 + 4', placeholder: 'Jawabanmu' },
    ],
  };
  const soal = mg.normalisasiSoal(data);
  assert.equal(soal.length, 2);
  assert.equal(soal[0].teks, 'x + 8 ≤ 4');
  assert.equal(soal[0].jawaban, null);
  // soal isian tanpa kunci tidak bisa dimainkan (server.py tidak mengirim kunci)
  assert.equal(mg.siapkanPilihan(soal[1]), null);
  // pilihan ganda: nomor opsi asli disimpan untuk POST /api/check
  const p = mg.siapkanPilihan(soal[0], rngTetap(3));
  assert.equal(p.length, 4);
  for (const x of p) {
    assert.equal(x.benar, null);
    assert.equal(data.questions[0].options[x.indeks], x.teks);
  }
});

test('normalisasiTopik membaca {topics: [{id, title}]} dari server.py', () => {
  assert.deepEqual(mg.normalisasiTopik({ topics: [{ id: 'bilangan-bulat', title: 'Operasi Bilangan Bulat', desc: '...' }] }),
    [{ id: 'bilangan-bulat', nama: 'Operasi Bilangan Bulat' }]);
});

test('normalisasiTopik menerima string atau objek', () => {
  assert.deepEqual(mg.normalisasiTopik(['penjumlahan']), [{ id: 'penjumlahan', nama: 'Penjumlahan' }]);
  assert.deepEqual(mg.normalisasiTopik({ topics: [{ id: 'pecahan_campuran', name: 'Pecahan Campuran' }] }),
    [{ id: 'pecahan_campuran', nama: 'Pecahan Campuran' }]);
  assert.deepEqual(mg.normalisasiTopik([{ key: 'kali' }]), [{ id: 'kali', nama: 'Kali' }]);
});

// ---------------- Membandingkan jawaban ----------------

test('bakukan dan samaJawaban mengabaikan spasi, kurawal, koma desimal', () => {
  assert.ok(mg.samaJawaban(' 12 ', '12'));
  assert.ok(mg.samaJawaban('3,5', '3.5'));
  assert.ok(mg.samaJawaban('{1/2}', '1/2'));
  assert.ok(mg.samaJawaban('7.0', '7'));
  assert.ok(!mg.samaJawaban('1/2', '2/4')); // bentuk pecahan dibedakan (pengecoh tidak pernah senilai)
  assert.equal(mg.nilaiAngka('{3/4}'), 0.75);
  assert.ok(Number.isNaN(mg.nilaiAngka('kucing')));
});

// ---------------- Pengecoh ----------------

for (const jawaban of ['0', '1', '7', '48', '100', '-3']) {
  test(`pengecoh bilangan bulat ${jawaban}: unik, tidak sama dengan kunci, tidak negatif`, () => {
    for (let benih = 1; benih < 30; benih++) {
      const p = mg.buatPengecoh(jawaban, 3, rngTetap(benih));
      assert.equal(p.length, 3);
      assert.equal(new Set(p).size, 3);
      assert.ok(!p.includes(jawaban));
      if (Number(jawaban) >= 0) assert.ok(p.every((x) => Number(x) >= 0));
    }
  });
}

test('pengecoh pecahan tidak pernah senilai dengan jawaban', () => {
  for (const jawaban of ['{1/2}', '{2/4}', '3/5', '{1/1}', '{4/3}']) {
    for (let benih = 1; benih < 20; benih++) {
      const p = mg.buatPengecoh(jawaban, 3, rngTetap(benih));
      assert.equal(p.length, 3, jawaban);
      const nilai = mg.nilaiAngka(jawaban);
      for (const x of p) {
        assert.ok(Math.abs(mg.nilaiAngka(x) - nilai) > 1e-9, `${x} senilai dengan ${jawaban}`);
        assert.equal(x.startsWith('{'), jawaban.startsWith('{'), 'format kurawal dipertahankan');
      }
    }
  }
});

test('pengecoh desimal memakai pemisah yang sama', () => {
  const p = mg.buatPengecoh('2,5', 3, rngTetap(3));
  assert.equal(p.length, 3);
  assert.ok(p.every((x) => /^\d+,\d$/.test(x)), p.join(' '));
});

test('jawaban berupa kata tidak dibuatkan pengecoh', () => {
  assert.deepEqual(mg.buatPengecoh('segitiga', 3), []);
});

// ---------------- Menyiapkan pilihan yang dijatuhkan ----------------

test('siapkanPilihan dari kunci jawaban: tepat satu yang benar', () => {
  for (let benih = 1; benih < 30; benih++) {
    const p = mg.siapkanPilihan({ teks: '6 x 7 = ?', jawaban: '42', pilihan: null }, rngTetap(benih));
    assert.equal(p.length, 4);
    assert.equal(p.filter((x) => x.benar === true).length, 1);
    assert.equal(p.find((x) => x.benar).teks, '42');
  }
});

test('siapkanPilihan memakai pilihan ganda dari server', () => {
  const p = mg.siapkanPilihan({ teks: 'x', jawaban: '9', pilihan: ['6', '9', '12', '3', '15', '18'] }, rngTetap(5));
  assert.equal(p.length, 4);
  assert.equal(p.filter((x) => x.benar).length, 1);
  assert.ok(p.some((x) => x.teks === '9'));
});

test('siapkanPilihan tanpa kunci: benar = null (dicek ke server saat ditangkap)', () => {
  const p = mg.siapkanPilihan({ teks: 'x', jawaban: null, pilihan: ['1', '2', '3'] }, rngTetap(2));
  assert.equal(p.length, 3);
  assert.ok(p.every((x) => x.benar === null));
});

test('siapkanPilihan mengembalikan null kalau tidak bisa dimainkan', () => {
  assert.equal(mg.siapkanPilihan({ teks: 'x', jawaban: null, pilihan: null }), null);
  assert.equal(mg.siapkanPilihan({ teks: 'x', jawaban: 'persegi', pilihan: null }), null);
});

// ---------------- Teks pecahan ----------------

test('pecahTeks memisahkan pecahan {a/b}', () => {
  assert.deepEqual(mg.pecahTeks('{1/2} + 3 = ?'), [
    { jenis: 'pecahan', atas: '1', bawah: '2' },
    { jenis: 'teks', isi: ' + 3 = ?' },
  ]);
  assert.deepEqual(mg.pecahTeks('3/4'), [{ jenis: 'pecahan', atas: '3', bawah: '4' }]);
  assert.deepEqual(mg.pecahTeks('12'), [{ jenis: 'teks', isi: '12' }]);
  assert.deepEqual(mg.pecahTeks('{1/8} = {?/16}')[2], { jenis: 'pecahan', atas: '?', bawah: '16' });
  assert.deepEqual(mg.pecahTeks('−{1/2}'), [{ jenis: 'teks', isi: '−' }, { jenis: 'pecahan', atas: '1', bawah: '2' }]);
  assert.ok(mg.samaJawaban('−{1/2}', '-1/2'));
  assert.equal(mg.nilaiAngka('−{1/2}'), -0.5);
});

// ---------------- Soal cadangan ----------------

test('soal cadangan benar kunci jawabannya (dihitung ulang dengan cara lain)', () => {
  const hitung = {
    penjumlahan: (a, b) => a + b,
    pengurangan: (a, b) => a - b,
    perkalian: (a, b) => a * b,
    pembagian: (a, b) => a / b,
  };
  for (const [topik, f] of Object.entries(hitung)) {
    const soal = mg.soalLokal(topik, 50, rngTetap(9));
    assert.equal(soal.length, 50);
    for (const q of soal) {
      const angka = q.teks.match(/\d+/g).map(Number);
      const hasil = f(angka[0], angka[1]);
      assert.ok(Number.isInteger(hasil) && hasil >= 0, q.teks);
      assert.equal(Number(q.jawaban), hasil, q.teks);
    }
  }
  for (const q of mg.soalLokal('pecahan', 50, rngTetap(4))) {
    const [a, b, c, d] = q.teks.match(/\d+/g).map(Number);
    assert.equal(b, d);
    assert.ok(a + c < b, 'hasil pecahan kurang dari 1: ' + q.teks);
    assert.equal(mg.nilaiAngka(q.jawaban), (a + c) / b);
  }
});

// ---------------- Bacakan soal ----------------

test('ubahUntukDibaca mengubah simbol jadi kata', () => {
  assert.equal(ubahUntukDibaca('7 + 5 = ?'), '7 tambah 5 sama dengan berapa?');
  assert.equal(ubahUntukDibaca('{1/2} + {1/4} = ?'), '1 per 2 tambah 1 per 4 sama dengan berapa?');
  assert.equal(ubahUntukDibaca('12 : 3 = ?'), '12 dibagi 3 sama dengan berapa?');
  assert.equal(ubahUntukDibaca('8 × 6 = ?'), '8 kali 6 sama dengan berapa?');
  assert.equal(ubahUntukDibaca('9 - 4 = ...'), '9 kurang 4 sama dengan berapa');
  assert.equal(ubahUntukDibaca('Jam 10:30'), 'Jam 10:30');
  assert.equal(ubahUntukDibaca('3 − (−8) = ?'), '3 kurang negatif 8 sama dengan berapa?');
  assert.equal(ubahUntukDibaca('6x − 8 = 9x − 26, x = ?'), '6x kurang 8 sama dengan 9x kurang 26, x sama dengan berapa?');
  assert.equal(ubahUntukDibaca('x ≥ −4'), 'x lebih dari atau sama dengan negatif 4');
  assert.equal(ubahUntukDibaca('{1/8} = {?/16}'), '1 per 8 sama dengan berapa per 16');
  assert.equal(ubahUntukDibaca('(−3) × (−4) = ?'), 'negatif 3 kali negatif 4 sama dengan berapa?');
  assert.equal(ubahUntukDibaca(null), '');
});
