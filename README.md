# Latihan Matematika

Web latihan soal: pilih topik, kerjakan 10 soal, layar hijau kalau benar dan merah kalau salah.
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
Halaman utama sekarang **Map Belajar** (jalur seperti Duolingo): Materi → Latihan soal untuk penjumlahan, pengurangan, perkalian, pembagian bilangan bulat.
- Langkah terbuka berurutan. Materi selesai setelah tombol "Selesai" ditekan; latihan lulus kalau benar minimal 7 dari 10 (`PASS` di `app.js`).
- Progres tersimpan di browser (localStorage). Reset lewat menu **Akun Saya**.
- Menambah langkah/materi: edit `SECTIONS` dan `MATERI` di `static/app.js`. Latihan per langkah ada di `generator.py` (topik tersembunyi seperti `bb-tambah`, `pc-cerita`, `pl-dua`, `pt-balik`; tidak muncul di Practice).
- Menu topik lama sekarang bernama **Practice Mode** (sidebar kiri; di HP menu ada di bawah).

## Suara

Jawaban benar dan salah di kuis (dan di mini-game) memutar file di `static/aset/suara/`:

    benar.mp3   jawaban benar  (file asli: dragon-studio-correct-472358.mp3)
    salah.mp3   jawaban salah  (file asli: universfield-wrong-answer-126515.mp3)

Diputar oleh `static/sound.js` (`Sound.benar()` / `Sound.salah()`). Kalau file gagal dimuat, otomatis
diganti nada buatan browser. Status mute disimpan di localStorage (`Sound.setMuted(true)`).
Sumber dan lisensi file audio dicatat di `static/aset/LISENSI.md`.

## Nyawa dan streak harian

Tiap set soal punya 3 nyawa (`aset/hati.svg`); salah 3 kali langsung ke layar hasil. Jumlahnya diatur lewat
`LIVES` di atas `app.js` (`TIMEOUT_COSTS_LIFE = true` kalau waktu habis juga mengurangi nyawa).
Streak harian (`aset/api.svg`) dicatat `rewards.js` di localStorage: api menyala kalau hari ini sudah menjawab soal.

## Hadiah, mini-game, dan suara (Orang 3)

Penjelasan lengkap (rewards, mini-game, halaman orang tua, endpoint `/api/minigame`) ada di `README-orang3.md`.
