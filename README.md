# Hitungo

Web latihan soal: pilih topik, jumlah soal (1-100), dan tingkat kesulitan (Easy / Normal / Hard),
lalu tekan Mulai. Layar hijau kalau benar dan merah kalau salah.
Frontend HTML/CSS/JS, backend Python (pustaka standar, tanpa install).

## Cara menjalankan

1. Pasang **Python 3** (python.org). Tidak perlu `pip install` apa pun, semuanya pustaka bawaan.
2. Ekstrak zip ke satu folder, lalu buka terminal di folder itu (di VS Code: *File > Open Folder*, lalu *Terminal > New Terminal*).
3. Jalankan servernya:

       python3 server.py        # alternatif: python server.py  atau  py server.py

   Output terminal akan menjadi `Server jalan di http://localhost:8000`.
4. Buka **http://localhost:8000** di browser.
5. Berhenti dengan **Ctrl+C** di terminal.

Catatan:
- Akun, progres, dan riwayat disimpan di `data/app.db` **di komputer masing-masing** (dibuat otomatis saat pertama jalan),
  jadi tidak ikut terbawa antar komputer.
- Daftar dengan email + password langsung jadi tanpa kode email, tidak perlu setelan apa pun.
- Tombol **Masuk dengan Google** butuh internet, `localhost:8000` (port 8000 harus kosong), dan email Google yang boleh login
  (lihat "Login dengan Google" di bawah). Kalau tidak bisa dipakai, login email tetap berfungsi.
- Kalau muncul `origin_mismatch` dari Google: alamat di browser bukan `http://localhost:8000` persis.
- Jangan bagikan file `.env` yang berisi password email (SMTP). `.env` bawaan hanya berisi Client ID Google yang bersifat publik.

Menjalankan test: `python3 -m unittest -v` (termasuk `test_auth.py`).

## Struktur

    generator.py    pembuat soal + pengecek jawaban (inti)
    server.py       server web + API
    auth.py         akun: database SQLite, hash password, sesi, kirim email verifikasi
    static/         index.html, style.css, app.js, auth.js (UI login/daftar)
    data/app.db     database akun (dibuat otomatis, tidak ikut git)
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


## Akun (login / sign up dengan email)

Layar yang ada (`static/index.html`, logikanya di `static/auth.js`):
- **Tampilan awal** (logo `static/assets/logo.png`): tombol *Masuk* dan *Masuk sebagai Guest*. Muncul kalau belum login dan belum memilih Guest; pilihan Guest diingat di perangkat. *Log Out* membawa kembali ke sini.
- **Masuk / Daftar**: form di layar sendiri (Daftar lewat link "Daftar sekarang"; Lupa password di sebelah label password).
- **Akun Saya**: Guest melihat ajakan login; yang sudah login melihat nama, email, statistik, *Log Out*, dan *Hapus data* (menghapus progres + riwayat latihan; akunnya tetap ada).

Ringkasnya: Setelah login, progres Map Belajar
dan riwayat latihan (sesi, soal benar, akurasi, 5 latihan terakhir) disimpan **di server per akun**, jadi ikut
ke perangkat mana pun. Progres yang sudah dibuat sebagai tamu otomatis digabung ke akun saat login pertama.

Alur: Sign Up (nama, email, password min. 8) -> kode 6 angka dikirim ke email -> masukkan kode -> otomatis login.
Ada juga **Lupa password** (kode reset lewat email) dan **Log Out**.

### Mengaktifkan email asli (SMTP)

1. Salin `.env.example` menjadi `.env`, isi `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`.
   Untuk Gmail: aktifkan verifikasi 2 langkah, buat *App password*, pakai itu sebagai `SMTP_PASSWORD`
   (bukan password Gmail biasa). Layanan lain (Brevo, Mailgun, SendGrid, Zoho) juga bisa lewat SMTP.
