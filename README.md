# Latihan Matematika

Web latihan soal: pilih topik, jumlah soal (1-100), dan tingkat kesulitan (Easy / Normal / Hard),
lalu tekan Mulai. Layar hijau kalau benar dan merah kalau salah.
Frontend HTML/CSS/JS, backend Python (pustaka standar, tanpa install).

## Menjalankan

    python3 server.py          # lalu buka http://127.0.0.1:8000
    python3 -m unittest -v     # menjalankan test

## Struktur

    generator.py    pembuat soal + pengecek jawaban (inti)
    server.py       server web + API
    static/         index.html, style.css, app.js
    static/assets/  gambar pita & tombol layar hasil
    static/fonts/   BryndanWriteBook.ttf (font tulisan tangan; cek lisensi sebelum dipakai publik)
    test_generator.py

## Menambah topik baru

1. Di `generator.py`, buat fungsi `q_namatopik(rng, level)` yang mengembalikan soal
   (lihat `q_linear` sebagai contoh paling sederhana). `level` 1-3 = mudah ke sulit.
2. Daftarkan di dictionary `TOPICS`. Tombol di web muncul otomatis.
3. Tambahkan cara verifikasi di `test_generator.py` (field `meta` dipakai untuk itu).

Pecahan ditulis di soal sebagai `{1/2}` dan dirender jadi pecahan bersusun oleh `app.js`.

## Pengaturan sebelum mulai

Urutan di menu: topik (papan kayu) -> papan **Pengaturan**: Jumlah Soal -> Easy/Normal/Hard -> Waktu per Soal -> Nyawa -> tombol Mulai.
Mulai baru aktif kalau topik sudah dipilih dan jumlah soal, waktu per soal, serta nyawa valid.

Tampilan papan Pengaturan memakai aset `papan_pengaturan`, `btn_minus/plus`, `input_angka`, `diff_*` (+ `diff_*_off` versi abu-abu untuk yang tidak dipilih),
`btn_mulai`, `nyawa`, `cog` + `cog_bayangan` (roda gigi di pojok yang berputar di porosnya, bayangannya ikut berputar; kecepatan: `cog-spin` di `style.css`).
Tombol - / + bisa ditahan untuk mengulang. Semua ukuran memakai satuan `cqw` (persen lebar papan), jadi skalanya ikut lebar layar.

- Topik yang diklik tetap tampil seperti saat di-hover (membesar, glow kuning, judul kuning), `.topic.selected` di `style.css`.
- Jumlah soal: hanya bilangan bulat 1-100 (`MIN_COUNT`/`MAX_COUNT` di `app.js`, `MAX_COUNT` di `generator.py`).
  Divalidasi di browser dan diulang di server (`/api/questions` membalas 400 kalau tidak valid).
- Kesulitan: Easy = level 1, Normal = level 2, Hard = level 3 untuk semua soal di set itu
  (`DIFFICULTY` di `generator.py`). Tanpa parameter `difficulty`, `generate_set` tetap naik bertahap 1 -> 3.
- Nyawa: bilangan bulat 1-10, bawaan 3 (`MIN_LIVES`/`MAX_LIVES`/`DEFAULT_LIVES` di `app.js`). Jawaban salah atau waktu habis = -1 nyawa; nyawa habis -> langsung ke hasil akhir
  (soal yang belum sempat dikerjakan dihitung Tidak Terjawab). Hati ditampilkan di bawah bar progres. Hanya untuk Practice Mode; Map Belajar tanpa nyawa.
- Waktu per soal: bilangan bulat 1-30 detik, bawaan 20 (`MIN_TIME`/`MAX_TIME`/`DEFAULT_TIME` di `app.js`). Berlaku sama untuk semua soal.
- Pengaturan ini hanya untuk Practice Mode. Map Belajar tetap 10 soal naik bertahap; latihan biasa tanpa timer, Review 20 detik (30 untuk soal panjang).
- "Coba lagi" di layar hasil memakai topik, jumlah, kesulitan, waktu per soal, dan nyawa yang sama.

## Menu topik

Tiap topik tampil sebagai papan kayu (`assets/papan.png`, versi hover `assets/papan_hover.png`)
dengan ikon di kanan. Ikon dipetakan per id topik di `TOPIC_ICONS` (bagian atas `app.js`);
topik baru tanpa ikon tetap muncul, hanya teks.

## Layar soal
Papan = tempat soal (huruf mengecil otomatis untuk soal cerita), note kuning = pilihan & kotak isian. Aset di `static/assets/` (`papan_soal`, `note_1..4`, `btn_back`, `btn_periksa`).

## Animasi

Semua animasi ada di bagian paling bawah `static/style.css`.
Angka yang sering diubah ada di `:root`: `--combo-peak` (besar "pop" combo),
`--hover-grow` (tombol bergambar), `--hover-grow-sm` (Periksa/Lanjut), `--topic-grow` (papan topik), `--sway-deg` (besar goyang miring).
Hover hanya aktif di perangkat dengan mouse dan dimatikan jika sistem meminta "reduce motion".


## Map Belajar
Halaman utama sekarang **Map Belajar** (jalur seperti Duolingo): Materi → Latihan soal untuk 7 bagian: Operasi Bilangan Bulat, Pecahan, Persamaan Linear, Pertidaksamaan, Persentase, Keliling dan Luas, Statistika (sama dengan topik di Practice Mode).
- Langkah terbuka berurutan. Materi selesai setelah tombol "Selesai" ditekan; latihan lulus kalau benar minimal 7 dari 10 (`PASS` di `app.js`).
- Progres tersimpan di browser (localStorage). Reset lewat menu **Akun Saya**.
- Menambah langkah/materi: edit `SECTIONS` dan `MATERI` di `static/app.js`. Latihan per langkah ada di `generator.py` (topik tersembunyi seperti `bb-tambah`, `pc-cerita`, `pl-dua`, `pt-balik`, `ps-diskon`, `kl-segitiga`, `st-median`; tidak muncul di Practice).
- Tiap bagian ditutup **Review** (diberi nama topiknya; soal campuran satu topik, timer 20 detik per soal, 30 detik untuk soal cerita panjang; lulus kalau benar minimal 7 dari 10).
- Menu topik lama sekarang bernama **Practice Mode** (sidebar kiri; di HP menu ada di bawah).
