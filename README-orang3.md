# Bagian Orang 3: Hadiah, Mini-game, dan Suara

Branch: `feature/rewards-minigame`

## File yang ditambahkan atau diubah

Baru (milik Orang 3):

```
minigame_soal.py          soal pilihan ganda untuk mini-game (Python)
test_minigame_soal.py     test Python untuk minigame_soal.py + endpoint lewat HTTP
static/rewards.js         koin, streak harian, 5 badge, widget header, notifikasi badge baru
static/minigame.js        mini-game "Tangkap Jawaban"
static/sound.js           suara benar/salah (mp3), efek lain, tombol "bacakan soal", tombol mute
static/aset/suara/        benar.mp3 dan salah.mp3
static/parent.html        halaman orang tua dengan PIN
static/dev.html           halaman uji coba khusus Orang 3
static/aset/              maskot (3 ekspresi), koin, api, bintang, hati, keranjang, medali, gembok, 5 ikon badge
tests/                    test JavaScript (node --test)
catatan-uji-coba.md       template catatan uji coba ke 5 anak
```

Diubah sedikit (perlu disebut di pull request):

- `server.py`: tambah 3 baris (import `minigame_soal` dan rute `GET /api/minigame`). Endpoint lama (termasuk `/api/reveal`) tidak berubah.
- `README.md`: tambah bagian "Suara" di paling bawah.
- `static/index.html`: memuat `sound.js` dan `rewards.js`; tambah api streak di menu, baris nyawa + api di layar soal, dan catatan "nyawa habis" di layar hasil. Versi cache dinaikkan (`style.css?v=16`, `app.js?v=17`).
- `static/app.js`: suara benar/salah di `check()`, nyawa (`LIVES`, `renderLives`, `loseLife`), pencatatan streak harian lewat `Rewards.onAnswer`, dan layar hasil yang menghitung soal yang tidak dikerjakan.
- `static/style.css`: bagian baru paling bawah ("NYAWA & STREAK HARIAN"). Di situ juga stopwatch dibuat tidak menghalangi ketukan dan halaman di HP diberi ruang bawah, supaya tombol Lanjut tidak tertutup stopwatch saat pembahasan panjang.

Potongan kode lain untuk Orang 2 (widget koin, mini-game, bacakan soal) ada di bawah.

## Menjalankan dan test

```bash
python server.py            # lalu buka http://127.0.0.1:8000/dev.html  (Windows: python, bukan python3)
python -m unittest -v       # 21 test: 10 punya Orang 1 + 11 punya Orang 3
node --test                 # 51 test JavaScript (butuh Node 18 ke atas)
```

Halaman yang bisa dibuka: `/dev.html` (uji coba Orang 3), `/parent.html` (orang tua), `/` (kuis Orang 2).

## Bagian Python: `GET /api/minigame`

Mini-game menjatuhkan 4 jawaban, jadi semua soal harus pilihan ganda. `minigame_soal.py` mengambil soal dari `generator.py` lalu:

- soal pilihan ganda (pertidaksamaan) dipakai apa adanya,
- soal isian diberi 3 jawaban pengecoh yang mirip kesalahan anak (salah tanda, meleset 1-2, pembilang/penyebut tergeser, pecahan terbalik). Nilainya dijamin berbeda dari kunci, jadi tidak ada pecahan senilai seperti 2/4 vs 1/2,
- kalimat soal dipendekkan supaya muat di layar HP ("Hitunglah: 3 + 4" jadi "3 + 4 = ?"), dan soal cerita yang terlalu panjang dilewati.

Kunci jawaban tetap disimpan di server seperti soal biasa. Mini-game memeriksa jawaban lewat `POST /api/check` yang sudah ada, dengan `answer` = nomor opsi. Jadi aturan proyek "kunci tidak pernah dikirim ke browser sebelum dijawab" tetap terjaga.

```
GET /api/minigame?topic=pecahan&count=10
-> {"topic": "pecahan", "questions": [{"id": "...", "type": "choice", "prompt": "{1/4} + {1/4} = ?", "options": ["2", "1", "{1/2}", "{1/3}"]}, ...]}
```

Test Python mengecek setiap topik dengan 200 seed: 4 opsi unik, tepat satu yang benar, kunci dihitung ulang dari `meta` soal asli (cara lain, seperti test Orang 1), pengecoh tidak pernah senilai, topik pecahan tidak diberi pengecoh negatif, dan alur lengkap lewat HTTP sungguhan.

## Mini-game