2. Jalankan `python3 server.py`. Baris "Email: SMTP aktif" muncul di terminal kalau terbaca.
3. Tanpa `.env` (SMTP belum disetel) Sign Up **langsung jadi tanpa kode email**. Kalau kamu ingin tetap memakai kode
   tanpa SMTP, set `EMAIL_VERIFY=on`: kode dicetak di terminal server (mode dev).
4. `EMAIL_VERIFY=off` mematikan verifikasi walaupun SMTP sudah disetel; `on` mewajibkannya. Bawaannya `auto`.
   Tanpa verifikasi, siapa pun bisa mendaftar dengan email orang lain, dan "Lupa password" disembunyikan.

Catatan: Gmail membatasi ~500 email/hari dan cocok untuk tugas/demo. Untuk dipakai banyak orang,
pakai layanan email transaksional dan alamat pengirim dari domain sendiri.

### Keamanan yang sudah ada

Password di-hash (scrypt + salt), tidak pernah disimpan polos. Sesi = cookie acak `HttpOnly` + `SameSite=Lax`
(30 hari, disimpan sebagai hash). Kode verifikasi berlaku 15 menit, maksimal 5 kali salah, kirim ulang tiap 60 detik.
Login dibatasi 8 percobaan gagal per 15 menit. Pesan error login sama untuk email salah/password salah.
Reset password mengeluarkan semua sesi lama. Kalau dipasang online, wajib HTTPS dan set `COOKIE_SECURE=1`.

### Login dengan Google

Tombol **Masuk dengan Google** muncul di form Masuk / Daftar kalau `GOOGLE_CLIENT_ID` diisi di `.env`. Tanpa itu, tombolnya
tidak tampil dan login email + password jalan seperti biasa. Tidak ada pustaka tambahan.

1. Buka <https://console.cloud.google.com/> > buat project > **APIs & Services > OAuth consent screen** (External, isi nama
   aplikasi + email), tambahkan emailmu dan teman-teman yang mau mencoba di **Test users** selama masih mode Testing.
2. **Credentials > Create credentials > OAuth client ID > Web application**. Di **Authorized JavaScript origins** isi alamat
   situs, contoh: `http://localhost:8000` (untuk percobaan) dan `https://domainmu.id` (kalau sudah online).
3. Salin Client ID ke `.env`: `GOOGLE_CLIENT_ID=...apps.googleusercontent.com`, lalu jalankan ulang `python3 server.py`
   (terminal menulis `Login Google: aktif`). Buka lewat `http://localhost:8000`.

Cara kerjanya: tombol Google menghasilkan ID token, browser mengirimnya ke `POST /api/auth/google`, server meminta Google
memeriksa tanda tangannya (`oauth2.googleapis.com/tokeninfo`) lalu memastikan `aud` = Client ID kita, `iss` = Google, belum
kedaluwarsa, dan `email_verified` = true. Setelah itu sesi cookie yang sama dengan login biasa dipakai.
- Email Google baru langsung dibuatkan akun (sudah terverifikasi, tanpa kode email).
- Kalau emailnya sudah punya akun, akun itu dihubungkan (progres dan riwayatnya tetap). Akun yang daftar manual tapi belum
  sempat verifikasi akan kehilangan passwordnya saat dihubungkan, supaya tidak bisa dibajak.
- Akun yang dibuat lewat Google tidak punya password. Kalau mau, pakai **Lupa password** untuk membuat satu (butuh SMTP).
- Server butuh akses internet keluar ke `oauth2.googleapis.com`. Database lama otomatis diberi kolom `google_sub`.

## Header materi & latihan

Layar materi dan latihan memakai bar kayu `.topbar` yang menempel di tepi atas layar (di luar kartu, `position: fixed`).
- Materi: hanya nama materi (awalan "Materi:" dibuang otomatis di `showMateri`).
- Latihan: label kecil **Latihan** (atau **Review** untuk langkah Review di map), nama topik di bawahnya, nomor soal `2/10`, dan bar progres biru di tepi bawah bar.
- Tinggi bar diatur lewat `--topbar-h` (`body.bar-materi` / `body.bar-quiz` di `style.css`); `body.has-topbar` memberi ruang di atas kartu.
- Nama yang tampil di header bisa diganti per langkah lewat opsi `name` pada `startTopic` (riwayat tetap memakai `topic.title`).

