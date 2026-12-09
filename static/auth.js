// Akun: login / daftar / verifikasi email / lupa password, plus penyimpanan data per akun di server.
// Dimuat sebelum app.js. app.js memakai Auth.user / Auth.progress dan mengisi Auth.onChange.
// Layar: #welcome (tampilan awal), #auth (form), #akun (tab Akun Saya: Guest / sudah login).

const Auth = (() => {
  const A = { user: null, progress: {}, stats: null, history: [], emailVerify: true, googleId: "", onChange: () => {} };
  const el = (id) => document.getElementById(id);

  async function call(path, body) {
    const opts = { credentials: "same-origin" };
    if (body !== undefined) {
      opts.method = "POST";
      opts.headers = { "Content-Type": "application/json" };
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || "Terjadi kesalahan");
      err.status = res.status; err.data = data;
      throw err;
    }
    return data;
  }

  function apply(me) {
    A.user = me.user || null;
    A.progress = {};
    for (const id of me.progress || []) A.progress[id] = true;
    A.stats = me.stats || null;
    A.history = me.history || [];
    if ("email_verify" in me) A.emailVerify = !!me.email_verify;
    if ("google_client_id" in me) A.googleId = me.google_client_id || "";
  }

  function clearUser() { A.user = null; A.progress = {}; A.stats = null; A.history = []; }
  function sessionExpired() { clearUser(); toast("Sesi habis, silakan login lagi"); A.onChange(); }
  const handle = (err) => { if (err.status === 401) sessionExpired(); else toast("Gagal menyimpan ke server"); };

  // ---- mode Guest (ingat pilihan di perangkat ini) ----
  let guestMem = false;
  A.isGuest = () => { try { return localStorage.getItem("mq_guest") === "1"; } catch (e) { return guestMem; } };
  A.setGuest = (v) => { guestMem = v; try { v ? localStorage.setItem("mq_guest", "1") : localStorage.removeItem("mq_guest"); } catch (e) { /* abaikan */ } };

  // ---- dipakai app.js ----
  A.init = async () => {
    try { apply(await call("/api/me")); } catch (e) { /* server tanpa akun / offline: tetap mode tamu */ }
  };
  A.markDone = (id) => {
    if (A.progress[id]) return;
    A.progress[id] = true;
    call("/api/progress", { done: [id] }).catch(handle);
  };
  A.resetProgress = async () => {
    A.progress = {};
    try { await call("/api/progress/reset", {}); } catch (e) { handle(e); }
  };
  A.resetData = async () => {   // "Hapus data": progres + riwayat, akun tetap
    try { apply(await call("/api/data/reset", {})); return true; } catch (e) { handle(e); return false; }
  };
  A.record = (r) => {   // riwayat satu sesi latihan
    if (!A.user) return;
    call("/api/history", r).then(async () => { apply(await call("/api/me")); }).catch(() => {});
  };


  // ---- Login dengan Google (Google Identity Services; aktif kalau server punya GOOGLE_CLIENT_ID) ----
  let gisPromise = null, gisReady = false;
  function loadGis() {
    if (!gisPromise) {
      gisPromise = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "https://accounts.google.com/gsi/client";
        s.async = true;
        s.onload = resolve;
        s.onerror = () => { gisPromise = null; reject(new Error("gagal memuat Google")); };
        document.head.append(s);
      });
    }
    return gisPromise;
  }

  async function onGoogle(resp) {
    if (busy || !resp || !resp.credential) return;
    busy = true; say("");
    try {
      await loggedIn(await call("/api/auth/google", { credential: resp.credential }));
    } catch (e) { say(e.message); }
    finally { busy = false; }
  }

  async function renderGoogle() {
    const wrap = el("g-wrap");
    const want = !!A.googleId && (mode === "login" || mode === "signup");
    wrap.classList.toggle("hidden", !want);
    if (!want) return;
    try {
      await loadGis();
      if (!gisReady) {
        google.accounts.id.initialize({ client_id: A.googleId, callback: onGoogle, ux_mode: "popup" });
        gisReady = true;
      }
      const box = el("g-btn");
      box.innerHTML = "";
      google.accounts.id.renderButton(box, {
        type: "standard", theme: "outline", size: "large", shape: "pill", logo_alignment: "left",
        text: mode === "signup" ? "signup_with" : "signin_with", locale: "id",
        width: Math.min(300, Math.max(200, el("akun-form").clientWidth - 48)),
      });
    } catch (e) {
      wrap.classList.add("hidden");   // offline / diblokir: form email tetap bisa dipakai
    }
  }

  // ---- form login / daftar (sistem tidak berubah, hanya tempatnya) ----
  const MODES = {
    login:  { title: "", lead: "", fields: ["email", "password"], submit: "Masuk", pw: "current-password" },
    signup: { title: "Daftar", lead: "Buat akun baru untuk menyimpan progres belajarmu.", fields: ["name", "email", "password"], submit: "Daftar", pw: "new-password" },
    verify: { title: "Cek Emailmu", lead: "", fields: ["code"], submit: "Verifikasi" },
    forgot: { title: "Lupa Password", lead: "Masukkan emailmu, kami kirim kode untuk membuat password baru.", fields: ["email"], submit: "Kirim Kode" },
    reset:  { title: "Password Baru", lead: "", fields: ["code", "password"], submit: "Simpan Password", pw: "new-password" },
  };
  let mode = "login", pendingEmail = "", busy = false, resendAt = 0, origin = "welcome";

  function say(text, info) {
    const m = el("form-msg");
    m.textContent = text || "";
    m.classList.toggle("info", !!info);
  }
  const devNote = (dev) => dev ? " (Mode dev: SMTP belum disetel, kode ada di terminal server.)" : "";

  function link(text, fn) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "text-link"; b.textContent = text; b.onclick = fn;
    return b;
  }
  const plain = (text) => { const s = document.createElement("span"); s.textContent = text; return s; };

  function setPwVisible(on) {
    el("f-password").type = on ? "text" : "password";
    el("pw-toggle").classList.toggle("on", on);
    el("pw-toggle").setAttribute("aria-label", on ? "Sembunyikan password" : "Tampilkan password");
  }

  function setMode(next, note, info) {
    mode = next;
    const cfg = MODES[mode];
    show("auth");
    window.scrollTo(0, 0);
    el("form-title").textContent = cfg.title;
    el("form-lead").textContent = mode === "verify" ? `Kami mengirim kode 6 angka ke ${pendingEmail}.`
      : (mode === "signup" && A.emailVerify) ? "Buat akun baru. Kami akan kirim kode verifikasi ke emailmu." : cfg.lead;
    document.querySelectorAll("#akun-form .af").forEach((d) => d.classList.toggle("hidden", !cfg.fields.includes(d.dataset.f)));
    el("l-password").textContent = mode === "reset" ? "Password baru" : "Password";
    el("forgot-link").classList.toggle("hidden", !(mode === "login" && A.emailVerify));
    el("f-password").autocomplete = cfg.pw || "current-password";
    el("f-password").placeholder = mode === "reset" ? "Password baru" : "Password";
    setPwVisible(false);
    el("form-submit").textContent = cfg.submit;
    el("form-submit").disabled = false;
    if (cfg.fields.includes("email") && pendingEmail && !el("f-email").value) el("f-email").value = pendingEmail;
    el("f-code").value = ""; if (mode !== "login") el("f-password").value = "";
    say(note, info);

    const links = el("form-links");
    links.innerHTML = "";
    if (mode === "login") {
      links.append(plain("Belum punya akun?"), link("Daftar sekarang", () => setMode("signup")));
    } else if (mode === "signup") {
      links.append(plain("Sudah punya akun?"), link("Masuk", () => setMode("login")));
    } else if (mode === "forgot") {
      links.append(link("Kembali ke Masuk", () => setMode("login")));
    } else {
      links.append(link("Kirim ulang kode", resend));
    }
    renderGoogle();
    const first = cfg.fields[0];
    setTimeout(() => el(first === "code" ? "f-code" : "f-" + first).focus(), 30);
  }

  // Buka layar form. from: "welcome" (tampilan awal) atau "akun" (tab Akun Saya)
  A.openAuth = (from, m) => { origin = from; pendingEmail = ""; setMode(m || "login"); };

  function leaveAuth() {   // tombol Kembali
    pendingEmail = "";
    if (origin === "akun") { renderAkun(); show("akun"); } else show("welcome");
    window.scrollTo(0, 0);
  }

  async function resend() {
    if (Date.now() < resendAt) return say(`Tunggu ${Math.ceil((resendAt - Date.now()) / 1000)} detik dulu ya.`);
    try {
      const r = mode === "verify" ? await call("/api/auth/resend", { email: pendingEmail }) : await call("/api/auth/forgot", { email: pendingEmail });
      resendAt = Date.now() + 60000;
      say("Kode baru sudah dikirim." + devNote(r.dev_mode), true);
    } catch (e) { say(e.message); }
  }

  // Progres tamu (di perangkat ini) digabung ke akun yang baru login, lalu dihapus dari perangkat
  async function mergeGuest() {
    const guest = typeof takeGuestProgress === "function" ? takeGuestProgress() : [];
    const fresh = guest.filter((id) => !A.progress[id]);
    if (!fresh.length) return;
    try {
      const r = await call("/api/progress", { done: guest });
      for (const id of r.progress) A.progress[id] = true;
      toast("Progres Guest digabung ke akunmu");
    } catch (e) { /* abaikan */ }
  }

  async function loggedIn(me) {
    apply(me);
    if (window.GameStore) GameStore.pindah(A.user && A.user.id);   // koin/streak/quest berpindah ke milik akun ini (akun baru = 0)
    await mergeGuest();
    pendingEmail = "";
    for (const id of ["f-email", "f-password", "f-code", "f-name"]) el(id).value = "";
    A.setGuest(false);
    toast(`Halo, ${A.user.name}! 👋`);
    if (origin === "akun") { renderAkun(); show("akun"); } else { mapScrollY = null; showMap(); }
    window.scrollTo(0, 0);
  }

  async function submit(ev) {
    ev.preventDefault();
    if (busy) return;
    const email = el("f-email").value.trim(), password = el("f-password").value;
    const code = el("f-code").value.trim(), name = el("f-name").value.trim();
    const cfg = MODES[mode];
    if (cfg.fields.includes("email") && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return say("Isi email yang valid ya.");
    if (cfg.fields.includes("password") && mode !== "login" && password.length < 8) return say("Password minimal 8 karakter.");
    if (cfg.fields.includes("password") && mode === "login" && !password) return say("Isi passwordmu.");
    if (cfg.fields.includes("code") && !/^\d{6}$/.test(code)) return say("Kode terdiri dari 6 angka.");

    busy = true; el("form-submit").disabled = true; say("");
    try {
      if (mode === "login") {
        await loggedIn(await call("/api/auth/login", { email, password }));
      } else if (mode === "signup") {
        const r = await call("/api/auth/register", { name, email, password });
        if (r.user) return await loggedIn(r);   // verifikasi email dimatikan: langsung masuk
        pendingEmail = r.email; resendAt = Date.now() + 60000;
        setMode("verify", "Kode terkirim." + devNote(r.dev_mode), true);
      } else if (mode === "verify") {
        await loggedIn(await call("/api/auth/verify", { email: pendingEmail, code }));
      } else if (mode === "forgot") {
        const r = await call("/api/auth/forgot", { email });
        pendingEmail = email; resendAt = Date.now() + 60000;
        setMode("reset", "Kalau emailnya terdaftar, kode sudah dikirim." + devNote(r.dev_mode), true);
      } else if (mode === "reset") {
        await loggedIn(await call("/api/auth/reset", { email: pendingEmail, code, password }));
      }
    } catch (e) {
      if (mode === "login" && e.data && e.data.needs_verify) {
        pendingEmail = email; resendAt = Date.now() + 60000;
        setMode("verify", e.message + devNote(e.data.dev_mode), true);
      } else {
        say(e.message);
      }
    } finally {
      busy = false; el("form-submit").disabled = false;
    }
  }

  // ---- tab Akun Saya ----
  A.render = () => {
    el("akun-guest").classList.toggle("hidden", !!A.user);
    el("akun-user").classList.toggle("hidden", !A.user);
    if (!A.user) return;
    el("user-initial").textContent = (A.user.name || "?").trim().charAt(0);
    el("user-name").textContent = A.user.name;
    el("user-email").textContent = A.user.email;
    const s = A.stats || { sessions: 0, correct: 0, total: 0 };
    const pct = s.total ? Math.round((s.correct / s.total) * 100) : 0;
    el("user-stats").innerHTML =
      `<div class="stat"><b>${s.sessions}</b><span>Sesi latihan</span></div>` +
      `<div class="stat"><b>${s.correct}</b><span>Soal benar</span></div>` +
      `<div class="stat"><b>${pct}%</b><span>Akurasi</span></div>`;
    const box = el("user-history");
    box.innerHTML = "";
    if (A.history.length) {
      const MODE = { practice: "Practice", map: "Map Belajar", review: "Review" };
      const h = document.createElement("h3"); h.textContent = "Latihan terakhir"; box.append(h);
      const ul = document.createElement("ul");
      for (const r of A.history) {
        const li = document.createElement("li");
        const left = document.createElement("div");
        left.textContent = r.topic;
        const sm = document.createElement("small");
        sm.textContent = `${MODE[r.mode] || r.mode} · ${new Date(r.at * 1000).toLocaleDateString("id-ID", { day: "numeric", month: "short" })}`;
        left.append(sm);
        const b = document.createElement("b"); b.textContent = `${r.correct}/${r.total}`;
        li.append(left, b); ul.append(li);
      }
      box.append(ul);
    }
  };

  // ---- tombol-tombol ----
  el("w-login").onclick = () => A.openAuth("welcome", "login");
  el("w-guest").onclick = () => { A.setGuest(true); mapScrollY = null; showMap(); window.scrollTo(0, 0); };
  el("btn-login").onclick = () => A.openAuth("akun", "login");
  el("form-back").onclick = leaveAuth;
  el("forgot-link").onclick = () => { pendingEmail = el("f-email").value.trim(); setMode("forgot"); };
  el("akun-form").addEventListener("submit", submit);
  el("pw-toggle").onclick = () => setPwVisible(el("f-password").type === "password");
  el("f-code").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6); });
  el("btn-logout").onclick = async () => {
    if (window.GameStore) { try { await GameStore.kirimSekarang(false); } catch (e) { /* abaikan */ } }   // simpan dulu sebelum sesi berakhir
    try { await call("/api/auth/logout", {}); } catch (e) { /* tetap keluar di sisi browser */ }
    clearUser();
    if (window.GameStore) GameStore.pindah(null);   // kembali ke data Guest di perangkat ini
    A.setGuest(false);
    show("welcome");
    window.scrollTo(0, 0);
    toast("Kamu sudah keluar");
  };

  return A;
})();
