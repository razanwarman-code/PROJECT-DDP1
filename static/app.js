// Frontend latihan matematika. Semua soal & kunci jawaban datang dari server Python.

const $ = (id) => document.getElementById(id);
const MIN_COUNT = 1, MAX_COUNT = 100;
const MIN_TIME = 1, MAX_TIME = 30, DEFAULT_TIME = 20; // batas waktu per soal (detik)
const MIN_LIVES = 1, MAX_LIVES = 10, DEFAULT_LIVES = 3; // nyawa (Practice Mode)
const DIFF_LABEL = { easy: "Easy", normal: "Normal", hard: "Hard" };

// Quest selesai -> kabari anak (hadiahnya diambil di tab Quest)
if (window.Quests) {
  Quests.subscribe((_st, ev) => {
    if (ev && ev.selesai && ev.selesai.length) setTimeout(() => toast("🎁 Quest selesai! Ambil hadiahnya di tab Quest"), 1200);
  });
}

// Streak harian (api) dicatat oleh rewards.js (Orang 3). Suara sudah diputar di check().
if (window.Rewards) {
  Rewards.pengaturan.suaraOtomatis = false;
}

// Pilihan di menu (sebelum mulai). S.* di bawah = sesi kuis yang sedang/baru berjalan.
const P = { topic: null, count: 10, difficulty: "normal", time: DEFAULT_TIME, lives: DEFAULT_LIVES };

const S = { topic: null, count: 10, difficulty: "normal", time: DEFAULT_TIME, lives: null, livesLeft: 0, gameOver: false, qs: [], i: 0, score: 0, locked: false, selected: null, log: [], filter: "all", streak: 0,
  timer: null, run: 0, checking: false, timedOut: false, pendingTimeout: false, repair: false };

// ---------- util ----------
function esc(str) {
  return String(str).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// Teks soal -> HTML. Token {n/d} jadi pecahan bersusun.
function rich(text) {
  return esc(text).replace(
    /\{([^/{}]+)\/([^/{}]+)\}/g,
    (_, n, d) => `<span class="frac"><span class="num">${n}</span><span class="den">${d}</span></span>`
  );
}

// Posisi scroll terakhir tiap tab sidebar (map / home = Practice / akun): { y, done }.
// done = jumlah langkah selesai saat meninggalkan tab; kalau berubah, map kembali ke langkah berikutnya.
const tabScroll = {};
function restoreScroll(y) { requestAnimationFrame(() => window.scrollTo({ top: y, behavior: "instant" })); }

const SCREENS = ["welcome", "auth", "map", "home", "quest", "rank", "akun", "materi", "quiz", "result"];
const NAV_SCREENS = ["map", "home", "quest", "rank", "akun"];

// Header atas (nama + avatar). Koin & streak di sebelah kanan dipasang sendiri oleh rewards.js.
function updateAppbar() {
  const name = Auth.user && Auth.user.name ? Auth.user.name : "Guest";
  $("ab-name").textContent = name;
  $("ab-initial").textContent = name.trim().charAt(0) || "?";
}

function show(name) {
  if (window.Mascot) Mascot.screen(name);
  for (const id of SCREENS) $(id).classList.toggle("hidden", id !== name);
  const card = document.querySelector("main.card");
  card.classList.toggle("plain", name !== "quiz"); // hanya layar soal yang memakai kartu putih
  for (const k of ["map", "home", "quest", "rank", "akun", "materi", "welcome", "auth"]) card.classList.toggle("is-" + k, name === k);
  // header materi / latihan: bar tetap di atas layar (di luar kartu)
  const bar = name === "materi" ? "materi" : name === "quiz" ? "quiz" : null;
  $("materi-bar").classList.toggle("hidden", bar !== "materi");
  $("quiz-bar").classList.toggle("hidden", bar !== "quiz");
  document.body.classList.toggle("has-topbar", !!bar);
  document.body.classList.toggle("bar-materi", bar === "materi");
  document.body.classList.toggle("bar-quiz", bar === "quiz");
  const withNav = NAV_SCREENS.includes(name);
  $("nav").classList.toggle("hidden", !withNav);
  document.body.classList.toggle("has-nav", withNav);
  $("app-bar").classList.toggle("hidden", !withNav);        // header koin & streak tampil di semua tab
  document.body.classList.toggle("has-appbar", withNav);
  if (withNav) updateAppbar();
  MapBg.update(true);   // background ikon tampil di SEMUA layar (sesudah has-nav, supaya lebar layer benar)
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.go === name));
}

function setTheme(t) {
  document.body.classList.remove("correct", "wrong");
  if (t) document.body.classList.add(t);
}

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Terjadi kesalahan");
  return data;
}

// ---------- menu ----------
// Ikon di sisi kanan papan topik (w = lebar gambar asli dalam px). Topik baru tanpa ikon tetap tampil, hanya teks.
const TOPIC_ICONS = {
  "bilangan-bulat":   { file: "ikon_operasi.png",         w: 199 },
  "pecahan":          { file: "ikon_pecahan.png",         w: 293 },
  "persamaan-linear": { file: "ikon_persamaan.png",       w: 266 },
  "pertidaksamaan":   { file: "ikon_pertidaksamaan.png",  w: 244 },
  "persentase":       { file: "ikon_persentase.png",      w: 256 },
  "keliling-luas":    { file: "ikon_luas_keliling.png",   w: 246 },
  "statistika":       { file: "ikon_statistika.png",      w: 266 },
  "pola-bilangan":    { file: "ikon_pola_bilangan.png",   w: 300 },
  "fpb-kpk":          { file: "ikon_kpk_fpb.png",         w: 195 },
};

// ---------- background ikon topik (semua layar): besar, transparan 50%, parallax, mengayun pelan ----------
const MapBg = (() => {
  const root = $("map-bg"), inner = $("map-bg-inner");
  // K = seberapa cepat background bergerak dibanding halaman (1 = ikut scroll, 0 = diam).
  // Makin kecil makin terasa "jauh". Pengguna yang memilih mengurangi animasi mendapat background diam.
  const K = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 0.4;
  let on = false, builtFor = "", raf = 0;

  // pengacak berbiji tetap: susunan ikon selalu sama setiap kali dibuka
  function seeded(a) {
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function build() {
    if (!on) return;
    const vw = root.clientWidth, vh = window.innerHeight;
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - vh);
    const need = Math.ceil(vh + maxScroll * K + 240);          // tinggi yang cukup untuk seluruh perjalanan scroll
    const key = vw + "x" + need;
    if (key === builtFor) return;
    builtFor = key;
    const base = Math.min(300, Math.max(150, vw * 0.3));       // ukuran ikon: besar di layar lebar, ~150px di HP
    const gutter = (vw - document.querySelector("main.card").offsetWidth) / 2;   // ruang kosong di kiri/kanan konten layar ini
    const icons = Object.values(TOPIC_ICONS), rand = seeded(7), sway = seeded(11);   // sway terpisah: susunan ikon tidak berubah
    inner.style.height = need + "px";
    inner.textContent = "";
    const frag = document.createDocumentFragment();
    for (let i = 0, y = -30; y < need; i++, y += base * (0.85 + rand() * 0.4)) {
      const w = base * (0.85 + rand() * 0.4);
      const left = i % 2 === 0;                                  // selang-seling kiri / kanan
      let x;
      if (gutter >= 120) {                                       // layar lebar: ikon tinggal di sisi kiri/kanan jalur
        const lo = left ? -0.1 * w : vw - gutter - 30, hi = left ? gutter + 30 - 0.9 * w : vw - 0.9 * w;
        x = lo + rand() * Math.max(0, hi - lo);
      } else {                                                   // HP: ikon boleh berada di belakang jalur
        x = left ? vw * (-0.05 + rand() * 0.25) : vw * (0.62 + rand() * 0.26);
      }
      const img = new Image();
      img.src = "assets/" + icons[(i * 3) % icons.length].file;  // 3 & 7 saling prima: semua ikon bergantian
      img.alt = ""; img.decoding = "async"; img.draggable = false;
      // miring dasar + ayunan kiri-kanan di porosnya (CSS .map-bg-inner img): tiap ikon beda kecepatan & fase
      img.style.cssText = `left:${x.toFixed(0)}px;top:${y.toFixed(0)}px;width:${w.toFixed(0)}px;` +
                          `--r:${((rand() - 0.5) * 30).toFixed(1)}deg;--amp:${(4 + sway() * 3).toFixed(1)}deg;` +
                          `--dur:${(16 + sway() * 10).toFixed(1)}s;--delay:-${(sway() * 20).toFixed(1)}s`;
      frag.append(img);
    }
    inner.append(frag);
  }

  function frame() {
    raf = 0;
    inner.style.transform = `translate3d(0, ${-Math.round(window.scrollY * K)}px, 0)`;
  }
  function tick() { if (on && !raf) raf = requestAnimationFrame(frame); }

  window.addEventListener("scroll", tick, { passive: true });
  window.addEventListener("resize", () => { builtFor = ""; build(); tick(); });
  new ResizeObserver(build).observe(document.body);            // tinggi halaman berubah (mis. peta selesai dirender)

  return {
    update(visible) {
      on = visible;
      root.classList.toggle("hidden", !visible);
      if (visible) { builtFor = ""; build(); tick(); }
    },
  };
})();

let TOPIC_LIST = [];

async function loadTopics() {
  const box = $("topics");
  try {
    const { topics } = await api("/api/topics");
    TOPIC_LIST = topics;
    renderTopics();
  } catch (e) {
    box.textContent = "Gagal memuat topik. Pastikan server Python sedang berjalan.";
  }
}

// Materi bonus (topik dengan harga) terkunci sampai dibeli dengan koin; sekali dibuka terbuka selamanya.
const bonusTerkunci = (t) => !!(t.bonus && window.Rewards && !Rewards.sudahBuka(t.id));

function renderTopics() {
  const box = $("topics");
  box.innerHTML = "";
  for (const t of TOPIC_LIST) {
    const locked = bonusTerkunci(t);
    const b = document.createElement("button");
    b.type = "button";
    b.className = "topic" + (locked ? " locked" : "");
    b.setAttribute("aria-pressed", "false");
    const ico = TOPIC_ICONS[t.id];
    b.innerHTML =
      `<picture><source media="(max-width: 560px)" srcset="assets/papan_mobile.png"><img class="t-plank" src="assets/papan.png" alt="" width="1003" height="200"></picture>` +
      `<picture><source media="(max-width: 560px)" srcset="assets/papan_mobile_hover.png?v=2"><img class="t-plank-hover" src="assets/papan_hover.png" alt="" width="1019" height="216"></picture>` +
      `<span class="t-text"><span class="t-title">${esc(t.title)}${t.bonus ? ' <small class="t-tag">BONUS</small>' : ""}</span><span class="t-desc">${esc(t.desc)}</span></span>` +
      (ico ? `<img class="t-ico" src="assets/${ico.file}" alt="" style="--iw:${ico.w}" width="${ico.w}">` : "") +
      (locked ? `<span class="t-lock"><img src="assets/gembok.svg" alt="" width="40" height="40"><b>${t.bonus.harga} koin</b></span>` : "");
    if (locked) b.setAttribute("aria-label", `${t.title}, terkunci. Buka dengan ${t.bonus.harga} koin`);
    b.onclick = () => (locked ? openBuy(t) : selectTopic(t, b));
    box.appendChild(b);
  }
}