## Fitur tambahan: Quest, koin, materi bonus

Ditambahkan di atas Hitungo tanpa mengubah tampilan bawaannya (CSS tambahan ada di bagian paling bawah `style.css`).

- **Tab Quest** (menu kiri/bawah): koin dan streak harian, quest harian, quest streak, quest bulanan, kalender streak (`static/quests.js`).
- **Koin & streak** (`static/rewards.js`, disimpan di localStorage perangkat): koin dari jawaban benar, quest, dan bonus menyelesaikan kuis (+3, minimal 5 soal dijawab semua).
- **Materi bonus** di Practice Mode: Perkalian Cepat (30 koin), Pola Bilangan (60), FPB dan KPK (100). Sekali dibeli terbuka permanen. Harga ada di `TOPICS` (`bonus`) di `generator.py`.
- **Ulangi soal yang salah** di layar hasil (koin sama dengan jawaban benar, tidak masuk riwayat akun).
- `sound.js` (suara), `minigame.js` + `/api/minigame`, `parent.html` (halaman orang tua), `dev.html` (panel uji).
- Catatan: koin dan pembelian hanya dicek di browser (localStorage), belum di server/akun.

Tes JS: `node --test tests/*.test.js`.

## Peringkat (leaderboard) dan maskot

- **Peringkat**: tab "Peringkat" menampilkan 50 akun teratas dari database akun terdaftar (`users.points`), plus posisi akunmu kalau di luar 50 besar.
  Permanen (tidak ada reset harian/mingguan). Guest tidak punya akun, jadi tidak masuk peringkat (hanya bisa melihat).
  Kalau poin sama, yang lebih dulu mencapainya ada di atas. Yang dikirim ke browser hanya nama dan poin (email tidak).
- **Poin dihitung server**, bukan browser: jawaban benar di `/api/check` memberi 10 / 15 / 20 poin (soal level 1 / 2 / 3).
  Tiap soal hanya sekali, dan soal yang pernah dijawab salah tidak memberi poin (supaya pilihan ganda tidak bisa ditebak satu per satu).
  Aturan ada di `auth.POINTS_BY_LEVEL`; "Hapus data" di Akun tidak menghapus poin.
- **Maskot** (`static/mascot.js`, gambar SVG di dalam file): selalu ada di pojok layar; senang saat benar, sedih saat salah / waktu habis,
  dan bereaksi di layar hasil. Ketuk maskot untuk disapa. Gaya & animasi ada di bagian paling bawah `style.css`.
- Tes: `python3 -m unittest test_leaderboard`.

## Progres per akun, peringkat, dan reset harian (WIB)

- **Peringkat** hanya menampilkan akun terdaftar yang punya poin lebih dari 0. Akun dengan 0 poin tidak tampil (dia hanya melihat pesan "belum punya poin").
- **Koin, streak, badge, dan quest tersimpan per akun** (`static/gamestore.js`). Akun baru mulai dari 0. Data akun juga disimpan di server
  (`GET/POST /api/game`, kolom `users.game`) sehingga ikut ke perangkat lain; Guest tetap hanya di perangkat itu. Data Guest lama
  tidak dipindahkan ke akun. Server menolak simpanan yang penanda akunnya tidak cocok dengan sesi login.
- **Quest harian diacak ulang tiap pukul 00:00 WIB** (UTC+7), apa pun zona waktu perangkat. Hari streak dan kalender memakai patokan WIB yang sama.
  Isi quest hari itu sama untuk semua pemain dan tidak berubah kalau halaman dimuat ulang.
- Catatan: isi koin/quest dikirim browser, jadi belum kebal dari pengubahan lewat console (poin peringkat sudah dihitung server, jadi aman).
- Tes: `python3 -m unittest` (termasuk `test_game.py`, `test_leaderboard.py`) dan `node --test tests/*.test.js`.
