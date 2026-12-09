/* Maskot Hitungo: selalu ada di pojok layar dan ikut berekspresi.
   API (window.Mascot):
     Mascot.benar(teks?)       -> senang (jawaban benar)
     Mascot.salah(teks?)       -> sedih (jawaban salah / waktu habis)
     Mascot.hasil(persen)      -> ekspresi di layar hasil
     Mascot.screen(nama)       -> sapaan singkat saat pindah layar
     Mascot.set(mood, teks, ms)-> manual; mood: "neutral" | "happy" | "sad"
   Gambar berupa SVG di sini (tanpa file gambar), ekspresi diganti lewat atribut data-mood (lihat CSS "MASKOT" di style.css). */
(function () {
  "use strict";
  var INK = "#1d2b2f", GREEN = "#6db230", GREEN_D = "#4f8a22";

  var SVG =
    '<svg class="m-svg" viewBox="0 0 200 250" role="img" aria-label="Maskot Hitungo" xmlns="http://www.w3.org/2000/svg">' +
    '<ellipse cx="100" cy="241" rx="62" ry="7" fill="#000" opacity=".12"/>' +
    '<g class="m-sym" font-family="system-ui,sans-serif" font-weight="800" text-anchor="middle">' +
      '<text x="22" y="48" font-size="34" fill="#f58a1f" class="s1">+</text>' +
      '<text x="180" y="44" font-size="32" fill="#2f86c9" class="s2">÷</text>' +
      '<text x="184" y="100" font-size="34" fill="#f5c518" class="s3">−</text>' +
      '<text x="16" y="104" font-size="26" fill="#e0556a" class="s4">%</text>' +
    '</g>' +
    '<g class="m-all">' +
      // kaki
      '<rect x="66" y="192" width="28" height="40" rx="11" fill="' + GREEN + '" stroke="' + INK + '" stroke-width="4"/>' +
      '<rect x="106" y="192" width="28" height="40" rx="11" fill="' + GREEN + '" stroke="' + INK + '" stroke-width="4"/>' +
      '<ellipse cx="76" cy="234" rx="17" ry="8" fill="' + GREEN + '" stroke="' + INK + '" stroke-width="4"/>' +
      '<ellipse cx="124" cy="234" rx="17" ry="8" fill="' + GREEN + '" stroke="' + INK + '" stroke-width="4"/>' +
      // badan
      '<rect x="38" y="66" width="124" height="142" rx="30" fill="' + GREEN + '" stroke="' + INK + '" stroke-width="4.5"/>' +
      '<text x="62" y="190" font-size="30" font-weight="800" font-family="system-ui,sans-serif" text-anchor="middle" fill="' + GREEN_D + '" opacity=".75">A</text>' +
      // pensil (tangan kiri)
      '<g class="m-pencil" transform="rotate(-10 26 150)">' +
        '<rect x="19" y="102" width="15" height="60" rx="2" fill="#f5b52e" stroke="' + INK + '" stroke-width="3.5"/>' +
        '<polygon points="19,102 34,102 26.5,84" fill="#f3d3a2" stroke="' + INK + '" stroke-width="3.5" stroke-linejoin="round"/>' +
        '<polygon points="23,92 30,92 26.5,84" fill="' + INK + '"/>' +
        '<rect x="19" y="160" width="15" height="11" rx="2" fill="#f08a96" stroke="' + INK + '" stroke-width="3.5"/>' +
      '</g>' +
      '<circle cx="30" cy="150" r="12" fill="' + GREEN + '" stroke="' + INK + '" stroke-width="4"/>' +
      // buku (tangan kanan)
      '<g class="m-book" transform="rotate(5 132 180)">' +
        '<path d="M94 152 L170 152 L170 212 L94 212 Z" fill="#b3282f" stroke="' + INK + '" stroke-width="4" stroke-linejoin="round"/>' +
        '<path d="M98 152 Q110 140 132 148 Q154 140 166 152 Z" fill="#f4e5bf" stroke="' + INK + '" stroke-width="3" stroke-linejoin="round"/>' +
        '<text x="130" y="192" font-size="18" font-weight="800" font-family="system-ui,sans-serif" text-anchor="middle" fill="#f6e9c8" letter-spacing="-.5">MATH</text>' +
      '</g>' +
      '<circle cx="172" cy="162" r="11" fill="' + GREEN + '" stroke="' + INK + '" stroke-width="4"/>' +
      // kacamata
      '<g fill="rgba(255,255,255,.2)" stroke="' + INK + '" stroke-width="3.5">' +
        '<circle cx="77" cy="112" r="20"/><circle cx="123" cy="112" r="20"/>' +
        '<path d="M97 112 Q100 107 103 112" fill="none"/><path d="M57 110 L40 106 M143 110 L160 106" fill="none"/>' +
      '</g>' +
      // mata biasa
      '<g class="m-eyes-n">' +
        '<circle cx="77" cy="113" r="8.5" fill="' + INK + '"/><circle cx="123" cy="113" r="8.5" fill="' + INK + '"/>' +
        '<circle cx="80" cy="110" r="2.8" fill="#fff"/><circle cx="126" cy="110" r="2.8" fill="#fff"/>' +
      '</g>' +
      // mata senang: lengkung ^ ^
      '<g class="m-eyes-h" fill="none" stroke="' + INK + '" stroke-width="5" stroke-linecap="round">' +
        '<path d="M67 116 Q77 100 87 116"/><path d="M113 116 Q123 100 133 116"/>' +
      '</g>' +
      // mata sedih: bulat lebih besar menatap ke bawah + alis miring + air mata
      '<g class="m-eyes-s">' +
        '<circle cx="77" cy="116" r="9" fill="' + INK + '"/><circle cx="123" cy="116" r="9" fill="' + INK + '"/>' +
        '<circle cx="74" cy="113" r="3.2" fill="#fff"/><circle cx="120" cy="113" r="3.2" fill="#fff"/>' +
      '</g>' +
      '<g class="m-brows" fill="none" stroke="' + INK + '" stroke-width="4.5" stroke-linecap="round">' +
        '<path d="M60 96 L90 86"/><path d="M110 86 L140 96"/>' +
      '</g>' +
      '<path class="m-tear" d="M66 128 Q60 138 66 143 Q72 138 66 128 Z" fill="#6cc3f5" stroke="#2f86c9" stroke-width="2"/>' +
      // pipi
      '<g class="m-cheek" fill="#f08a96" opacity=".55"><ellipse cx="60" cy="140" rx="9" ry="5.5"/><ellipse cx="140" cy="140" rx="9" ry="5.5"/></g>' +
      // mulut
      '<path class="m-mouth-n" d="M87 140 Q100 151 113 140" fill="none" stroke="' + INK + '" stroke-width="4.5" stroke-linecap="round"/>' +
      '<g class="m-mouth-h">' +
        '<path d="M82 134 Q100 172 118 134 Z" fill="#3b1420" stroke="' + INK + '" stroke-width="4" stroke-linejoin="round"/>' +
        '<path d="M86 137 Q100 143 114 137 L112 145 Q100 150 88 145 Z" fill="#fff"/>' +
        '<ellipse cx="100" cy="156" rx="9" ry="5" fill="#ea6f7c"/>' +
      '</g>' +
      '<path class="m-mouth-s" d="M87 152 Q100 137 113 152" fill="none" stroke="' + INK + '" stroke-width="4.5" stroke-linecap="round"/>' +
      // topi wisuda
      '<path d="M72 56 L72 72 Q100 86 128 72 L128 56 Z" fill="#25598a" stroke="' + INK + '" stroke-width="4" stroke-linejoin="round"/>' +
      '<polygon points="100,16 166,42 100,68 34,42" fill="#2f6fa6" stroke="' + INK + '" stroke-width="4.5" stroke-linejoin="round"/>' +
      '<circle cx="100" cy="42" r="4.5" fill="#25598a" stroke="' + INK + '" stroke-width="2.5"/>' +
      '<path d="M100 42 L48 50 L44 80" fill="none" stroke="#f2a900" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<rect x="38" y="76" width="12" height="18" rx="3" fill="#f2a900" stroke="' + INK + '" stroke-width="3"/>' +
    '</g>' +
    '</svg>';

  var LINES = {
    benar: ["Hebat!", "Mantap!", "Pintar sekali!", "Betul!", "Yeay, benar!"],
    salah: ["Tidak apa-apa, coba lagi ya!", "Hampir! Lihat pembahasannya.", "Semangat, kamu pasti bisa!", "Salah itu bagian dari belajar."],
    waktu: ["Waktunya habis! Lain kali lebih cepat ya."],
    streak: ["Beruntun! Kamu keren!", "Wah, jawabanmu benar terus!"],
    layar: {
      map: ["Yuk lanjut belajar!", "Pilih langkah berikutnya!"],
      home: ["Mau latihan apa hari ini?", "Pilih topik favoritmu!"],
      quest: ["Selesaikan quest, dapat koin!", "Ambil hadiahmu ya!"],
      rank: ["Kumpulkan poin untuk naik peringkat!"],
      akun: ["Halo! Login supaya masuk peringkat."],
      quiz: ["Kamu pasti bisa!", "Tenang, baca soalnya pelan-pelan."]
    }
  };

  var el, bubble, timer, mood = "neutral", last = {};
  function pick(list, key) {
    if (!list || !list.length) return "";
    var i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && last[key] === i) i = (i + 1) % list.length;   // jangan mengulang kalimat yang sama berturut-turut
    last[key] = i;
    return list[i];
  }

  function build() {
    if (el) return;
    el = document.createElement("div");
    el.className = "mascot";
    el.setAttribute("data-mood", "neutral");
    el.innerHTML = '<div class="m-bubble hidden" aria-hidden="true"></div>' + SVG;
    bubble = el.querySelector(".m-bubble");
    el.querySelector(".m-svg").addEventListener("click", function () {   // disentuh: menyapa
      set(mood === "sad" ? "neutral" : "happy", pick(["Halo, aku Hitungo!", "Ayo berhitung bersamaku!", "Matematika itu seru!"], "tap"), 2200);
    });
    document.body.appendChild(el);
  }

  function set(m, text, ms) {
    build();
    clearTimeout(timer);
    mood = m;
    el.setAttribute("data-mood", m);
    // restart animasi ekspresi
    el.classList.remove("m-go"); void el.offsetWidth; el.classList.add("m-go");
    if (text) { bubble.textContent = text; bubble.classList.remove("hidden"); }
    else bubble.classList.add("hidden");
    if (m !== "neutral" || text) {
      timer = setTimeout(function () {
        mood = "neutral"; el.setAttribute("data-mood", "neutral"); bubble.classList.add("hidden");
      }, ms || 2400);
    }
  }

  var api = {
    set: set,
    benar: function (extra, streak) {
      var t = streak >= 3 ? pick(LINES.streak, "streak") : pick(LINES.benar, "benar");
      set("happy", extra ? t + " " + extra : t, 2300);
    },
    salah: function (text) { set("sad", text || pick(LINES.salah, "salah"), 3000); },
    waktu: function () { set("sad", pick(LINES.waktu, "waktu"), 3000); },
    hasil: function (persen) {
      if (persen >= 70) set("happy", persen === 100 ? "Sempurna! Kamu juara!" : "Kerja bagus!", 4000);
      else if (persen >= 40) set("neutral", "Lumayan! Coba lagi supaya lebih baik.", 4000);
      else set("sad", "Jangan menyerah, ayo coba lagi!", 4000);
    },
    screen: function (name) {
      build();
      document.body.setAttribute("data-screen", name);
      if (name === "welcome" || name === "auth" || name === "result" || name === "materi") return;
      set("neutral", pick(LINES.layar[name], "layar" + name), 2600);
    },
    get mood() { return mood; }
  };
  window.Mascot = api;
  if (document.body) build(); else document.addEventListener("DOMContentLoaded", build);
})();
