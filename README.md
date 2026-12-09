# Hitungo

Hitungo adalah web belajar matematika dengan tampilan buku tulis bergaya doodle. Soal dibuat otomatis oleh server sehingga tidak pernah habis, dan jawabannya langsung diperiksa.
Frontend menggunakan HTML/CSS/JS, sedangkan backend menggunakan Python (pustaka standar, tanpa perlu instalasi tambahan).

**Fitur utama**
- **Map Belajar**: jalur belajar berurutan (Materi -> Latihan -> Review) untuk 7 bagian: Operasi Bilangan Bulat, Pecahan,
  Persamaan Linear, Pertidaksamaan, Persentase, Keliling dan Luas, Statistika.
- **Practice Mode**: pilih topik, jumlah soal (1-100), tingkat kesulitan (Easy / Normal / Hard), waktu per soal, dan nyawa,
  lalu tekan **Mulai**. Layar akan menyala hijau jika jawaban benar dan merah jika salah.
- **Quest, koin, dan streak**: quest harian/bulanan, perolehan koin dari jawaban benar dan penyelesaian quest, serta topik bonus yang dapat dibuka dengan koin.
- **Peringkat**: menampilkan 50 akun teratas berdasarkan total poin quest.
- **Akun**: daftar menggunakan email (verifikasi kode opsional), login dengan Google, atau masuk sebagai Guest. Progres akun tersimpan di server.
- **Maskot dan efek suara**: bereaksi otomatis saat jawaban benar, salah, atau waktu habis.