// Gembok ikut berubah kalau materi dibuka dari mana pun (mis. tab lain)
if (window.Rewards) Rewards.subscribe((_s, ev) => { if (ev && (ev.jenis === "buka" || ev.jenis === "sinkron") && TOPIC_LIST.length) renderTopics(); });

// Dialog beli materi bonus
let buyTopic = null;
function openBuy(t) {
  buyTopic = t;
  const koin = Rewards.getState().koin, harga = t.bonus.harga, kurang = harga - koin;
  $("buy-judul").textContent = t.title;
  $("buy-teks").innerHTML = kurang > 0
    ? `Koinmu <b>${koin}</b>, belum cukup untuk membuka materi ini (<b>${harga} koin</b>). Kurang <b>${kurang} koin</b> lagi. Kerjakan quest dan latihan untuk mengumpulkan koin!`
    : `Buka <b>${esc(t.title)}</b> dengan <b>${harga} koin</b>? Koinmu sekarang <b>${koin}</b>. Sekali dibuka, materi ini terbuka selamanya.`;
  $("buy-ok").classList.toggle("hidden", kurang > 0);
  $("buy-batal").textContent = kurang > 0 ? "Oke" : "Nanti dulu";
  $("buy").classList.remove("hidden");
  (kurang > 0 ? $("buy-batal") : $("buy-ok")).focus();
}
function closeBuy() { $("buy").classList.add("hidden"); buyTopic = null; }
$("buy-batal").onclick = closeBuy;
$("buy").addEventListener("click", (e) => { if (e.target === $("buy")) closeBuy(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("buy").classList.contains("hidden")) closeBuy(); });
$("buy-ok").onclick = () => {
  const t = buyTopic;
  if (!t) return;
  const r = Rewards.buka(t.id, t.bonus.harga);
  closeBuy();
  if (!r.ok) return toast("Koinmu belum cukup");
  renderTopics();
  const btn = [...$("topics").querySelectorAll(".topic")][TOPIC_LIST.findIndex((x) => x.id === t.id)];
  if (btn) { selectTopic(t, btn); btn.scrollIntoView({ block: "center", behavior: "smooth" }); }
  toast(`🔓 ${t.title} terbuka!`);
};

// ---------- pengaturan Practice Mode: topik, jumlah soal, kesulitan, waktu ----------
function selectTopic(topic, btn) {
  P.topic = topic;
  for (const b of $("topics").querySelectorAll(".topic")) {
    const on = b === btn;
    b.classList.toggle("selected", on); // tampil seperti saat di-hover
    b.setAttribute("aria-pressed", on);
  }
  updateSetup();
}

// Tiga isian angka di papan Pengaturan. Semuanya bilangan bulat dalam rentang min..max; selain itu dianggap tidak valid.
const FIELDS = {
  count: { min: MIN_COUNT, max: MAX_COUNT, def: 10,            digits: 3, name: "Jumlah soal", unit: "" },
  time:  { min: MIN_TIME,  max: MAX_TIME,  def: DEFAULT_TIME,  digits: 2, name: "Waktu",       unit: " detik" },
  lives: { min: MIN_LIVES, max: MAX_LIVES, def: DEFAULT_LIVES, digits: 2, name: "Nyawa",       unit: "" },
};

// Nilai isian, atau null kalau kosong / di luar rentang.
function readField(key) {
  const f = FIELDS[key];
  const v = $(key).value.trim();
  if (!new RegExp(`^\\d{1,${f.digits}}$`).test(v)) return null;
  const n = Number(v);
  return n >= f.min && n <= f.max ? n : null;
}

function updateSetup() {
  for (const [key, f] of Object.entries(FIELDS)) {
    const n = readField(key);
    const bad = n === null;
    $(key + "-field").classList.toggle("invalid", bad);
    $(key).setAttribute("aria-invalid", bad);
    $(key + "-hint").textContent = bad ? `${f.name} harus ${f.min}-${f.max}${f.unit}!` : "";
    P[key] = n;
  }
  $("start-hint").classList.toggle("hidden", !!P.topic);
  $("btn-start").disabled = P.count === null || P.time === null || P.lives === null || !P.topic;
}

// Tombol - dan +: geser 1 angka (tahan untuk mengulang). Isian kosong/tidak valid -> mulai dari nilai bawaan.
function stepField(key, d) {
  const f = FIELDS[key];
  const raw = $(key).value.trim();
  const n = /^\d+$/.test(raw) ? Math.min(f.max, Math.max(f.min, Number(raw) + d)) : f.def;
  $(key).value = String(n);
  updateSetup();
}

function startFromMenu() {
  if (!P.topic || P.count === null || P.time === null || P.lives === null) return;
  startTopic(P.topic, { origin: "practice", count: P.count, difficulty: P.difficulty, time: P.time, lives: P.lives });
}

// opts: origin ("practice" | "map"), node (langkah map), count, difficulty (easy|normal|hard; kosong = naik bertahap), time (detik; kosong = aturan bawaan), lives (nyawa; kosong = tanpa nyawa)
async function startTopic(topic, opts = {}) {
  const o = { count: 10, difficulty: null, time: null, lives: null, ...opts };
  if (!$("home").classList.contains("hidden")) tabScroll.home = { y: window.scrollY, done: 0 };  // posisi menu Practice
  const startBtn = $("btn-start");
  startBtn.disabled = true; // cegah klik ganda selama soal dimuat
  try {
    const data = await api(`/api/questions?topic=${encodeURIComponent(topic.id)}&count=${o.count}` +
      (o.difficulty ? `&difficulty=${encodeURIComponent(o.difficulty)}` : ""));
    S.count = o.count;
    S.difficulty = o.difficulty;
    S.time = o.time;
    S.lives = o.lives;          // null = tanpa nyawa (Map Belajar)
    S.livesLeft = o.lives || 0;
    S.gameOver = false;
    S.topic = topic;
    S.opts = opts;
    S.repair = false;
    S.origin = opts.origin || "practice";   // kembali ke map atau ke Practice Mode
    S.node = opts.node || null;             // langkah di Map Belajar (null kalau dari Practice)
    S.qs = data.questions;
    S.i = 0;
    S.score = 0;
    S.log = [];
    S.filter = "all";
    S.streak = 0;
    S.run++;
    updateStreak(false);
    renderHearts();
    const name = o.name || topic.title;   // nama yang tampil di header (title asli tetap dipakai untuk riwayat)
    $("topic-kind").textContent = o.node && o.node.timed ? "Review" : "Latihan";
    $("topic-title").textContent = name;
    // Practice Mode: tingkat kesulitan ditampilkan sebagai tombol bergambar (Easy / Normal / Hard) di header
    const dImg = $("topic-diff");
    if (o.difficulty) {
      dImg.src = `assets/diff_${o.difficulty}.png`;
      dImg.alt = `Tingkat kesulitan: ${DIFF_LABEL[o.difficulty]}`;
    }
    dImg.classList.toggle("hidden", !o.difficulty);
    show("quiz");
    fitOneLine($("topic-title"));
    renderQuestion();
  } catch (e) {
    alert(e.message);
  } finally {
    updateSetup(); // aktifkan lagi tombol Mulai sesuai isian menu
  }
}

function goMenu() {
  S.run++;
  stopTimer();
  setTheme("");
  if (S.origin === "map") return showMap();
  // topik dipilih ulang tiap kali; jumlah soal, kesulitan & waktu dibiarkan seperti terakhir
  P.topic = null;
  for (const b of $("topics").querySelectorAll(".topic")) {
    b.classList.remove("selected");
    b.setAttribute("aria-pressed", "false");
  }
  updateSetup();
  show("home");
  if (tabScroll.home) restoreScroll(tabScroll.home.y);   // kembali ke posisi menu Practice sebelum mulai soal
}

// ---------- nyawa ----------
// Salah menjawab atau waktu habis = -1 nyawa. Nyawa habis -> langsung ke hasil akhir.
function heartsLabel() {
  $("hearts").setAttribute("aria-label", `Nyawa tersisa ${S.livesLeft} dari ${S.lives}`);
}

function renderHearts() {
  const box = $("hearts");
  box.innerHTML = "";
  box.classList.toggle("hidden", S.lives === null);
  if (S.lives === null) return;
  for (let i = 0; i < S.lives; i++) {
    const h = new Image();
    h.className = "heart" + (i >= S.livesLeft ? " lost" : "");
    h.src = "assets/nyawa.png";
    h.alt = "";
    h.width = 64; h.height = 53;
    box.appendChild(h);
  }
  heartsLabel();
}

function loseLife() {
  if (S.lives === null) return;
  S.livesLeft = Math.max(0, S.livesLeft - 1);
  const h = $("hearts").children[S.livesLeft];   // hati paling kanan yang masih penuh
  if (h) h.classList.add("lost", "breaking");
  heartsLabel();
  if (S.livesLeft === 0) S.gameOver = true;
}

// ---------- streak ----------
// Tampil mulai ×2. Setiap bertambah: pulse kecil (skala naik lalu kembali normal).
function updateStreak(grew) {
  const el = $("streak");
  if (!el) return;
  if (S.streak < 2) {
    el.classList.add("hidden");
    return;
  }
  el.querySelector(".streak-num").textContent = `×${S.streak}`;
  el.classList.toggle("mega", S.streak >= 5); // streak 5+: desain bintang
  el.classList.remove("hidden");
  if (grew) {
    el.classList.remove("pulse");
    void el.offsetWidth; // restart animasi
    el.classList.add("pulse");
  }
}

// ---------- timer ----------
// Practice Mode: batas waktu per soal dipilih pemain di menu (S.time, 1-30 detik).
const TIME_LIMIT = 20, TIME_LIMIT_LONG = 30; // bawaan Review (soal bertimer) di Map Belajar (soal panjang 30 detik)
const WARN_AT = 5;           // detik terakhir: lingkaran merah (maksimal sepertiga dari batas waktu)

function stopTimer() {
  if (S.timer) { clearInterval(S.timer); S.timer = null; }
}