- Anak menggeser keranjang (jari, mouse, atau tombol ← →). Tangkap jawaban yang benar sebelum jatuh ke tanah.
- 3 nyawa. Nyawa berkurang kalau menangkap jawaban salah atau kalau jawaban benar jatuh. Saat itu muncul "Hampir! Jawabannya ...".
- Jawaban makin cepat jatuh kalau skor naik. 1 jawaban benar = 1 koin (maksimal 50 sekali main).
- Ada tombol jeda, mute, dan bacakan soal. Permainan otomatis jeda kalau anak pindah aplikasi.
- Kalau server mati, mini-game memakai soal latihan bawaan dan memberi tahu di layar.

## Untuk Orang 2: potongan kode yang perlu dipasang

Sudah saya coba di salinan proyek ini dan jalan. Silakan sesuaikan letaknya dengan desain baru.

`index.html`:

```html
<!-- di header / bagian atas kartu -->
<div data-rewards-widget></div>   <!-- koin, streak, badge muncul sendiri -->
<span data-sound-mute></span>     <!-- tombol 🔊/🔇 -->

<!-- di layar home, misalnya di bawah daftar topik -->
<button type="button" class="secondary" onclick="MiniGame.open()">🎮 Mini-game: Tangkap Jawaban</button>
<a href="parent.html">Untuk orang tua</a>

<!-- di bawah <div id="prompt">: tombol bacakan soal -->
<span data-sound-read="#prompt"></span>

<!-- sebelum app.js (sound.js sudah terpasang) -->
<script src="rewards.js"></script>
<script src="minigame.js"></script>
```

`app.js`:

```js
// loadTopics(), setelah: const { topics } = await api("/api/topics");
S.jumlahTopik = topics.length;

// renderQuestion(), setelah: $("prompt").innerHTML = rich(q.prompt);
$("prompt").dataset.soal = q.prompt;            // teks mentah untuk "bacakan soal"

// check(), setelah: if (res.correct) S.score++;
if (window.Rewards) Rewards.onAnswer(res.correct, S.topic.id);   // suara tidak dobel walau Sound.benar() juga dipanggil

// showResult(), setelah: const ratio = S.score / total;
const bintang = ratio === 1 ? 3 : ratio >= 0.7 ? 2 : ratio >= 0.4 ? 1 : 0;
if (window.Rewards) Rewards.onLevelComplete(bintang, { levelId: S.topic.id, totalLevel: S.jumlahTopik });
```

Kalau nanti peta level sudah ada (satu level = satu topik di satu tingkat kesulitan), `levelId` diganti misalnya `"pecahan-2"` dan `totalLevel` = jumlah semua level.

Selama rewards.js belum di-merge, Orang 2 boleh memakai stub ini (sesuai kontrak):

```js
window.Rewards = window.Rewards || { onAnswer() {}, onLevelComplete() {}, getState() { return {}; } };
```

### Fungsi yang tersedia

| Fungsi | Gunanya |
|---|---|
| `Rewards.onAnswer(benar, topik)` | kontrak: dipanggil setelah tiap jawaban |
| `Rewards.onLevelComplete(bintang, opsi?)` | kontrak: dipanggil di layar hasil. `opsi` = `{ levelId, totalLevel }` (opsional, untuk badge "Juara Semua Level") |
| `Rewards.getState()` | kontrak: koin, streak, badge, riwayat, ringkasan per topik |
| `Rewards.pengaturan.suaraOtomatis = false` | kalau Orang 2 mau memutar `Sound.benar()`/`Sound.salah()` sendiri |
| `MiniGame.open({ topik: 'pecahan' })` | mini-game langsung ke satu topik |
| `Sound.bacakan(teks)` | bacakan teks mentah soal, misalnya `"{1/2} + {1/4}"` dibaca "1 per 2 tambah 1 per 4" |

## Suara jawaban benar dan salah

- `Sound.benar()` memutar `aset/suara/benar.mp3`, `Sound.salah()` memutar `aset/suara/salah.mp3`.
- Sudah dipasang di kuis (`app.js`, fungsi `check()`, setelah layar berubah hijau/merah) dan otomatis dipakai juga oleh mini-game dan `Rewards.onAnswer`.
- File diunduh saat halaman dibuka dan diputar lewat Web Audio API supaya tidak ada jeda dan tetap jalan di iPhone. Kalau gagal, dipakai `<audio>`, lalu nada buatan sebagai cadangan terakhir.
- Kalau suara yang sama dipanggil dua kali dalam 0,25 detik (misalnya `app.js` dan `Rewards.onAnswer` sama-sama memanggil), hanya bunyi sekali.
- Mute (`Sound.setMuted(true)` atau tombol `<span data-sound-mute></span>`) ikut mematikan suara ini.
- Mengganti suara: taruh file baru di `aset/suara/` dengan nama yang sama, atau ubah `BERKAS` di bagian atas `sound.js` (bisa juga atur volume di sana).

