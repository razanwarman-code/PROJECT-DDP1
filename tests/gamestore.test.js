// Menguji static/gamestore.js: koin/streak/quest dipisah per akun dan disinkronkan ke server.
const test = require('node:test');
const assert = require('node:assert/strict');

function pasang(serverData) {
  const ls = {};
  globalThis.localStorage = {
    getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; }
  };
  const panggilan = [];
  globalThis.fetch = async (url, opt = {}) => {
    panggilan.push({ url, method: opt.method || 'GET', body: opt.body ? JSON.parse(opt.body) : null });
    if (opt.method === 'POST') return { ok: true, json: async () => ({ ok: true }) };
    return { ok: true, json: async () => ({ data: serverData === undefined ? null : serverData }) };
  };
  delete globalThis.GameStore;
  delete require.cache[require.resolve('../static/gamestore.js')];
  require('../static/gamestore.js');
  return { ls, panggilan, G: globalThis.GameStore };
}

test('guest memakai kunci biasa, tidak menyentuh server', async () => {
  const { ls, panggilan, G } = pasang();
  await G.pindah(null);
  G.storage.setItem('rewards', '{"koin":5}');
  assert.equal(ls.rewards, '{"koin":5}');
  assert.equal(panggilan.length, 0);
});

test('akun baru mulai dari 0: data guest dan akun lain tidak terlihat', async () => {
  const { ls, G } = pasang(null);
  G.storage.setItem('rewards', '{"koin":99}');       // data guest
  await G.pindah(7);
  assert.equal(G.storage.getItem('rewards'), null);
  G.storage.setItem('rewards', '{"koin":4}');
  assert.equal(ls['rewards:u7'], '{"koin":4}');
  await G.pindah(8);
  assert.equal(G.storage.getItem('rewards'), null);   // akun 8 tidak melihat milik akun 7
  await G.pindah(null);
  assert.equal(G.storage.getItem('rewards'), '{"koin":99}');
});

test('data dari server menggantikan data lokal akun, lalu perubahan dikirim kembali', async () => {
  const { G, panggilan } = pasang({ rewards: '{"koin":50}', quests: '{"hari":{}}' });
  await G.pindah(3);
  assert.equal(G.storage.getItem('rewards'), '{"koin":50}');
  G.storage.setItem('rewards', '{"koin":55}');
  await G.kirimSekarang(false);
  const post = panggilan.filter((p) => p.method === 'POST').pop();
  assert.equal(post.url, '/api/game');
  assert.equal(post.body.rewards, '{"koin":55}');
  assert.equal(post.body.akun, 3);   // penanda akun, supaya server bisa menolak kalau sesi sudah berganti
});

test('belum selesai menarik dari server: tidak mengirim apa pun (supaya data server tidak tertimpa)', async () => {
  const { G, panggilan } = pasang({ rewards: '{"koin":50}' });
  const p = G.pindah(3);                       // belum di-await
  G.storage.setItem('rewards', '{"koin":0}');
  await G.kirimSekarang(false);
  assert.equal(panggilan.filter((x) => x.method === 'POST').length, 0);
  await p;
});

test('akun yang belum punya data di server: data lokal akun itu dikirim sekali', async () => {
  const { G, panggilan } = pasang(null);
  await G.pindah(9);
  assert.equal(panggilan.filter((x) => x.method === 'POST').length, 1);
});

test('reset: koin/streak/quest akun aktif dikosongkan, akun lain tetap, dan keadaan kosong dikirim ke server', async () => {
  const { ls, G, panggilan } = pasang({ rewards: '{"koin":50}', quests: '{"poin":{}}' });
  await G.pindah(3);
  G.storage.setItem('rewards', '{"koin":55}');           // simpanan tertunda dari sebelum reset
  ls['rewards:u4'] = '{"koin":9}';                       // akun lain di perangkat yang sama
  let dimuatUlang = 0;
  globalThis.Rewards = { muatUlang: () => { dimuatUlang++; } };
  globalThis.Quests = { muatUlang: () => { dimuatUlang++; } };
  await G.reset();
  assert.equal(G.storage.getItem('rewards'), null);
  assert.equal(G.storage.getItem('quests'), null);
  assert.equal(ls['rewards:u4'], '{"koin":9}');
  assert.equal(dimuatUlang, 2);
  const post = panggilan.filter((p) => p.method === 'POST').pop();
  assert.equal(post.body.akun, 3);
  assert.equal(post.body.rewards, undefined);            // tidak ada data lama yang ikut terkirim
  delete globalThis.Rewards; delete globalThis.Quests;
});

test('reset sebagai guest: kunci biasa dikosongkan dan tidak ada yang dikirim ke server', async () => {
  const { ls, G, panggilan } = pasang();
  await G.pindah(null);
  G.storage.setItem('rewards', '{"koin":5}');
  G.storage.setItem('quests', '{"poin":{}}');
  ls['rewards:u7'] = '{"koin":9}';                       // data akun di perangkat yang sama tidak ikut terhapus
  await G.reset();
  assert.equal(ls.rewards, undefined);
  assert.equal(ls.quests, undefined);
  assert.equal(ls['rewards:u7'], '{"koin":9}');
  assert.equal(panggilan.length, 0);
});