## Struktur

    hitungoo/
    ├── server.py            server web + API (menyajikan static/ dan endpoint /api/...)
    ├── generator.py         pembuat soal + pengecek jawaban (inti), daftar TOPICS
    ├── auth.py              akun: database SQLite, hash password, sesi, poin peringkat, kirim email verifikasi
    ├── .env.example         contoh pengaturan SMTP/Google (salin jadi .env; .env tidak ikut git)
    ├── test_generator.py    test pembuat soal
    ├── test_auth.py         test akun dan sesi
    ├── test_game.py         test simpan koin/quest per akun (/api/game)
    ├── test_leaderboard.py  test peringkat
    ├── tests/               test JS (rewards, quests, gamestore): node --test tests/*.test.js
    ├── data/app.db          database akun (dibuat otomatis, tidak ikut git)
    └── static/              semua yang dibuka di browser
        ├── index.html       semua layar (map, practice, soal, hasil, quest, peringkat, akun)
        ├── style.css        seluruh gaya; animasi dan fitur tambahan ada di bagian bawah
        ├── app.js           logika utama: Map Belajar, Practice Mode, layar soal dan hasil
        ├── auth.js          UI login/daftar
        ├── gamestore.js     penyimpanan koin/streak/quest per akun
        ├── rewards.js       koin, streak
        ├── quests.js        quest harian/bulanan dan kalender streak
        ├── mascot.js        maskot
        ├── sound.js         efek suara dan bacakan soal
        ├── assets/          gambar UI (papan, pita, tombol, ikon topik, logo), SVG koin/api/medali/gembok,
        │                    dan suara di suara/
        └── fonts/           BryndanWriteBook.ttf

## Cara menjalankan

1. Pasang **Python 3** (python.org). Tidak perlu menjalankan `pip install`, seluruhnya menggunakan pustaka bawaan.
2. Ekstrak arsip zip ke dalam satu folder, lalu buka terminal di folder tersebut (di VS Code: *File > Open Folder*, lalu *Terminal > New Terminal*).
3. Jalankan server:

       python3 server.py        # alternatif: python server.py  atau  py server.py

   Terminal akan menampilkan pesan `Server jalan di http://localhost:8000`.
4. Buka **http://localhost:8000** di browser.
5. Hentikan server kapan saja dengan menekan **Ctrl+C** di terminal.

Catatan:
- Data akun, progres, dan riwayat latihan disimpan di `data/app.db` **pada masing-masing komputer** (dibuat otomatis saat server pertama kali dijalankan), sehingga tidak otomatis berpindah antar komputer.
- Tanpa pengaturan SMTP di `.env`, pendaftaran menggunakan email dan password langsung aktif tanpa kode verifikasi email.
- Tombol **Masuk dengan Google** memerlukan koneksi internet, berjalan di `http://localhost:8000` (pastikan port 8000 tidak dipakai aplikasi lain), dan menggunakan email Google yang terdaftar (lihat bagian "Login dengan Google" di bawah). Jika tidak digunakan, login menggunakan email biasa tetap berjalan normal.
- Jika muncul galat `origin_mismatch` dari Google: pastikan alamat yang dibuka di browser persis `http://localhost:8000`.
- Jangan bagikan file `.env` yang berisi kredensial email (SMTP). File `.env.example` bawaan hanya memuat contoh konfigurasi.

Menjalankan pengujian unit (backend): `python3 -m unittest -v` (termasuk `test_auth.py`).

## Akun (login / sign up dengan email)

- **Tampilan awal** (logo `static/assets/logo.png`): menyediakan tombol **Masuk** dan **Masuk sebagai Guest**. Layar ini muncul jika pengguna belum login dan belum memilih mode Guest; pilihan Guest akan diingat di perangkat. Menekan **Log Out** akan mengembalikan pengguna ke layar ini.
- **Masuk / Daftar**: formulir autentikasi pada layar tersendiri (daftar akun baru melalui tautan *"Daftar sekarang"*; pemulihan kata sandi melalui tautan *"Lupa password"* di sebelah label password).
- **Akun Saya**: pengguna Guest akan melihat ajakan untuk masuk/daftar; pengguna yang sudah login akan melihat nama, email, statistik latihan (jumlah sesi, soal benar, akurasi, dan 5 latihan terakhir), tombol **Log Out**, serta tombol **Hapus data** (menghapus progres Map Belajar, riwayat latihan, serta data koin/streak/quest dan poin peringkat, sementara akun tetap tersimpan).

Setelah login, progres Map Belajar, riwayat latihan, serta data koin, streak, dan quest disimpan **di server per akun**, sehingga dapat diakses dari perangkat mana pun. Progres Map Belajar yang sebelumnya dikerjakan dalam mode Guest akan otomatis digabungkan ke akun saat login.

### Mengaktifkan email asli (SMTP)

1. Salin `.env.example` menjadi `.env`, isi `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`.
   Untuk Gmail: aktifkan verifikasi 2 langkah, buat *App password*, pakai itu sebagai `SMTP_PASSWORD`
   (bukan password Gmail biasa). Layanan lain (Brevo, Mailgun, SendGrid, Zoho) juga bisa lewat SMTP.
2. Jalankan `python3 server.py`. Baris "Email: SMTP aktif" muncul di terminal kalau terbaca.
3. Tanpa `.env` (SMTP belum disetel) Sign Up **langsung jadi tanpa kode email**. Kalau ingin tetap memakai kode
   tanpa SMTP, set `EMAIL_VERIFY=on`: kode dicetak di terminal server (mode dev).
4. `EMAIL_VERIFY=off` mematikan verifikasi walaupun SMTP sudah disetel; `on` mewajibkannya. Bawaannya `auto`.
   Tanpa verifikasi, siapa pun bisa mendaftar dengan email orang lain, dan "Lupa password" disembunyikan.

Catatan: Gmail membatasi ~500 email/hari

### Login dengan Google

Tombol **Masuk dengan Google** muncul di form Masuk / Daftar kalau `GOOGLE_CLIENT_ID` diisi di `.env`. Tanpa itu, tombolnya
tidak tampil dan login email + password jalan seperti biasa. Tidak ada pustaka tambahan.

1. Buka <https://console.cloud.google.com/> > buat project > **APIs & Services > OAuth consent screen** (External, isi nama
   aplikasi + email), tambahkan emailmu dan teman-teman yang mau mencoba di **Test users** selama masih mode Testing.
2. **Credentials > Create credentials > OAuth client ID > Web application**. Di **Authorized JavaScript origins** isi alamat
   situs, contoh: `http://localhost:8000` (untuk percobaan) dan `https://domainmu.id` (kalau sudah online).
3. Salin Client ID ke `.env`: `GOOGLE_CLIENT_ID=...apps.googleusercontent.com`, lalu jalankan ulang `python3 server.py`
   (terminal menulis `Login Google: aktif`). Buka lewat `http://localhost:8000`.

## Map Belajar

Halaman utama aplikasi adalah **Map Belajar** (alur belajar bertahap): rangkaian **Materi -> Latihan** untuk 7 bagian utama, yaitu Operasi Bilangan Bulat, Pecahan, Persamaan Linear, Pertidaksamaan, Persentase, Keliling dan Luas, serta Statistika.
- Setiap langkah terbuka secara berurutan. Langkah **Materi** selesai setelah tombol **Selesai** ditekan, sedangkan langkah **Latihan** dinyatakan lulus apabila menjawab benar minimal 7 dari 10 soal.
- Untuk akun terdaftar, progres disimpan di server (`data/app.db`); untuk pengguna Guest, progres disimpan secara lokal di browser (`localStorage`). Progres Map Belajar dapat diulang dari awal melalui menu **Akun Saya**.
- Setiap bagian ditutup dengan tahap **Review** (soal campuran dari seluruh subtopik dalam bagian tersebut dengan batas waktu 20 detik per soal, atau 30 detik untuk soal cerita panjang; lulus jika benar minimal 7 dari 10 soal).

## Practice Mode

Menu untuk berlatih soal secara bebas sesuai topik dan pengaturan yang diinginkan (termasuk topik bonus **Pola Bilangan** seharga 60 koin dan **FPB dan KPK** seharga 100 koin yang dapat dibuka secara permanen menggunakan koin). Tombol **Mulai** baru aktif setelah topik dipilih dan seluruh angka pengaturan valid. Tombol **-** / **+** dapat ditahan untuk mengubah nilai dengan cepat.
- **Jumlah soal**: bilangan bulat antara 1–100 (bawaan 10).
- **Tingkat kesulitan**: **Easy** (level 1), **Normal** (level 2), atau **Hard** (level 3) untuk seluruh soal dalam satu sesi.
- **Nyawa**: bilangan bulat antara 1–10 (bawaan 3). Setiap jawaban salah atau waktu habis mengurangi 1 nyawa; jika nyawa habis, sesi langsung berakhir dan sisa soal dicatat sebagai *Tidak Terjawab*. Ikon hati ditampilkan di bawah bar progres.
- **Waktu per soal**: bilangan bulat antara 1–30 detik (bawaan 20 detik), berlaku sama untuk setiap soal.
- Seluruh pengaturan di atas hanya berlaku pada **Practice Mode**. Pada **Map Belajar**, jumlah soal tetap 10 dengan tingkat kesulitan naik bertahap, tanpa batas nyawa, serta tanpa timer pada latihan biasa (timer hanya aktif pada tahap **Review**).
- Pada layar hasil, tersedia tombol untuk mengulangi soal yang salah (memberikan koin untuk jawaban yang berhasil diperbaiki tanpa mengubah riwayat sesi) serta tombol **Coba lagi** dengan pengaturan yang sama.

## Quest

- **Koin, streak, dan quest tersimpan per akun**. Akun baru selalu dimulai dari 0. Data milik akun terdaftar disinkronkan ke server sehingga terbawa ke perangkat lain, sedangkan data Guest hanya tersimpan di browser perangkat tersebut dan tidak digabungkan saat login. Server juga menolak penyimpanan data apabila identitas akun tidak sesuai dengan sesi yang aktif.
- **Quest harian** diperbarui secara otomatis setiap pukul **00:00 WIB** (UTC+7), terlepas dari pengaturan zona waktu perangkat. Perhitungan hari streak dan kalender streak juga menggunakan patokan waktu WIB yang sama. Daftar quest harian berlaku seragam untuk semua pemain dan tidak berubah saat halaman dimuat ulang.

## Peringkat

- Tab **Peringkat** menampilkan 50 akun terdaftar teratas dari database (`users.points`) beserta posisi peringkat akunmu jika berada di luar 50 besar (hanya akun dengan poin lebih dari 0 yang ditampilkan).
- Papan peringkat bersifat **permanen** (tidak direset harian maupun mingguan). Pengguna Guest tidak memiliki akun sehingga hanya dapat melihat daftar peringkat tanpa ikut tercatat di dalamnya.
- Poin peringkat berasal dari total poin quest yang diklaim pada tab **Quest** (maksimal kenaikan 25 poin per hari WIB). Jika terdapat dua akun atau lebih dengan jumlah poin yang sama, akun yang lebih dulu mencapai poin tersebut akan menempati posisi lebih atas.