## Nyawa dan streak harian di kuis

**Nyawa (hati):** tiap set soal mulai dengan 3 hati (`aset/hati.svg`). Jawaban salah menghilangkan satu hati dengan animasi pecah. Salah 3 kali: pembahasan soal terakhir tetap tampil, tombol berubah jadi "Lihat hasil", lalu sisa soal dilewati. Di layar hasil muncul "💔 Nyawa habis di soal ke-N. X soal tidak dikerjakan.", dan donat skor menyisakan bagian abu-abu untuk soal yang tidak dikerjakan.

Nyawa juga berlaku di latihan Map Belajar (tanpa timer). Kalau nyawa habis sebelum soal ke-10, latihan otomatis belum lulus karena butuh minimal 7 benar (`PASS`), dan anak bisa langsung "Coba lagi".

Pengaturan di bagian atas `app.js`:

```js
const LIVES = 3;                    // jumlah nyawa
const TIMEOUT_COSTS_LIFE = false;   // true = "waktu habis" juga mengurangi nyawa
```

**Streak harian (api):** memakai `aset/api.svg`. Satu hari dihitung kalau anak menjawab minimal satu soal hari itu (benar atau salah).

| Keadaan | Tampilan |
|---|---|
| Belum pernah main / bolos lebih dari sehari | api abu-abu, "0 hari", "Main hari ini untuk menyalakan api!" |
| Kemarin main, hari ini belum | api abu-abu dengan angka streak, "Main hari ini supaya api tetap menyala!" |
| Hari ini sudah main | api menyala (oranye). Saat jawaban pertama hari itu: api "pop" dan muncul toast "🔥 3 hari berturut-turut!" |

Api tampil di Map Belajar dan Practice Mode (besar, dengan kalimat penyemangat) serta di layar soal (kecil, di samping hati). Lewat HTML:

```html
<div data-rewards-widget="streak" data-rewards-opsi="label pesan besar"></div>
```

## Aturan koin, streak, dan badge

Semua angka ada di objek `ATURAN` paling atas `rewards.js`.

- Jawaban benar +1 koin. Tiap kelipatan 5 benar berturut-turut: bonus +5.
- Level selesai: bintang × 5 koin.
- Streak: satu hari dihitung kalau anak menjawab minimal satu soal atau main mini-game (jam HP). Bolos sehari, mulai dari 1 lagi.

| Badge | Syarat |
|---|---|
| Langkah Pertama | benar pertama kali |
| Lima Beruntun | 5 benar berturut-turut |
| Rajin 3 Hari | streak 3 hari |
| Bintang Sempurna | 3 bintang di satu level |
| Juara Semua Level | semua level selesai (butuh `levelId` + `totalLevel`) |

## Data yang disimpan (hanya di perangkat)

| Kunci | Isi |
|---|---|
| `localStorage.rewards` | koin, streak, badge, statistik per topik, 300 jawaban terakhir, skor mini-game |
| `localStorage.sound` | `{ "muted": true/false }` |
| `localStorage.parentPin` | hash PIN orang tua |

Tidak ada akun dan tidak ada data anak yang dikirim ke server.

## Halaman orang tua (`parent.html`)

Kunjungan pertama diminta membuat PIN 4 angka. Isinya: ringkasan, topik yang dikuasai dan sering salah (dari 10 jawaban terakhir per topik), grafik 7 hari, tabel per topik (nama topik diambil dari `/api/topics`), badge, dan 15 jawaban terakhir. Bisa ganti PIN dan hapus data. Lupa PIN bisa direset dengan menjawab soal perkalian. PIN ini hanya supaya anak tidak iseng membuka, bukan pengaman data.

## Uji manual di HP sebelum merge

- [ ] Koin, streak, dan badge masih ada setelah refresh
- [ ] Mini-game bisa dimainkan dengan jari dan tidak ada scroll horizontal
- [ ] Mute tersimpan setelah refresh
- [ ] "Bacakan soal" bersuara (suara Bahasa Indonesia tergantung HP)
- [ ] parent.html menampilkan data dari permainan yang barusan dimainkan