function drawTimer(left, total) {
  const el = $("timer");
  if (!el) return;
  const low = left <= Math.min(WARN_AT, total / 3);
  const deg = (1 - left / total) * 360; // lingkaran terisi searah jarum jam
  $("timer-fill").style.background =
    `conic-gradient(from 0deg at var(--cx) var(--cy), ${low ? "#ef4444" : "#fca5a5"} ${deg}deg, transparent 0)`;
  $("timer-n").textContent = Math.ceil(left);
  el.classList.toggle("low", low);
}

function startTimer(total) {
  stopTimer();
  const end = Date.now() + total * 1000;
  const tick = () => {
    const left = Math.max(0, end - Date.now()) / 1000;
    drawTimer(left, total);
    if (left <= 0) { stopTimer(); onTimeout(); }
  };
  S.timer = setInterval(tick, 50);
  tick();
}

let toastTimer = null;
function toast(msg) {
  const t = $("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 1800);
}

// Waktu habis: soal dicatat "tidak terjawab", lalu lanjut ke soal berikutnya
async function onTimeout() {
  if (S.locked || S.timedOut) return;
  if (S.checking) { S.pendingTimeout = true; return; } // jawabanmu sedang diperiksa, tunggu hasilnya
  S.timedOut = true;
  S.locked = true;
  stopTimer();
  const run = S.run;
  const q = S.qs[S.i];
  let info = {};
  try {
    info = await api("/api/reveal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: q.id }),
    });
  } catch (e) { /* tetap lanjut, tanpa kunci */ }
  if (run !== S.run) return; // pemain sudah kembali ke menu
  S.log.push({
    status: "timeout",
    correct: false,
    prompt: q.prompt,
    yourAnswer: null,
    correctAnswer: info.answer_text ? rich(info.answer_text) : "—",
    steps: info.steps || [],
  });
  S.streak = 0;
  updateStreak(false);
  loseLife();
  if (S.gameOver) {
    toast("⏰ Waktu habis! 💔 Nyawa habis");
    return showResult();
  }
  toast("⏰ Waktu habis!");
  if (window.Mascot) Mascot.waktu();
  next();
}

// ---------- soal ----------
function hideFeedback() {
  const fb = $("feedback");
  fb.className = "feedback hidden";
  fb.innerHTML = "";
}

function showFeedback(kind, html) {
  const fb = $("feedback");
  fb.className = `feedback ${kind}`;
  fb.innerHTML = html;
}

function renderQuestion() {
  const q = S.qs[S.i];
  S.locked = false;
  S.timedOut = false;
  S.pendingTimeout = false;
  S.checking = false;
  S.selected = null;
  setTheme("");
  hideFeedback();

  $("progress-text").textContent = `${S.i + 1}/${S.qs.length}`;
  $("bar-fill").style.width = `${(S.i / S.qs.length) * 100}%`;
  $("prompt").innerHTML = `<span class="prompt-in">${rich(q.prompt)}</span>`;
  $("btn-check").classList.remove("hidden");
  $("btn-check").disabled = true;
  $("btn-next").classList.add("hidden");

  const area = $("answer-area");
  area.innerHTML = "";

  if (q.type === "choice") {
    q.options.forEach((opt, idx) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "option note " + NOTES[idx % NOTES.length].side;
      b.innerHTML = noteInner(NOTES[idx % NOTES.length], `<span class="note-txt">${rich(opt)}</span>`);
      b.onclick = () => {
        if (S.locked) return;
        S.selected = idx;
        [...area.children].forEach((c) => c.classList.remove("selected"));
        b.classList.add("selected");
        $("btn-check").disabled = false;
      };
      area.appendChild(b);
    });
  } else {
    const inp = document.createElement("input");
    inp.type = "text";
    inp.id = "answer-input";
    inp.autocomplete = "off";
    inp.spellcheck = false;
    inp.placeholder = q.placeholder || "Jawabanmu";
    inp.oninput = () => {
      $("btn-check").disabled = inp.value.trim() === "";
      if (!S.locked) hideFeedback();
    };
    const wrap = document.createElement("div");
    wrap.className = "note ans " + NOTES[3].side;
    wrap.innerHTML = noteInner(NOTES[3], "");
    wrap.appendChild(inp);
    area.appendChild(wrap);
    inp.focus({ preventScroll: true });
  }
  fitPrompt();
  if (S.origin === "map" && !(S.node && S.node.timed)) {   // latihan biasa di Map Belajar: tanpa timer; Review: pakai timer
    stopTimer();
    $("timer").classList.add("hidden");
  } else {
    $("timer").classList.remove("hidden");
    startTimer(S.time || (q.prompt.length > 45 ? TIME_LIMIT_LONG : TIME_LIMIT));
  }
}

// Note kuning (aset dari user). x,y = pojok badan kuning pada gambar; side = sisi titik-titik.
const NOTES = [
  { src: "note_1.png", w: 644, h: 123, x: 35, y: 32, side: "side-r" },
  { src: "note_2.png", w: 631, h: 114, x: 6,  y: 6,  side: "side-l" },
  { src: "note_3.png", w: 635, h: 106, x: 25, y: 15, side: "side-r" },
  { src: "note_4.png", w: 620, h: 117, x: 6,  y: 26, side: "side-l" },
];
const NOTE_BW = 599, NOTE_BH = 81; // ukuran badan kuning yang sama di semua note
function noteInner(n, inner) {
  const st = `--ix:${(-n.x / NOTE_BW * 100).toFixed(3)}%;--iy:${(-n.y / NOTE_BH * 100).toFixed(3)}%;--iw:${(n.w / NOTE_BW * 100).toFixed(3)}%`;
  return `<img class="note-img" src="assets/${n.src}" alt="" style="${st}">` + inner;
}

// Soal cerita panjang: kecilkan huruf sampai muat di papan
function fitPrompt() {
  fitText($("prompt"));
}
function fitText(box) {
  const inner = box && box.firstElementChild;
  if (!inner || !box.clientWidth) return;
  let size = Math.min(52, box.clientHeight * 0.62);
  const MIN = 11;
  box.style.fontSize = size + "px";
  while (size > MIN && (inner.offsetHeight > box.clientHeight || inner.scrollWidth > box.clientWidth + 1)) {
    size -= 1;
    box.style.fontSize = size + "px";
  }
}
// Judul di header: satu baris; kecilkan huruf kalau terlalu panjang (mis. "Jajar Genjang & Trapesium")
function fitOneLine(el, max = 26, min = 14) {
  if (!el || !el.clientWidth) return;
  let size = max;
  el.style.fontSize = size + "px";
  while (size > min && el.scrollWidth > el.clientWidth) { size -= 1; el.style.fontSize = size + "px"; }
}
window.addEventListener("resize", () => {
  if (!$("quiz-bar").classList.contains("hidden")) fitOneLine($("topic-title"));
  if (!$("materi-bar").classList.contains("hidden")) fitOneLine($("materi-title"));
});
window.addEventListener("resize", fitPrompt);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitPrompt);

async function check() {
  if (S.locked) return;
  const q = S.qs[S.i];
  const answer = q.type === "choice" ? S.selected : $("answer-input").value;
  if (answer === null || answer === "") return;

  $("btn-check").disabled = true;
  let res;
  S.checking = true;
  try {
    res = await api("/api/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: q.id, answer }),
    });
  } catch (e) {
    S.checking = false;
    if (S.pendingTimeout) { S.pendingTimeout = false; return onTimeout(); }
    showFeedback("warn", esc(e.message));
    $("btn-check").disabled = false;
    return;
  }
  S.checking = false;

  // Belum bisa dinilai: biarkan siswa memperbaiki
  if (S.pendingTimeout && (res.status === "invalid" || res.status === "not_simplified")) {
    S.pendingTimeout = false;
    return onTimeout(); // waktu habis saat jawaban belum bisa dinilai
  }
  if (res.status === "invalid") {
    showFeedback("warn", "Jawabanmu belum bisa dibaca. Contoh penulisan: <b>3</b>, <b>-5</b>, <b>1/2</b>, <b>0,5</b>, <b>1 1/2</b>.");
    $("btn-check").disabled = false;
    return;
  }
  if (res.status === "not_simplified") {
    showFeedback("warn", "<b>Hampir!</b> Nilainya sudah benar, tapi pecahannya belum disederhanakan. Coba sederhanakan lagi.");
    $("btn-check").disabled = false;
    return;
  }

  // Benar / salah -> kunci soal, ubah warna layar
  S.locked = true;
  S.pendingTimeout = false;
  stopTimer();
  if (res.correct) S.score++;
  S.streak = res.correct ? S.streak + 1 : 0;
  updateStreak(res.correct);
  S.log.push({
    status: res.correct ? "correct" : "wrong",
    prompt: q.prompt,
    qobj: q,   // dipakai tombol "Ulangi soal yang salah"
    yourAnswer: q.type === "choice" ? rich(q.options[answer]) : esc(String(answer).trim()),
    correctAnswer: rich(res.answer_text),
    steps: res.steps || [],
    correct: res.correct,
  });
  setTheme(res.correct ? "correct" : "wrong");
  if (!res.correct) loseLife();
  // Suara jawaban benar / salah (sound.js, Orang 3)
  if (window.Sound) { if (res.correct) Sound.benar(); else Sound.salah(); }
  if (window.Mascot) { if (res.correct) Mascot.benar("", S.streak); else Mascot.salah(); }
  // Streak harian: jawaban pertama hari ini menyalakan api
  if (window.Rewards && !S.repair) {   // soal perbaikan tidak menambah statistik & koin jawaban
    const r = Rewards.onAnswer(res.correct, S.topic.title || S.topic.id);
    if (r && r.hariBaru) {
      setTimeout(() => toast(r.streak > 1 ? `🔥 ${r.streak} hari berturut-turut!` : "🔥 Api streak menyala! Main lagi besok ya"), 400);
    }
  }

  const steps = (res.steps || []).map((x) => `<li>${rich(x)}</li>`).join("");
  if (res.correct) {
    showFeedback("ok", `<div class="fb-title">Benar! 🎉</div>
      <details><summary>Lihat pembahasan</summary><ol>${steps}</ol></details>`);
  } else {
    showFeedback("bad", `<div class="fb-title">Belum tepat</div>
      Jawaban yang benar: <strong>${rich(res.answer_text)}</strong>
      <ol>${steps}</ol>`);
  }

  // Tandai pilihan ganda / kunci input
  if (q.type === "choice") {
    [...$("answer-area").children].forEach((c, idx) => {
      c.disabled = true;
      // pilihanmu: hijau jika benar, merah jika salah; jawaban yang benar selalu hijau
      if (idx === res.correct_index) c.classList.add("is-correct");
      else if (idx === S.selected) c.classList.add("is-wrong");
    });
  } else {
    $("answer-input").disabled = true;
  }

  $("btn-check").classList.add("hidden");
  const next = $("btn-next");
  next.textContent = S.gameOver || S.i === S.qs.length - 1 ? "Lihat hasil" : "Lanjut";
  next.classList.remove("hidden");
  next.focus({ preventScroll: true });   // jangan menggulir ke bawah: animasi hati & papan soal tetap terlihat
  if (S.gameOver) {   // nyawa habis: beri waktu sebentar melihat hati pecah & jawaban benar, lalu otomatis ke hasil
    toast("💔 Nyawa habis!");
    const run = S.run;
    setTimeout(() => {
      if (run === S.run && S.gameOver && !$("quiz").classList.contains("hidden")) showResult();
    }, 2200);
  }
}

