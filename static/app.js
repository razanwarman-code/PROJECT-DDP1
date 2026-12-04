// Frontend latihan matematika. Semua soal & kunci jawaban datang dari server Python.

const $ = (id) => document.getElementById(id);
const TOTAL = 10;
const LIVES = 3;                    // nyawa per set soal: salah 3 kali -> langsung ke hasil akhir
const TIMEOUT_COSTS_LIFE = false;   // ubah ke true kalau "waktu habis" juga mengurangi nyawa

// Streak harian (api) dicatat oleh rewards.js. Suara sudah diputar di check(),
// notifikasi badge belum dipakai di halaman ini.
if (window.Rewards) {
  Rewards.pengaturan.suaraOtomatis = false;
  Rewards.pengaturan.toastBadge = false;
}

const S = { topic: null, qs: [], i: 0, score: 0, locked: false, selected: null, log: [], filter: "all", streak: 0,
  timer: null, run: 0, checking: false, timedOut: false, pendingTimeout: false, lives: LIVES, gameOver: false };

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

const SCREENS = ["map", "home", "akun", "materi", "quiz", "result"];
const NAV_SCREENS = ["map", "home", "akun"];

function show(name) {
  for (const id of SCREENS) $(id).classList.toggle("hidden", id !== name);
  const card = document.querySelector("main.card");
  card.classList.toggle("plain", name !== "quiz"); // hanya layar soal yang memakai kartu putih
  for (const k of ["map", "home", "akun", "materi"]) card.classList.toggle("is-" + k, name === k);
  const withNav = NAV_SCREENS.includes(name);
  $("nav").classList.toggle("hidden", !withNav);
  document.body.classList.toggle("has-nav", withNav);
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
};

async function loadTopics() {
  const box = $("topics");
  try {
    const { topics } = await api("/api/topics");
    box.innerHTML = "";
    for (const t of topics) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "topic";
      const ico = TOPIC_ICONS[t.id];
      b.innerHTML =
        `<img class="t-plank" src="assets/papan.png" alt="" width="1003" height="200">` +
        `<img class="t-plank-hover" src="assets/papan_hover.png" alt="" width="1019" height="216">` +
        `<span class="t-text"><span class="t-title">${esc(t.title)}</span><span class="t-desc">${esc(t.desc)}</span></span>` +
        (ico ? `<img class="t-ico" src="assets/${ico.file}" alt="" style="--iw:${ico.w}" width="${ico.w}">` : "");
      b.onclick = () => startTopic(t);
      box.appendChild(b);
    }
  } catch (e) {
    box.textContent = "Gagal memuat topik. Pastikan server Python sedang berjalan.";
  }
}

async function startTopic(topic, opts = {}) {
  try {
    const data = await api(`/api/questions?topic=${encodeURIComponent(topic.id)}&count=${TOTAL}`);
    S.topic = topic;
    S.opts = opts;
    S.origin = opts.origin || "practice";   // kembali ke map atau ke Practice Mode
    S.node = opts.node || null;             // langkah di Map Belajar (null kalau dari Practice)
    S.qs = data.questions;
    S.i = 0;
    S.score = 0;
    S.log = [];
    S.filter = "all";
    S.streak = 0;
    S.lives = LIVES;
    S.gameOver = false;
    S.run++;
    updateStreak(false);
    renderLives(false);
    $("topic-title").textContent = topic.title;
    show("quiz");
    renderQuestion();
  } catch (e) {
    alert(e.message);
  }
}