function next() {
  if (S.gameOver) return showResult();
  S.i++;
  if (S.i >= S.qs.length) return showResult();
  renderQuestion();
}

// ---------- hasil ----------
function showResult() {
  stopTimer();
  setTheme("");
  $("bar-fill").style.width = "100%";
  const total = S.qs.length;
  const nOk = S.score;
  const nBad = S.log.filter((x) => x.status === "wrong").length;
  const nSkip = total - nOk - nBad;   // waktu habis + soal yang belum sempat dikerjakan (nyawa habis)
  $("rb-ok").textContent = `${nOk} Benar`;
  $("rb-bad").textContent = `${nBad} Salah`;
  $("rb-skip").textContent = `${nSkip} Tidak Terjawab`;
  $("ring").setAttribute("aria-label", `Skor ${nOk} dari ${total}`);
  S.filter = "all";
  const msg = $("pass-msg");
  if (S.node) {   // latihan dari Map Belajar: lulus kalau benar >= PASS
    const pass = nOk >= PASS;
    if (pass) markDone(S.node.id);
    msg.textContent = pass ? "Lulus! Langkah berikutnya sudah terbuka 🎉" : `Butuh minimal ${PASS} benar untuk lanjut. Coba lagi ya!`;
    msg.classList.remove("hidden");
  } else if (S.gameOver) {
    msg.textContent = "Nyawamu habis 💔 Soal yang belum sempat dikerjakan dihitung tidak terjawab.";
    msg.classList.remove("hidden");
  } else {
    msg.classList.add("hidden");
  }
  if (!S.repair) Auth.record({ topic: S.topic.title, difficulty: S.node ? null : S.difficulty, correct: nOk, total,
    mode: S.node ? (S.node.timed ? "review" : "map") : "practice" });   // riwayat per akun (diabaikan kalau belum login)
  // Bonus usaha: kuis dikerjakan sampai habis (+koin), atau soal salah berhasil diperbaiki (+koin)
  const bonus = $("bonus-msg");
  bonus.classList.add("hidden");
  if (window.Rewards) {
    const got = S.repair ? Rewards.onPerbaikan(nOk) : Rewards.onKuisSelesai({ dijawab: S.log.length, total, gameOver: S.gameOver });
    if (got.koin > 0) {
      bonus.textContent = S.repair ? `🔧 +${got.koin} koin karena kamu memperbaiki soal yang salah!` : `⭐ +${got.koin} koin bonus karena menyelesaikan semua soal!`;
      bonus.classList.remove("hidden");
    }
  }
  if (window.Quests && !S.repair) Quests.onKuisSelesai({ dijawab: nOk + nBad });   // quest "selesaikan kuis"
  const salahLagi = S.log.filter((x) => x.status === "wrong" && x.qobj).length;
  $("btn-repair").classList.toggle("hidden", salahLagi === 0);
  $("btn-repair").textContent = `Ulangi ${salahLagi} soal yang salah`;
  show("result");
  if (window.Mascot) Mascot.hasil(total ? Math.round((nOk / total) * 100) : 0);
  window.scrollTo(0, 0);
  animateRing(nOk, nBad, nSkip, total);
  try { renderReview(); } catch (e) { console.error(e); }
}

// Donat: hijau = benar, merah = salah, kuning = tidak terjawab. Terisi searah jarum jam.
const RING_COLORS = { ok: "#038907", bad: "#ba3d3d", skip: "#d4c52a", track: "#e5e7eb" };
let ringRaf = null;

function drawRing(t, ok, bad, skip, total) {
  const limit = t * 360;
  const stops = [];
  let start = 0;
  for (const [n, color] of [[ok, RING_COLORS.ok], [bad, RING_COLORS.bad], [skip, RING_COLORS.skip]]) {
    if (!n) continue;
    const end = start + (n / total) * 360;
    const a = Math.min(start, limit), b = Math.min(end, limit);
    if (b > a) stops.push(`${color} ${a}deg ${b}deg`);
    start = end;
  }
  if (limit < 360) stops.push(`${RING_COLORS.track} ${limit}deg 360deg`);
  $("ring").style.background = `conic-gradient(${stops.join(", ")})`;
  $("ring-pct").textContent = `${Math.round(t * (ok / total) * 100)}%`;
}

function animateRing(ok, bad, skip, total) {
  cancelAnimationFrame(ringRaf);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return drawRing(1, ok, bad, skip, total);
  const t0 = performance.now(), dur = 1000;
  const frame = (now) => {
    const x = Math.min(1, (now - t0) / dur);
    drawRing(1 - Math.pow(1 - x, 3), ok, bad, skip, total); // ease-out
    if (x < 1) ringRaf = requestAnimationFrame(frame);
  };
  ringRaf = requestAnimationFrame(frame);
}

// Review: semua soal beserta jawabanmu, jawaban benar, dan pembahasan
function renderReview() {
  const tabs = $("review-filter");
  const list = $("review-list");
  if (!tabs || !list) return; // index.html lama (cache): lewati review

  const count = (st) => S.log.filter((x) => x.status === st).length;
  tabs.innerHTML = "";
  [["all", "Semua", S.log.length], ["correct", "Benar", count("correct")],
   ["wrong", "Salah", count("wrong")], ["timeout", "Tidak Terjawab", count("timeout")]].forEach(([key, label, n]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `pill pill-${key}` + (S.filter === key ? " active" : "");
    b.innerHTML = `${label} <span class="pill-n">${n}</span>`;
    b.onclick = () => { S.filter = key; renderReview(); };
    tabs.appendChild(b);
  });

  list.innerHTML = "";
  const items = S.log
    .map((x, n) => ({ ...x, n }))
    .filter((x) => S.filter === "all" || x.status === S.filter);
  if (!items.length) {
    const empty = { wrong: "Tidak ada jawaban yang salah. Mantap! 🎉", correct: "Belum ada jawaban yang benar.",
                    timeout: "Semua soal terjawab tepat waktu. 👍" };
    list.innerHTML = `<p class="r-empty">${empty[S.filter] || ""}</p>`;
    return;
  }
  for (const x of items) {
    const el = document.createElement("article");
    el.className = `r-card ${{ correct: "r-ok", wrong: "r-bad", timeout: "r-timeout" }[x.status]}`;
    const steps = x.steps.map((t) => `<li>${rich(t)}</li>`).join("");
    el.innerHTML = `
      <div class="r-num">${x.n + 1}</div>
      <div class="r-body">
        <div class="r-prompt">${rich(x.prompt)}</div>
        ${x.status === "timeout"
          ? `<div class="r-ans skip"><span class="r-ico">⏰</span> Tidak dijawab (waktu habis)</div>`
          : `<div class="r-ans ${x.correct ? "ok" : "bad"}"><span class="r-ico">${x.correct ? "✓" : "✗"}</span> Jawabanmu: <strong>${x.yourAnswer}</strong></div>`}
        ${x.correct ? "" : `<div class="r-ans ok"><span class="r-ico">✓</span> Jawaban benar: <strong>${x.correctAnswer}</strong></div>`}
        <button type="button" class="r-toggle" aria-expanded="false">Lihat pembahasan <span class="chev">▾</span></button>
        <div class="r-steps hidden"><ol>${steps}</ol></div>
      </div>`;
    const btn = el.querySelector(".r-toggle");
    const box = el.querySelector(".r-steps");
    btn.onclick = () => {
      const open = box.classList.toggle("hidden") === false;
      btn.setAttribute("aria-expanded", open);
      btn.classList.toggle("open", open);
    };
    list.appendChild(el);
  }
}

// ---------- event ----------
$("btn-check").onclick = check;
$("btn-next").onclick = next;
$("btn-back").onclick = goMenu;
$("btn-menu").onclick = goMenu;
$("btn-retry").onclick = () => startTopic(S.topic, S.opts);
$("btn-repair").onclick = startRepair;

// Ulangi soal yang tadi dijawab salah (soal yang sama; waktu habis tidak ikut karena soalnya sudah ditutup server)
function startRepair() {
  const qs = S.log.filter((x) => x.status === "wrong" && x.qobj).map((x) => x.qobj);
  if (!qs.length) return;
  S.qs = qs;
  S.count = qs.length;
  S.node = null;            // perbaikan tidak mengubah progres Map Belajar
  S.repair = true;
  S.livesLeft = S.lives || 0;
  S.gameOver = false;
  S.i = 0; S.score = 0; S.log = []; S.filter = "all"; S.streak = 0;
  S.run++;
  updateStreak(false);
  renderHearts();
  $("topic-title").textContent = `Perbaiki: ${S.topic.title}`;
  show("quiz");
  renderQuestion();
}
$("btn-start").onclick = startFromMenu;

// Jumlah soal / waktu / nyawa: hanya angka (maks. sesuai FIELDS); Enter = Mulai
for (const [key, f] of Object.entries(FIELDS)) {
  $(key).addEventListener("input", (e) => {
    e.target.value = e.target.value.replace(/\D/g, "").slice(0, f.digits);
    updateSetup();
  });
  $(key).addEventListener("keydown", (e) => {
    if (e.key === "Enter") startFromMenu();
  });
}

// Tombol - / +: klik sekali = 1 langkah; ditahan = berulang. (Keyboard: Enter/Space memicu klik biasa.)
for (const b of document.querySelectorAll(".step")) {
  const key = b.dataset.field, d = Number(b.dataset.d);
  let t1 = null, t2 = null;
  const stop = () => { clearTimeout(t1); clearInterval(t2); t1 = t2 = null; };
  b.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    stepField(key, d);
    t1 = setTimeout(() => { t2 = setInterval(() => stepField(key, d), 80); }, 400);
  });
  for (const ev of ["pointerup", "pointerleave", "pointercancel", "blur"]) b.addEventListener(ev, stop);
  b.addEventListener("click", (e) => { if (e.detail === 0) stepField(key, d); });
}

// Tingkat kesulitan: pilih satu dari Easy / Normal / Hard
for (const b of $("difficulty").querySelectorAll(".diff-btn")) {
  b.onclick = () => {
    P.difficulty = b.dataset.level;
    for (const o of $("difficulty").querySelectorAll(".diff-btn")) {
      const on = o === b;
      o.classList.toggle("active", on);
      o.setAttribute("aria-checked", on);
    }
  };
}
updateSetup();

// Enter: periksa jawaban / lanjut ke soal berikutnya
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.target.tagName === "BUTTON") return;
  if ($("quiz").classList.contains("hidden") || S.timedOut) return;
  if (S.locked) next();
  else if (!$("btn-check").disabled) check();
});

loadTopics();


// ---------- goyang miring kiri-kanan saat hover (meniru tombol Back di video referensi) ----------
// Amplitudo naik halus saat kursor masuk dan turun halus saat keluar; gerakan sinus ±amp derajat, periode 2 detik.
(function () {
  const SEL = ".link, .img-btn, .nav-btn, .primary, .topic, .option, .pill, .r-toggle, .r-card, .rb";
  const PERIOD = 2000, EASE_MS = 250;
  // Dicek setiap kali kursor masuk (bukan sekali saat halaman dimuat), supaya tetap benar kalau kemampuan hover berubah
  // di tengah jalan, mis. DevTools mode mobile lalu kembali ke desktop, atau mouse dicolok/dilepas.
  const mqHover = matchMedia("(hover: hover) and (pointer: fine)");
  const mqReduce = matchMedia("(prefers-reduced-motion: reduce)");
  const swayOn = () => mqHover.matches && !mqReduce.matches;

  const active = new Map(); // elemen -> {amp, target, max, t0, last}
  let raf = null;

  function tick(now) {
    for (const [el, st] of active) {
      const dt = now - st.last;
      st.last = now;
      st.amp += (st.target - st.amp) * (1 - Math.exp(-dt / EASE_MS));
      const angle = st.amp * Math.sin((2 * Math.PI * (now - st.t0)) / PERIOD);
      el.style.rotate = `${angle.toFixed(3)}deg`;
      if (!el.isConnected || (st.target === 0 && st.amp < 0.01)) {
        el.style.removeProperty("rotate");
        active.delete(el);
      }
    }
    raf = active.size ? requestAnimationFrame(tick) : null;
  }

  function start(el) {
    if (el.disabled) return;
    const max = parseFloat(getComputedStyle(el).getPropertyValue("--sway-amp")) ||
                parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sway-deg")) || 2.5;
    const now = performance.now();
    const st = active.get(el);
    if (st) { st.target = max; st.max = max; return; }
    active.set(el, { amp: 0, target: max, max, t0: now, last: now });
    if (!raf) raf = requestAnimationFrame(tick);
  }

  function stop(el) {
    const st = active.get(el);
    if (st) st.target = 0;
  }

  document.addEventListener("mouseover", (e) => {
    if (!swayOn()) return;
    const el = e.target.closest(SEL);
    if (el && !el.contains(e.relatedTarget)) start(el);
  });
  document.addEventListener("mouseout", (e) => {
    const el = e.target.closest(SEL);
    if (el && !el.contains(e.relatedTarget)) stop(el);
  });
})();


// =====================================================================
// MAP BELAJAR (jalur seperti Duolingo) + materi + progres
// =====================================================================
const PASS = 7; // latihan lulus kalau benar minimal 7 dari 10

const M = (id, key, label) => ({ id: `${id}-m`, type: "materi", materi: key, label });
const L = (id, topic, label) => ({ id: `${id}-l`, type: "latihan", topic, label });
// Review: soal campuran satu topik, dikerjakan dengan timer (20 detik per soal). Namanya = nama topik (lihat renderMap)
const BOSS = (topic) => ({ id: topic, type: "latihan", topic, timed: true, label: "Review" });
const SECTIONS = [
  { title: "Operasi Bilangan Bulat", nodes: [
    { id: "tambah-m", type: "materi", materi: "tambah", label: "Penjumlahan" },
    { id: "tambah-l", type: "latihan", topic: "bb-tambah", label: "Penjumlahan" },
    { id: "tambah-h", type: "latihan", topic: "bb-hilang-tambah", label: "Penjumlahan (cari ?)" },
    { id: "kurang-m", type: "materi", materi: "kurang", label: "Pengurangan" },
    { id: "kurang-l", type: "latihan", topic: "bb-kurang", label: "Pengurangan" },
    { id: "kurang-h", type: "latihan", topic: "bb-hilang-kurang", label: "Pengurangan (cari ?)" },
    { id: "kali-m", type: "materi", materi: "kali", label: "Perkalian" },
    { id: "kali-l", type: "latihan", topic: "bb-kali", label: "Perkalian" },
    { id: "kali-h", type: "latihan", topic: "bb-hilang-kali", label: "Perkalian (cari ?)" },
    { id: "bagi-m", type: "materi", materi: "bagi", label: "Pembagian" },
    { id: "bagi-l", type: "latihan", topic: "bb-bagi", label: "Pembagian" },
    { id: "bagi-h", type: "latihan", topic: "bb-hilang-bagi", label: "Pembagian (cari ?)" },
    BOSS("bb-boss"),
  ] },
  { title: "Pecahan", nodes: [
    M("pc-senilai", "pc-senilai", "Pecahan Senilai"), L("pc-senilai", "pc-senilai", "Pecahan Senilai"),
    M("pc-tk", "pc-tk", "Tambah & Kurang"), L("pc-tk", "pc-tambah-kurang", "Tambah & Kurang"),
    M("pc-kali", "pc-kali", "Perkalian"), L("pc-kali", "pc-kali", "Perkalian"),
    M("pc-cerita", "pc-cerita", "Soal Cerita"), L("pc-cerita", "pc-cerita", "Soal Cerita"),
    BOSS("pc-boss"),
  ] },
  { title: "Persamaan Linear", nodes: [
    M("pl-1", "pl-1", "Satu Langkah"), L("pl-1", "pl-satu", "Satu Langkah"),
    M("pl-2", "pl-2", "Dua Langkah"), L("pl-2", "pl-dua", "Dua Langkah"),
    M("pl-3", "pl-3", "Dua Ruas"), L("pl-3", "pl-dua-ruas", "Dua Ruas"),
    BOSS("pl-boss"),
  ] },
  { title: "Pertidaksamaan", nodes: [
    M("pt-1", "pt-1", "Menyelesaikan"), L("pt-1", "pt-dasar", "Menyelesaikan"),
    M("pt-2", "pt-2", "Membalik Tanda"), L("pt-2", "pt-balik", "Membalik Tanda"),
    BOSS("pt-boss"),
  ] },
  { title: "Persentase", nodes: [
    M("ps-of", "ps-of", "Persen dari Bilangan"), L("ps-of", "ps-of", "Persen dari Bilangan"),
    M("ps-which", "ps-which", "Persen & Keseluruhan"), L("ps-which", "ps-which", "Persen & Keseluruhan"),
    M("ps-diskon", "ps-diskon", "Diskon"), L("ps-diskon", "ps-diskon", "Diskon"),
    M("ps-untung", "ps-untung", "Untung & Rugi"), L("ps-untung", "ps-untung", "Untung & Rugi"),
    BOSS("ps-boss"),
  ] },
  { title: "Keliling dan Luas", nodes: [
    M("kl-dasar", "kl-dasar", "Persegi & Persegi Panjang"), L("kl-dasar", "kl-dasar", "Persegi & Persegi Panjang"),
    M("kl-segitiga", "kl-segitiga", "Segitiga"), L("kl-segitiga", "kl-segitiga", "Segitiga"),
    M("kl-jg-trap", "kl-jg-trap", "Jajar Genjang & Trapesium"), L("kl-jg-trap", "kl-jg-trap", "Jajar Genjang & Trapesium"),
    M("kl-lanjut", "kl-lanjut", "Soal Lanjutan"), L("kl-lanjut", "kl-lanjut", "Soal Lanjutan"),
    BOSS("kl-boss"),
  ] },
  { title: "Statistika", nodes: [
    M("st-mean", "st-mean", "Rata-rata"), L("st-mean", "st-mean", "Rata-rata"),
    M("st-modus", "st-modus", "Modus & Jangkauan"), L("st-modus", "st-modus", "Modus & Jangkauan"),
    M("st-median", "st-median", "Median"), L("st-median", "st-median", "Median"),
    M("st-lanjut", "st-lanjut", "Soal Lanjutan"), L("st-lanjut", "st-lanjut", "Rata-rata Lanjutan"),
    BOSS("st-boss"),
  ] },
];
const PATH = SECTIONS.flatMap((s) => s.nodes); // urutan terbuka: dari atas ke bawah
const NODE_DX = [0, -46, -76, -46, 0, 46, 76, 46]; // zig-zag (px)

// Progres: kalau sudah login disimpan di server per akun (Auth.progress = salinan di memori).
// Kalau belum login (tamu), disimpan di browser (localStorage); kalau diblokir, hanya selama halaman terbuka.
let memProg = {};
function loadProg() {
  if (Auth.user) return Auth.progress;
  try { return JSON.parse(localStorage.getItem("mq_progress") || "{}"); } catch (e) { return memProg; }
}
function saveProg(p) {   // hanya untuk tamu
  memProg = p;
  try { localStorage.setItem("mq_progress", JSON.stringify(p)); } catch (e) { /* abaikan */ }
}
function markDone(id) {
  if (Auth.user) return Auth.markDone(id);
  const p = loadProg(); p[id] = true; saveProg(p);
}
function resetProg() { if (Auth.user) Auth.resetProgress(); else saveProg({}); }
// Dipakai saat login: ambil progres tamu di perangkat ini (untuk digabung ke akun), lalu kosongkan
function takeGuestProgress() {
  let g = {};
  try { g = JSON.parse(localStorage.getItem("mq_progress") || "{}"); } catch (e) { g = memProg; }
  saveProg({});
  return Object.keys(g).filter((k) => g[k] === true);
}

// done = selesai, current = langkah berikutnya, locked = belum terbuka
function nodeStates() {
  const done = loadProg();
  let seenCurrent = false;
  return PATH.map((n) => {
    if (done[n.id]) return "done";
    if (!seenCurrent) { seenCurrent = true; return "current"; }
    return "locked";
  });
}