function goMenu() {
  S.run++;
  stopTimer();
  setTheme("");
  if (S.origin === "map") showMap(); else show("home");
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

// ---------- nyawa (hati) ----------
// Hati hilang dari kanan. lost = true: hati yang barusan hilang diberi animasi pecah.
function renderLives(lost) {
  const el = $("lives");
  if (!el) return;
  el.innerHTML = "";
  for (let i = 0; i < LIVES; i++) {
    const img = document.createElement("img");
    img.src = "aset/hati.svg";
    img.alt = "";
    img.className = "life" + (i >= S.lives ? " gone" : "") + (lost && i === S.lives ? " breaking" : "");
    el.appendChild(img);
  }
  el.setAttribute("aria-label", `Nyawa ${S.lives} dari ${LIVES}`);
}

// Kurangi satu nyawa. Kalau habis, soal berikutnya tidak dikerjakan dan langsung ke hasil.
function loseLife() {
  S.lives = Math.max(0, S.lives - 1);
  renderLives(true);
  if (S.lives === 0) S.gameOver = true;
}

// ---------- timer ----------
const TIME_LIMIT = 20;       // detik per soal
const TIME_LIMIT_LONG = 30;  // soal cerita (teks panjang)
const WARN_AT = 5;           // detik terakhir: lingkaran merah

function stopTimer() {
  if (S.timer) { clearInterval(S.timer); S.timer = null; }
}

function drawTimer(left, total) {
  const el = $("timer");
  if (!el) return;
  const low = left <= WARN_AT;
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
  if (TIMEOUT_COSTS_LIFE) loseLife();
  toast(S.gameOver ? "⏰ Waktu habis! Nyawa habis." : "⏰ Waktu habis!");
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

  $("progress-text").textContent = `Soal ${S.i + 1} dari ${S.qs.length}`;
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
    inp.focus();
  }
  fitPrompt();
  if (S.origin === "map") {   // latihan di Map Belajar: tanpa timer
    stopTimer();
    $("timer").classList.add("hidden");
  } else {
    $("timer").classList.remove("hidden");
    startTimer(q.prompt.length > 45 ? TIME_LIMIT_LONG : TIME_LIMIT);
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
  if (!res.correct) loseLife();
  S.log.push({
    status: res.correct ? "correct" : "wrong",
    prompt: q.prompt,
    yourAnswer: q.type === "choice" ? rich(q.options[answer]) : esc(String(answer).trim()),
    correctAnswer: rich(res.answer_text),
    steps: res.steps || [],
    correct: res.correct,
  });
  setTheme(res.correct ? "correct" : "wrong");
  // Suara jawaban benar / salah (sound.js, Orang 3)
  if (window.Sound) { if (res.correct) Sound.benar(); else Sound.salah(); }
  // Streak harian: jawaban pertama hari ini menyalakan api
  if (window.Rewards) {
    const r = Rewards.onAnswer(res.correct, S.topic.title || S.topic.id);   // nama topik tampil di parent.html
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
      <ol>${steps}</ol>
      ${S.gameOver ? `<div class="fb-gameover">💔 Nyawa habis! Lanjut ke hasil akhir.</div>` : ""}`);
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
  next.focus();
}

function next() {
  S.i++;
  if (S.gameOver || S.i >= S.qs.length) return showResult();   // nyawa habis: sisa soal dilewati
  renderQuestion();
}

// ---------- hasil ----------
function showResult() {
  stopTimer();
  setTheme("");
  $("bar-fill").style.width = "100%";
  const total = S.qs.length;
  const nOk = S.score;
  const nSkip = S.log.filter((x) => x.status === "timeout").length;
  const nBad = S.log.filter((x) => x.status === "wrong").length;
  const nLeft = total - S.log.length;   // soal yang tidak dikerjakan karena nyawa habis
  $("rb-ok").textContent = `${nOk} Benar`;
  $("rb-bad").textContent = `${nBad} Salah`;
  $("rb-skip").textContent = `${nSkip} Tidak Terjawab`;
  $("ring").setAttribute("aria-label", `Skor ${nOk} dari ${total}`);
  const note = $("result-note");
  if (note) {
    note.classList.toggle("hidden", !S.gameOver);
    note.textContent = nLeft > 0
      ? `💔 Nyawa habis di soal ke-${S.log.length}. ${nLeft} soal tidak dikerjakan.`
      : "💔 Nyawa habis di soal terakhir.";
  }
  S.filter = "all";
  const msg = $("pass-msg");
  if (S.node) {   // latihan dari Map Belajar: lulus kalau benar >= PASS
    const pass = nOk >= PASS;
    if (pass) markDone(S.node.id);
    msg.textContent = pass ? "Lulus! Langkah berikutnya sudah terbuka 🎉" : `Butuh minimal ${PASS} benar untuk lanjut. Coba lagi ya!`;
    msg.classList.remove("hidden");
  } else {
    msg.classList.add("hidden");
  }
  show("result");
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
  const filled = Math.min(start, limit);   // sisa lingkaran abu-abu (termasuk soal yang tidak dikerjakan)
  if (filled < 360) stops.push(`${RING_COLORS.track} ${filled}deg 360deg`);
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
  const canHover = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!canHover || reduce) return;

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
  ] },
  { title: "Pecahan", nodes: [
    M("pc-senilai", "pc-senilai", "Pecahan Senilai"), L("pc-senilai", "pc-senilai", "Pecahan Senilai"),
    M("pc-tk", "pc-tk", "Tambah & Kurang"), L("pc-tk", "pc-tambah-kurang", "Tambah & Kurang"),
    M("pc-kali", "pc-kali", "Perkalian"), L("pc-kali", "pc-kali", "Perkalian"),
    M("pc-cerita", "pc-cerita", "Soal Cerita"), L("pc-cerita", "pc-cerita", "Soal Cerita"),
  ] },
  { title: "Persamaan Linear", nodes: [
    M("pl-1", "pl-1", "Satu Langkah"), L("pl-1", "pl-satu", "Satu Langkah"),
    M("pl-2", "pl-2", "Dua Langkah"), L("pl-2", "pl-dua", "Dua Langkah"),
    M("pl-3", "pl-3", "Dua Ruas"), L("pl-3", "pl-dua-ruas", "Dua Ruas"),
  ] },
  { title: "Pertidaksamaan", nodes: [
    M("pt-1", "pt-1", "Menyelesaikan"), L("pt-1", "pt-dasar", "Menyelesaikan"),
    M("pt-2", "pt-2", "Membalik Tanda"), L("pt-2", "pt-balik", "Membalik Tanda"),
  ] },
];
const PATH = SECTIONS.flatMap((s) => s.nodes); // urutan terbuka: dari atas ke bawah
const NODE_DX = [0, -46, -76, -46, 0, 46, 76, 46]; // zig-zag (px)

// Progres disimpan di browser (localStorage); kalau diblokir, hanya tersimpan selama halaman terbuka
let memProg = {};
function loadProg() {
  try { return JSON.parse(localStorage.getItem("mq_progress") || "{}"); } catch (e) { return memProg; }
}
function saveProg(p) {
  memProg = p;
  try { localStorage.setItem("mq_progress", JSON.stringify(p)); } catch (e) { /* abaikan */ }
}
function markDone(id) { const p = loadProg(); p[id] = true; saveProg(p); }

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
      const icon = state === "done" ? "node_selesai" : state === "locked" ? "node_kunci" : n.type === "materi" ? "node_materi" : "node_latihan";
      const w = document.createElement("div");
      w.className = `node-wrap ${state}`;
      w.style.setProperty("--dx", NODE_DX[i % NODE_DX.length]);
      const kind = n.type === "materi" ? "Materi" : "Latihan soal";
      w.innerHTML =
        (state === "current" ? `<span class="start-bubble">MULAI</span>` : "") +
        `<button class="node img-btn" type="button" style="--w:125" aria-label="${kind} ${esc(n.label)}${state === "locked" ? " (terkunci)" : ""}">` +
        `<img src="assets/${icon}.png" alt="" width="125" height="120"></button>` +
        `<span class="node-label"><small>${kind}</small>${esc(n.label)}</span>`;
      w.querySelector("button").onclick = () => {
        if (state === "locked") return toast("🔒 Selesaikan langkah sebelumnya dulu");
        if (n.type === "materi") showMateri(n);
        else startTopic({ id: n.topic, title: `Latihan ${n.label}` }, { origin: "map", node: n });
      };
      nodes.appendChild(w);
    });
    unit.appendChild(nodes);
    box.appendChild(unit);
  });
}

function showMap() {
  renderMap();
  show("map");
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
  $("materi-title").innerHTML = `<span class="prompt-in">${esc(m.title)}</span>`;
  $("materi-body").innerHTML =
    m.sections.map((s) =>
      `<section class="m-sec"><h3>${esc(s.h)}</h3>` + (s.p ? `<p>${rich(s.p)}</p>` : "") +
      `<ul class="m-ex">${s.ex.map((e) => `<li>${rich(e)}</li>`).join("")}</ul></section>`).join("") +
    `<p class="m-tip">💡 ${rich(m.tip)}</p>`;
  $("materi-done").textContent = loadProg()[node.id] ? "Kembali" : "Selesai";
  show("materi");
  window.scrollTo(0, 0);
  fitText($("materi-title"));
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
  const done = PATH.filter((n) => loadProg()[n.id]).length;
  $("akun-info").textContent = `Progres Map Belajar: ${done} dari ${PATH.length} langkah selesai.`;
}
document.querySelectorAll(".nav-btn").forEach((b) => {
  b.onclick = () => {
    const go = b.dataset.go;
    if (go === "map") showMap();
    else if (go === "akun") { renderAkun(); show("akun"); window.scrollTo(0, 0); }
    else { show("home"); window.scrollTo(0, 0); }
  };
});
$("btn-reset").onclick = () => {
  if (confirm("Hapus semua progres Map Belajar?")) { saveProg({}); renderAkun(); toast("Progres direset"); }
};

window.addEventListener("resize", () => { if (!$("materi").classList.contains("hidden")) fitText($("materi-title")); });
showMap();