function renderMap() {
  const box = $("path");
  box.innerHTML = "";
  const st = nodeStates();
  let k = 0; // indeks global langkah
  SECTIONS.forEach((sec, si) => {
    const unit = document.createElement("section");
    unit.className = "unit";
    unit.innerHTML =
      `<div class="board unit-banner"><img src="assets/papan_soal.png" alt="" width="757" height="159">` +
      `<div class="banner-text"><small>BAGIAN ${si + 1}</small><span>${esc(sec.title)}</span></div></div>`;
    const nodes = document.createElement("div");
    nodes.className = "path";
    sec.nodes.forEach((n, i) => {
      const state = st[k++];
      const icon = state === "done" ? "node_selesai" : state === "locked" ? "node_kunci" : n.timed ? "node_waktu" : n.type === "materi" ? "node_materi" : "node_latihan";
      const w = document.createElement("div");
      w.className = `node-wrap ${state}`;
      w.style.setProperty("--dx", NODE_DX[i % NODE_DX.length]);
      const kind = n.type === "materi" ? "Materi" : n.timed ? "Review" : "Latihan soal";
      const lbl = n.timed ? sec.title : n.label;   // Review diberi nama topiknya
      w.innerHTML =
        (state === "current" ? `<span class="start-bubble">MULAI</span>` : "") +
        `<button class="node img-btn" type="button" style="--w:125" aria-label="${kind} ${esc(lbl)}${state === "locked" ? " (terkunci)" : ""}">` +
        `<img src="assets/${icon}.png" alt="" width="125" height="120"></button>` +
        `<span class="node-label"><small>${kind}</small>${esc(lbl)}</span>`;
      w.querySelector("button").onclick = () => {
        if (state === "locked") return toast("🔒 Selesaikan langkah sebelumnya dulu");
        rememberMapScroll();   // supaya saat kembali, posisi map sama seperti sebelum node dibuka
        if (n.type === "materi") showMateri(n);
        else if (n.timed) {
          toast("⏱️ Review! 20 detik per soal");
          startTopic({ id: n.topic, title: `Review: ${sec.title}` }, { origin: "map", node: n, name: sec.title });
        } else startTopic({ id: n.topic, title: `Latihan ${n.label}` }, { origin: "map", node: n, name: n.label });
      };
      nodes.appendChild(w);
    });
    unit.appendChild(nodes);
    box.appendChild(unit);
  });
}

// Posisi scroll map disimpan saat sebuah langkah dibuka. Saat kembali ke map:
// - progres tidak berubah (buka materi/latihan yang sudah selesai, atau kembali tanpa lulus) -> scroll kembali ke posisi semula
// - ada langkah baru yang selesai -> scroll ke langkah berikutnya (perilaku lama)
let mapScrollY = null, mapDoneAtLeave = 0;
const doneCount = () => PATH.filter((n) => loadProg()[n.id]).length;
function rememberMapScroll() { mapScrollY = window.scrollY; mapDoneAtLeave = doneCount(); }

function showMap() {
  renderMap();
  show("map");
  const y = mapScrollY;
  mapScrollY = null;
  if (y !== null && doneCount() === mapDoneAtLeave) {
    requestAnimationFrame(() => window.scrollTo({ top: y, behavior: "instant" }));
    return;
  }
  const cur = document.querySelector(".node-wrap.current");
  if (cur) requestAnimationFrame(() => cur.scrollIntoView({ block: "center", behavior: "smooth" }));
  else window.scrollTo(0, 0);
}

// ---------- materi ----------
const MATERI = {
  tambah: {
    title: "Materi: Penjumlahan",
    sections: [
      { h: "Garis bilangan", p: "Menambah bilangan positif berarti bergeser ke kanan. Menambah bilangan negatif berarti bergeser ke kiri.",
        ex: ["3 + 4 = 7  (dari 3 geser 4 langkah ke kanan)", "3 + (−4) = −1  (dari 3 geser 4 langkah ke kiri)"] },
      { h: "Tanda sama", p: "Jumlahkan nilai mutlaknya, tandanya dipertahankan.",
        ex: ["5 + 2 = 7", "−5 + (−2) = −7"] },
      { h: "Tanda berbeda", p: "Kurangkan nilai mutlaknya (yang besar dikurangi yang kecil). Tandanya mengikuti bilangan yang nilai mutlaknya lebih besar.",
        ex: ["8 + (−3) = 5", "−8 + 3 = −5", "−2 + 9 = 7"] },
    ],
    tip: "Menambah bilangan negatif sama dengan mengurangi: a + (−b) = a − b.",
  },
  "pc-senilai": {
    title: "Materi: Pecahan Senilai",
    sections: [
      { h: "Pecahan senilai", p: "Kalikan pembilang dan penyebut dengan bilangan yang sama (bukan 0), nilainya tidak berubah.",
        ex: ["{1/2} = {2/4} = {3/6}", "{2/3} = {6/9}  (dikali 3)"] },
      { h: "Menyederhanakan pecahan", p: "Bagi pembilang dan penyebut dengan FPB-nya.",
        ex: ["{6/8} = {3/4}  (dibagi 2)", "{12/18} = {2/3}  (dibagi 6)"] },
    ],
    tip: "Pecahan sudah paling sederhana kalau FPB pembilang dan penyebutnya 1.",
  },
  "pc-tk": {
    title: "Materi: Tambah & Kurang",
    sections: [
      { h: "Penyebut sama", p: "Jumlahkan (atau kurangkan) pembilangnya, penyebutnya tetap.",
        ex: ["{2/7} + {3/7} = {5/7}", "{5/8} − {3/8} = {2/8} = {1/4}"] },
      { h: "Penyebut berbeda", p: "Samakan penyebutnya dulu dengan KPK, baru hitung.",
        ex: ["{1/2} + {1/3} = {3/6} + {2/6} = {5/6}", "{3/4} − {1/6} = {9/12} − {2/12} = {7/12}"] },
    ],
    tip: "Jangan lupa menyederhanakan hasil akhirnya.",
  },
  "pc-kali": {
    title: "Materi: Perkalian Pecahan",
    sections: [
      { h: "Kali lurus", p: "Pembilang dikali pembilang, penyebut dikali penyebut.",
        ex: ["{2/3} × {4/5} = {8/15}", "{3/4} × {2/9} = {6/36} = {1/6}"] },
    ],
    tip: "Boleh menyederhanakan lebih dulu secara silang supaya angkanya kecil.",
  },
  "pc-cerita": {
    title: "Materi: Soal Cerita",
    sections: [
      { h: "Langkah mengerjakan", p: "1) Baca soalnya dan tentukan operasinya: “seluruhnya” atau “jumlah” berarti tambah; “sisa” atau “tersisa” berarti kurang. 2) Tulis kalimat matematikanya. 3) Hitung lalu sederhanakan.", ex: [] },
      { h: "Contoh", p: "",
        ex: ["Ibu memakai {1/4} kg dan {1/2} kg tepung. Seluruhnya: {1/4} + {1/2} = {3/4} kg",
             "Tali {3/4} m dipotong {1/3} m. Sisanya: {3/4} − {1/3} = {5/12} m"] },
    ],
    tip: "Tulis satuannya (kg, liter, meter) di jawaban akhir.",
  },
  "pl-1": {
    title: "Materi: Satu Langkah",
    sections: [
      { h: "Prinsip neraca", p: "Persamaan seperti neraca seimbang: apa pun yang dilakukan di satu ruas harus dilakukan juga di ruas lain.", ex: [] },
      { h: "Contoh", p: "",
        ex: ["x + 5 = 9 → kurangi 5 → x = 4", "x − 3 = 7 → tambah 3 → x = 10", "4x = 20 → bagi 4 → x = 5"] },
    ],
    tip: "Lakukan operasi kebalikannya: tambah ↔ kurang, kali ↔ bagi.",
  },
  "pl-2": {
    title: "Materi: Dua Langkah",
    sections: [
      { h: "Urutan langkah", p: "Pindahkan konstanta lebih dulu (tambah/kurang), baru bagi dengan koefisien x.", ex: [] },
      { h: "Contoh", p: "",
        ex: ["3x + 4 = 19 → 3x = 15 → x = 5", "2x − 6 = 10 → 2x = 16 → x = 8", "5x + 12 = −3 → 5x = −15 → x = −3"] },
    ],
    tip: "Cek jawabanmu dengan memasukkan x ke persamaan awal.",
  },
  "pl-3": {
    title: "Materi: Variabel di Dua Ruas",
    sections: [
      { h: "Kumpulkan x di satu ruas", p: "Pindahkan suku x ke satu ruas dan konstanta ke ruas lain. Saat dipindah ruas, tandanya berubah.", ex: [] },
      { h: "Contoh", p: "",
        ex: ["5x + 2 = 3x + 10 → 2x = 8 → x = 4", "4x − 1 = 7x + 8 → −3x = 9 → x = −3"] },
    ],
    tip: "Kalau koefisien x negatif, bagi dengan bilangan negatif juga ya.",
  },
  "pt-1": {
    title: "Materi: Pertidaksamaan",
    sections: [
      { h: "Simbolnya", p: "< lebih kecil, > lebih besar, ≤ lebih kecil atau sama dengan, ≥ lebih besar atau sama dengan.", ex: [] },
      { h: "Cara menyelesaikan", p: "Sama seperti persamaan: pindahkan konstanta, lalu bagi koefisien x.",
        ex: ["x + 3 < 8 → x < 5", "2x − 1 ≥ 7 → 2x ≥ 8 → x ≥ 4"] },
    ],
    tip: "Tanda tidak berubah selama kamu menambah, mengurangi, atau membagi dengan bilangan positif.",
  },
  "pt-2": {
    title: "Materi: Membalik Tanda",
    sections: [
      { h: "Aturan emas", p: "Kalau kedua ruas dikali atau dibagi bilangan NEGATIF, tanda pertidaksamaan dibalik.",
        ex: ["−2x < 6 → x > −3", "−3x + 1 ≥ 10 → −3x ≥ 9 → x ≤ −3"] },
      { h: "Kenapa dibalik?", p: "Contoh: 2 < 5 itu benar. Kalau dikali −1 jadi −2 dan −5, dan −2 > −5. Urutannya terbalik!", ex: [] },
    ],
    tip: "Hanya dibalik saat dikali atau dibagi negatif, bukan saat menambah atau mengurangi.",
  },
  kurang: {
    title: "Materi: Pengurangan",
    sections: [
      { h: "Ubah jadi penjumlahan", p: "Mengurangi sama dengan menambah lawannya: a − b = a + (−b).",
        ex: ["7 − 3 = 7 + (−3) = 4", "3 − 7 = 3 + (−7) = −4"] },
      { h: "Mengurangi bilangan negatif", p: "Lawan dari −b adalah b, jadi a − (−b) = a + b.",
        ex: ["5 − (−2) = 5 + 2 = 7", "−4 − (−6) = −4 + 6 = 2"] },
      { h: "Mengurangi dari bilangan negatif", p: "Hasilnya makin ke kiri pada garis bilangan.",
        ex: ["−3 − 4 = −3 + (−4) = −7"] },
    ],
    tip: "Dua tanda minus yang berdampingan, − (−, berubah menjadi plus.",
  },
  kali: {
    title: "Materi: Perkalian",
    sections: [
      { h: "Langkah 1: kalikan nilai mutlak", p: "Abaikan dulu tandanya, kalikan seperti biasa.", ex: ["6 × 4 = 24"] },
      { h: "Langkah 2: tentukan tanda", p: "Tanda sama → hasil positif. Tanda berbeda → hasil negatif.",
        ex: ["(+) × (+) = +", "(−) × (−) = +", "(+) × (−) = −", "(−) × (+) = −"] },
      { h: "Contoh", p: "", ex: ["5 × (−3) = −15", "−4 × (−6) = 24", "−7 × 0 = 0"] },
    ],
    tip: "Bilangan apa pun dikali 0 hasilnya 0.",
  },
  bagi: {
    title: "Materi: Pembagian",
    sections: [
      { h: "Aturan tandanya sama dengan perkalian", p: "Bagi nilai mutlaknya. Tanda sama → positif, tanda berbeda → negatif.",
        ex: ["20 ÷ (−4) = −5", "−18 ÷ (−3) = 6", "−24 ÷ 6 = −4"] },
      { h: "Cek dengan perkalian", p: "Pembagian adalah kebalikan perkalian, jadi hasilnya bisa dicek.",
        ex: ["20 ÷ (−4) = −5 karena −5 × (−4) = 20"] },
    ],
    tip: "Tidak ada pembagian dengan 0.",
  },
};

// Materi untuk bagian Persentase, Keliling dan Luas, Statistika
Object.assign(MATERI, {
  "ps-of": {
    title: "Materi: Persen dari Bilangan",
    sections: [
      { h: "Arti persen", p: "Persen berarti per seratus: p% = {p/100}.",
        ex: ["25% = {25/100} = {1/4}", "50% = {1/2}"] },
      { h: "Persen dari suatu bilangan", p: "Ubah persen jadi pecahan, lalu kalikan dengan bilangannya.",
        ex: ["20% dari 150 = {20/100} × 150 = 30", "75% dari 80 = {75/100} × 80 = 60"] },
    ],
    tip: "Hafalkan: 10% = {1/10}, 25% = {1/4}, 50% = {1/2}, 75% = {3/4}.",
  },
  "ps-which": {
    title: "Materi: Persen & Keseluruhan",
    sections: [
      { h: "Berapa persen?", p: "Persen = bagian ÷ keseluruhan × 100%.",
        ex: ["15 dari 60 → {15/60} × 100% = 25%", "9 dari 20 → {9/20} × 100% = 45%"] },
      { h: "Mencari keseluruhan", p: "Kalau p% dari suatu bilangan diketahui, bilangannya = bagian × 100 ÷ p.",
        ex: ["30% dari suatu bilangan adalah 45 → 45 × 100 ÷ 30 = 150", "25% dari suatu bilangan adalah 12 → 12 × 100 ÷ 25 = 48"] },
    ],
    tip: "Cek jawabanmu: hitung p% dari hasilnya, harus kembali ke bagian yang diketahui.",
  },
  "ps-diskon": {
    title: "Materi: Diskon",
    sections: [
      { h: "Potongan harga", p: "Potongan = persen diskon × harga awal.",
        ex: ["Harga 80 ribu, diskon 25% → potongan = {25/100} × 80 = 20 ribu"] },
      { h: "Harga yang dibayar", p: "Harga bayar = harga awal − potongan.",
        ex: ["80 − 20 = 60 ribu rupiah"] },
      { h: "Mencari harga awal", p: "Setelah diskon d%, kamu membayar (100 − d)% dari harga awal.",
        ex: ["Diskon 20%, bayar 64 ribu → 80% dari harga awal = 64", "Harga awal = 64 × 100 ÷ 80 = 80 ribu"] },
    ],
    tip: "Diskon 20% artinya kamu membayar 80% dari harga awal.",
  },
  "ps-untung": {
    title: "Materi: Untung & Rugi",
    sections: [
      { h: "Harga jual", p: "Untung: harga jual = harga beli + untung. Rugi: harga jual = harga beli − rugi.",
        ex: ["Beli 200 ribu, untung 15% → untung 30 ribu → jual 230 ribu", "Beli 200 ribu, rugi 10% → rugi 20 ribu → jual 180 ribu"] },
      { h: "Persen untung atau rugi", p: "Persen = selisih harga jual dan harga beli ÷ harga beli × 100%.",
        ex: ["Beli 50, jual 60 → untung 10 → {10/50} × 100% = 20%", "Beli 50, jual 45 → rugi 5 → {5/50} × 100% = 10%"] },
    ],
    tip: "Persen untung dan rugi dihitung dari harga beli, bukan dari harga jual.",
  },
  "kl-dasar": {
    title: "Materi: Persegi & Persegi Panjang",
    sections: [
      { h: "Persegi", p: "Luas = sisi × sisi. Keliling = 4 × sisi.",
        ex: ["Sisi 6 cm → luas 6 × 6 = 36 cm²", "Sisi 6 cm → keliling 4 × 6 = 24 cm"] },
      { h: "Persegi panjang", p: "Luas = panjang × lebar. Keliling = 2 × (panjang + lebar).",
        ex: ["p = 9 m, l = 4 m → luas 9 × 4 = 36 m²", "p = 9 m, l = 4 m → keliling 2 × (9 + 4) = 26 m"] },
    ],
    tip: "Luas memakai satuan kuadrat (cm², m²), keliling memakai satuan biasa (cm, m).",
  },
  "kl-segitiga": {
    title: "Materi: Segitiga",
    sections: [
      { h: "Luas segitiga", p: "Luas = {1/2} × alas × tinggi.",
        ex: ["Alas 10 cm, tinggi 6 cm → {1/2} × 10 × 6 = 30 cm²"] },
      { h: "Keliling segitiga", p: "Keliling = jumlah ketiga sisinya.",
        ex: ["Sisi 5, 7, dan 9 cm → keliling = 5 + 7 + 9 = 21 cm"] },
    ],
    tip: "Tinggi harus tegak lurus dengan alas. Sisi miring hanya dipakai untuk keliling.",
  },
  "kl-jg-trap": {
    title: "Materi: Jajar Genjang & Trapesium",
    sections: [
      { h: "Jajar genjang", p: "Luas = alas × tinggi. Sisi miringnya bukan tinggi.",
        ex: ["Alas 12 cm, tinggi 5 cm → luas 12 × 5 = 60 cm²"] },
      { h: "Trapesium", p: "Luas = {1/2} × (jumlah sisi sejajar) × tinggi.",
        ex: ["Sisi sejajar 6 cm dan 10 cm, tinggi 4 cm → {1/2} × (6 + 10) × 4 = 32 cm²"] },
    ],
    tip: "Sisi sejajar trapesium adalah dua sisi yang tidak akan pernah bertemu.",
  },
  "kl-lanjut": {
    title: "Materi: Soal Lanjutan",
    sections: [
      { h: "Mencari ukuran yang hilang", p: "Pakai rumus kebalikannya, misalnya lebar = luas ÷ panjang.",
        ex: ["Luas 48 m², panjang 8 m → lebar = 48 ÷ 8 = 6 m", "Keliling persegi 36 cm → sisi = 36 ÷ 4 = 9 cm",
             "Luas segitiga 30 cm², alas 10 cm → tinggi = 2 × 30 ÷ 10 = 6 cm"] },
      { h: "Bangun yang dipotong", p: "Luas sisa = luas bangun besar − luas potongan. Kalau pojok persegi panjang dipotong, kelilingnya tidak berubah.",
        ex: ["Persegi panjang 10 × 8 dipotong pojok 3 × 2 → luas sisa = 80 − 6 = 74"] },
    ],
    tip: "Gambar sketsa dulu supaya bagian yang dipotong terlihat jelas.",
  },
  "st-mean": {
    title: "Materi: Rata-rata",
    sections: [
      { h: "Rumus rata-rata", p: "Rata-rata = jumlah semua data ÷ banyak data.",
        ex: ["Data 6, 8, 7, 9, 10 → jumlah = 40, banyak = 5 → 40 ÷ 5 = 8"] },
    ],
    tip: "Rata-rata selalu berada di antara data terkecil dan data terbesar.",
  },
  "st-modus": {
    title: "Materi: Modus & Jangkauan",
    sections: [
      { h: "Modus", p: "Modus = data yang paling sering muncul.",
        ex: ["3, 5, 5, 7, 5, 8 → modus = 5"] },
      { h: "Jangkauan", p: "Jangkauan = data terbesar − data terkecil.",
        ex: ["4, 9, 2, 12, 7 → 12 − 2 = 10"] },
    ],
    tip: "Kalau semua data muncul sama sering, datanya tidak punya modus.",
  },
  "st-median": {
    title: "Materi: Median",
    sections: [
      { h: "Urutkan dulu", p: "Median = data tengah setelah diurutkan dari kecil ke besar.",
        ex: ["7, 3, 9, 5, 1 → 1, 3, 5, 7, 9 → median = 5"] },
      { h: "Banyak data genap", p: "Median = rata-rata dua data yang ada di tengah.",
        ex: ["2, 4, 6, 10 → (4 + 6) ÷ 2 = 5"] },
    ],
    tip: "Lupa mengurutkan data adalah kesalahan paling sering pada soal median.",
  },
  "st-lanjut": {
    title: "Materi: Rata-rata Lanjutan",
    sections: [
      { h: "Mencari nilai yang hilang", p: "Jumlah data = rata-rata × banyak data. Kurangkan nilai yang sudah diketahui.",
        ex: ["Rata-rata 4 nilai = 80, tiga nilainya 70, 85, 90 → jumlah = 320 → nilai keempat = 320 − 245 = 75"] },
      { h: "Rata-rata berubah", p: "Hitung jumlah sebelum dan sesudah, selisihnya adalah nilai yang ditambahkan.",
        ex: ["Rata-rata 4 nilai = 70, setelah ditambah 1 nilai rata-ratanya 72 → 5 × 72 − 4 × 70 = 360 − 280 = 80"] },
      { h: "Rata-rata gabungan", p: "Gabungan = (jumlah kelompok 1 + jumlah kelompok 2) ÷ banyak seluruh data.",
        ex: ["5 siswa rata-rata 80 dan 5 siswa rata-rata 90 → (400 + 450) ÷ 10 = 85"] },
    ],
    tip: "Jangan merata-ratakan dua rata-rata begitu saja kalau banyak datanya berbeda.",
  },
});

// Tiap materi operasi ditutup dengan cara mencari bilangan yang hilang (soal "5 + ? = 3")
MATERI.tambah.sections.push({ h: "Mencari bilangan yang hilang", p: "Kalau ada ? dalam penjumlahan, pakai pengurangan.",
  ex: ["? + 4 = 9 → ? = 9 − 4 = 5", "5 + ? = 3 → ? = 3 − 5 = −2"] });
MATERI.kurang.sections.push({ h: "Mencari bilangan yang hilang", p: "? − b = c berarti ? = c + b. Tapi a − ? = c berarti ? = a − c.",
  ex: ["? − 3 = 5 → ? = 5 + 3 = 8", "7 − ? = 2 → ? = 7 − 2 = 5"] });
MATERI.kali.sections.push({ h: "Mencari bilangan yang hilang", p: "Kalau ada ? dalam perkalian, pakai pembagian.",
  ex: ["? × 4 = −12 → ? = −12 ÷ 4 = −3", "−3 × ? = 12 → ? = 12 ÷ (−3) = −4"] });
MATERI.bagi.sections.push({ h: "Mencari bilangan yang hilang", p: "? ÷ b = c berarti ? = c × b. Tapi a ÷ ? = c berarti ? = a ÷ c.",
  ex: ["? ÷ 4 = −3 → ? = −3 × 4 = −12", "12 ÷ ? = −3 → ? = 12 ÷ (−3) = −4"] });

function showMateri(node) {
  const m = MATERI[node.materi];
  S.materiNode = node;
  $("materi-title").textContent = m.title.replace(/^Materi:\s*/, "");   // header cukup nama materinya
  $("materi-body").innerHTML =
    m.sections.map((s) =>
      `<section class="m-sec"><h3>${esc(s.h)}</h3>` + (s.p ? `<p>${rich(s.p)}</p>` : "") +
      `<ul class="m-ex">${s.ex.map((e) => `<li>${rich(e)}</li>`).join("")}</ul></section>`).join("") +
    `<p class="m-tip">💡 ${rich(m.tip)}</p>`;
  $("materi-done").textContent = loadProg()[node.id] ? "Kembali" : "Selesai";
  show("materi");
  window.scrollTo(0, 0);
  fitOneLine($("materi-title"));
}

$("materi-back").onclick = showMap;
$("materi-done").onclick = () => {
  const first = !loadProg()[S.materiNode.id];
  markDone(S.materiNode.id);
  showMap();
  if (first) toast("✅ Materi selesai! Latihan soal sudah terbuka");
};

// ---------- navigasi & akun ----------
function renderAkun() {
  $("akun-info").textContent = `Progres Map Belajar: ${doneCount()} dari ${PATH.length} langkah selesai.`;
  Auth.render();
}
const currentTab = () => NAV_SCREENS.find((k) => !$(k).classList.contains("hidden"));
document.querySelectorAll(".nav-btn").forEach((b) => {
  b.onclick = () => {
    const go = b.dataset.go, from = currentTab();
    if (from && from !== go) tabScroll[from] = { y: window.scrollY, done: doneCount() };   // ingat posisi tab yang ditinggalkan
    const saved = from !== go ? tabScroll[go] : null;                                      // klik tab yang sama = ke atas / langkah berikutnya
    if (go === "map") {
      if (saved && saved.done === doneCount()) { mapScrollY = saved.y; mapDoneAtLeave = saved.done; }
      else mapScrollY = null;                       // belum pernah dibuka / progres berubah: ke langkah berikutnya
      showMap();
    } else {
      if (go === "akun") renderAkun();
      if (go === "quest" && window.Quests) { Quests.bukaBulanIni(); Quests.render(); }
      if (go === "rank") renderRank();
      show(["akun", "quest", "rank"].includes(go) ? go : "home");
      if (saved) restoreScroll(saved.y); else window.scrollTo(0, 0);
    }
  };
});
// ---------- peringkat (leaderboard akun terdaftar; poin dihitung server, permanen) ----------
async function renderRank() {
  const box = $("rank-isi"), sub = $("rank-sub");
  box.innerHTML = '<p class="rank-info">Memuat peringkat…</p>';
  let lb;
  try {
    if (Auth.user && window.GameStore) await GameStore.kirimSekarang(false);   // quest yang baru diambil ikut terhitung
    lb = await api("/api/leaderboard");
  } catch (e) {
    box.innerHTML = '<p class="rank-info">Gagal memuat peringkat. Pastikan server berjalan.</p>';
    return;
  }
  const me = lb.me;
  if (Auth.user && me && me.rank) {
    Auth.user.points = me.points;
    sub.innerHTML = `Poinmu <b>${me.points}</b> · Peringkat <b>#${me.rank}</b> dari ${lb.total} pemain`;
  } else if (Auth.user) {
    sub.textContent = "Kamu belum punya poin, jadi belum masuk peringkat. Selesaikan dan ambil quest di tab Quest untuk mulai mengumpulkan poin!";
  } else {
    sub.textContent = "Semua akun terdaftar bersaing di sini lewat poin quest. Poin terbanyak ada di paling atas.";
  }
  let html = "";
  if (!Auth.user) {
    html += '<div class="rank-guest"><p>Kamu masuk sebagai Guest, jadi belum ikut peringkat. Masuk dengan akunmu untuk mengumpulkan poin quest!</p>' +
      '<button id="rank-login" class="primary wide" type="button">Masuk / Daftar</button></div>';
  }
  // Podium 1-3 (urutan tampil: 2 - 1 - 3). Kosong = "-" dan 0 poin.
  const slot = (n) => lb.top.find((r) => r.rank === n) || { rank: n, name: "-", points: 0, kosong: true };
  html += '<div class="podium" role="list">' + [2, 1, 3].map((n) => {
    const r = slot(n);
    const huruf = r.kosong ? "" : esc((r.name || "?").trim().charAt(0));
    return `<div class="pod p${n}${r.me ? " me" : ""}${r.kosong ? " kosong" : ""}" role="listitem" aria-label="Peringkat ${n}: ${esc(r.name)}, ${r.kosong ? "belum ada" : r.points + " poin"}">` +
      `<div class="pod-av" aria-hidden="true">${huruf}</div>` +
      `<div class="pod-name" title="${esc(r.name)}">${esc(r.name)}${r.me ? " <small>(kamu)</small>" : ""}</div>` +
      `<div class="pod-blok"><img src="assets/podium_${n}.png" alt="" draggable="false">` +
      `<span class="pod-pts"><b>${r.kosong ? "-" : r.points}</b><small>poin</small></span></div></div>`;
  }).join("") + "</div>";
  const lainnya = lb.top.filter((r) => r.rank > 3);   // peringkat 4 dst. tetap berupa daftar
  const rowHtml = (r, kamu) =>
    `<li class="rank-row${kamu ? " me" : ""}">` +
    `<span class="rank-no">${r.rank}</span>` +
    `<span class="rank-av" aria-hidden="true">${esc((r.name || "?").trim().charAt(0))}</span>` +
    `<span class="rank-name">${esc(r.name)}${kamu ? " <small>(kamu)</small>" : ""}</span>` +
    `<span class="rank-pts">${r.points} <small>poin</small></span></li>`;
  if (lainnya.length) html += '<ol class="rank-list" start="4">' + lainnya.map((r) => rowHtml(r, r.me)).join("") + "</ol>";
  if (me && me.rank && !lb.top.some((r) => r.me)) {
    html += '<p class="rank-gap">⋮</p><ol class="rank-list" start="' + me.rank + '">' + rowHtml(me, true) + "</ol>";
  }
  box.innerHTML = html;
  const bl = $("rank-login");
  if (bl) bl.onclick = () => Auth.openAuth("akun", "login");
}

// Popup konfirmasi di dalam situs (pengganti confirm() bawaan browser). Mengembalikan Promise<boolean>.
function konfirmasi({ judul, teks, ok = "Ya", batal = "Batal", bahaya = false }) {
  return new Promise((selesai) => {
    const el = $("konfirm"), btnOk = $("konfirm-ok"), btnBatal = $("konfirm-batal");
    $("konfirm-judul").textContent = judul;
    $("konfirm-teks").textContent = teks;
    btnOk.textContent = ok; btnBatal.textContent = batal;
    btnOk.classList.toggle("buy-bahaya", bahaya);
    const tutup = (hasil) => {
      el.classList.add("hidden");
      btnOk.onclick = btnBatal.onclick = el.onclick = null;
      document.removeEventListener("keydown", tombol);
      selesai(hasil);
    };
    const tombol = (e) => { if (e.key === "Escape") tutup(false); };
    btnOk.onclick = () => tutup(true);
    btnBatal.onclick = () => tutup(false);
    el.onclick = (e) => { if (e.target === el) tutup(false); };
    document.addEventListener("keydown", tombol);
    el.classList.remove("hidden");
    btnBatal.focus();   // tombol aman dulu yang terfokus, supaya Enter tidak langsung menghapus
  });
}

async function confirmReset() {
  if (Auth.user) {
    const ya = await konfirmasi({
      judul: "Hapus semua data?",
      teks: "Progres, riwayat latihan, koin, streak, dan quest di akunmu akan dihapus. Akunnya tetap ada. Ini tidak bisa dibatalkan.",
      ok: "Hapus", batal: "Batal", bahaya: true });
    if (!ya) return;
    if (!(await Auth.resetData())) return;   // gagal di server: jangan hapus apa pun di perangkat ini
    if (window.GameStore) await GameStore.reset();   // koin, streak, quest
    toast("Data dihapus");
  } else {
    const ya = await konfirmasi({
      judul: "Hapus data di perangkat ini?",
      teks: "Progres Map Belajar, koin, streak, dan quest di perangkat ini akan dihapus. Ini tidak bisa dibatalkan.",
      ok: "Hapus", batal: "Batal", bahaya: true });
    if (!ya) return;
    resetProg();
    if (window.GameStore) await GameStore.reset();   // koin, streak, quest milik Guest
    toast("Data dihapus");
  }
  renderAkun();
}
$("btn-reset").onclick = confirmReset;
$("btn-reset-guest").onclick = confirmReset;

showMap();

// Data akun datang dari server setelah halaman terbuka; tampilkan ulang layar yang sedang aktif
Auth.onChange = () => {
  updateAppbar();
  if (window.GameStore) GameStore.pindah(Auth.user ? Auth.user.id : null);   // koin/streak/quest milik akun yang login
  if (!$("map").classList.contains("hidden")) { mapScrollY = null; showMap(); }
  if (!$("akun").classList.contains("hidden")) renderAkun();
};
// Layar pertama: sudah login / pernah pilih Guest -> Map Belajar; selain itu tampilan awal
Auth.init().then(() => {
  if (window.GameStore) GameStore.pindah(Auth.user ? Auth.user.id : null);
  if (Auth.user || Auth.isGuest()) showMap(); else show("welcome");
  document.body.classList.remove("booting");
});
setTimeout(() => document.body.classList.remove("booting"), 3000);   // jaga-jaga kalau server lambat
