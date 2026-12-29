import { initializeApp, deleteApp, getApps } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInAnonymously, signInWithCustomToken } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  runTransaction
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const DEFAULT_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCwMb_xJnFr3j59UxzkrLJ1dHlbZ3fseAQ',
  authDomain: 'pass-gate-a19f2.firebaseapp.com',
  projectId: 'pass-gate-a19f2',
  storageBucket: 'pass-gate-a19f2.firebasestorage.app',
  messagingSenderId: '611195989501',
  appId: '1:611195989501:web:3ac5788be63ecbdf4bbd94'
};

const KEYS = {
  users: 'pg_shop_users_v3',
  games: 'pg_shop_games_v3',
  products: 'pg_shop_products_v3',
  orders: 'pg_shop_orders_v3',
  topups: 'pg_shop_topups_v3',
  notifications: 'pg_shop_notifications_v3',
  session: 'pg_shop_session_v3',
  dbConfig: 'pg_shop_db_config_v3',
  soundMuted: 'pg_shop_sound_muted_v3'
};

const DEFAULT_GAMES = ['Roblox', 'Liên Quân', 'Genshin Impact', 'Valorant'];
const OWNER_USER = 'admin';
const OWNER_PASS = 'hoicc';
const PLACEHOLDER_IMG = 'https://placehold.co/600x450/0f172a/818cf8?text=Game+Item';
const appId = typeof __app_id !== 'undefined' ? __app_id : 'passgate-shop';

const memStore = {};
let cloudEnabled = false;
let db = null;
let auth = null;
let currentAuthUser = null;
let unsubscribers = [];

let usersList = [];
let gamesList = [];
let productsList = [];
let ordersList = [];
let topupsList = [];
let notificationsList = [];

let selectedGame = 'all';
let authMode = 'login';
let currentView = 'shop';
let selectedProductId = null;
let isSubmittingProduct = false;
let isSubmittingOrder = false;
let isSubmittingTopup = false;
let soundMuted = false;

function readLocal(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw !== null) return JSON.parse(raw);
  } catch (e) {}
  return Object.prototype.hasOwnProperty.call(memStore, key) ? memStore[key] : fallback;
}

function writeLocal(key, val) {
  memStore[key] = val;
  try {
    window.localStorage.setItem(key, JSON.stringify(val));
  } catch (e) {}
}

function fmtPrice(n) {
  return Number(n || 0).toLocaleString('vi-VN') + 'đ';
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function refreshIcons() {
  try { lucide.createIcons(); } catch (e) {}
}

// ====== AUDIO (TING) ======
let audioCtx = null;
function unlockAudio() {
  if (soundMuted) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  } catch (e) {}
}

function playTing() {
  if (soundMuted) return;
  try {
    unlockAudio();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const osc1 = audioCtx.createOscillator();
    const osc2 = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(1174.66, now);
    osc1.frequency.exponentialRampToValueAtTime(1760, now + 0.09);
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(2349.32, now);
    osc2.frequency.exponentialRampToValueAtTime(3520, now + 0.07);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.24, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.62);
    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(audioCtx.destination);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.65);
    osc2.stop(now + 0.65);
  } catch (e) {}
}

function toggleSound() {
  soundMuted = !soundMuted;
  writeLocal(KEYS.soundMuted, soundMuted);
  updateSoundIcon();
  if (!soundMuted) {
    playTing();
    showToast('Đã bật âm thanh', 'Tiếng "Ting" thông báo đã bật.', 'info');
  } else {
    showToast('Đã tắt tiếng', 'Âm thanh "Ting" đã tắt.', 'info');
  }
}

function updateSoundIcon() {
  const icon = document.getElementById('sound-icon');
  if (!icon) return;
  icon.setAttribute('data-lucide', soundMuted ? 'volume-x' : 'volume-2');
  refreshIcons();
}

window.addEventListener('pointerdown', unlockAudio, { once: true });
window.addEventListener('keydown', unlockAudio, { once: true });

function showToast(title, msg, type = 'info') {
  try {
    const box = document.getElementById('toast-container');
    if (!box) return;
    const styles = {
      success: 'border-emerald-500/40 bg-emerald-950/95 text-emerald-100',
      warn: 'border-amber-500/40 bg-amber-950/95 text-amber-100',
      error: 'border-rose-500/40 bg-rose-950/95 text-rose-100',
      info: 'border-indigo-500/40 bg-slate-900/95 text-slate-100'
    };
    const el = document.createElement('div');
    el.className = `pointer-events-auto toast-enter border rounded-xl p-3.5 shadow-2xl backdrop-blur-md ${styles[type] || styles.info}`;
    el.innerHTML = `<div class="font-bold text-sm">${escapeHtml(title)}</div><div class="text-xs opacity-90 mt-0.5">${escapeHtml(msg)}</div>`;
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 250);
    }, 4200);
  } catch (e) {}
}

// ====== FIREBASE & STORAGE ======
const publicCol = (name) => collection(db, 'artifacts', appId, 'public', 'data', name);
const publicDoc = (name, id) => doc(db, 'artifacts', appId, 'public', 'data', name, String(id));

function resolveFirebaseConfig() {
  const override = readLocal(KEYS.dbConfig, null);
  if (override && typeof override === 'object' && override.apiKey && override.projectId) {
    return { config: override, source: 'override' };
  }
  if (DEFAULT_FIREBASE_CONFIG.apiKey && DEFAULT_FIREBASE_CONFIG.projectId) {
    return { config: DEFAULT_FIREBASE_CONFIG, source: 'default' };
  }
  return { config: null, source: 'none' };
}

function syncConfigTextarea() {
  const area = document.getElementById('firebase-config-input');
  if (!area) return;
  const override = readLocal(KEYS.dbConfig, null);
  area.value = JSON.stringify(override || DEFAULT_FIREBASE_CONFIG, null, 2);
}

function updateDbCounts() {
  const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setText('db-count-products', productsList.length);
  setText('db-count-orders', ordersList.length);
  setText('db-count-users', usersList.filter((u) => u.username !== OWNER_USER).length);
  setText('db-count-notifs', gamesList.length);
}

function updateDbStatusUI(isCloud, message) {
  const mini = document.getElementById('db-mini-status');
  const badge = document.getElementById('db-mode-badge');
  const log = document.getElementById('db-status-log');
  const bannerText = document.getElementById('sync-banner-text');
  const bannerHint = document.getElementById('sync-banner-hint');

  if (mini) mini.textContent = isCloud ? 'Firestore Cloud' : 'LocalStorage';
  if (badge) {
    badge.textContent = isCloud ? 'Đã kết nối: Firebase Firestore' : 'Dự phòng: LocalStorage';
    badge.className = `px-3 py-1 rounded-full text-xs font-bold ${
      isCloud
        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
        : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
    }`;
  }
  if (bannerText) {
    bannerText.className = isCloud ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-medium';
    bannerText.textContent = isCloud
      ? 'Đồng bộ đám mây Firebase Firestore đang hoạt động (Real-Time).'
      : 'Đang chạy dự phòng LocalStorage (chưa bật đồng bộ đám mây Firebase Firestore).';
  }
  if (bannerHint) {
    bannerHint.textContent = isCloud ? 'Mọi thiết bị dùng chung 1 kho dữ liệu.' : 'Khác máy sẽ không thấy dữ liệu.';
  }
  if (log && message) {
    log.textContent = message;
    log.className = `text-xs font-mono pt-1 ${isCloud ? 'text-emerald-400' : 'text-amber-400'}`;
  }
  updateDbCounts();
}

function clearListeners() {
  unsubscribers.forEach((fn) => { try { fn(); } catch (e) {} });
  unsubscribers = [];
}

function ensureLocalSeed() {
  soundMuted = Boolean(readLocal(KEYS.soundMuted, false));
  updateSoundIcon();

  const savedGames = readLocal(KEYS.games, null);
  gamesList = Array.isArray(savedGames) && savedGames.length ? savedGames : [...DEFAULT_GAMES];
  writeLocal(KEYS.games, gamesList);

  const existingUsers = readLocal(KEYS.users, []);
  const customers = (Array.isArray(existingUsers) ? existingUsers : []).filter((u) => u && u.username && u.username !== OWNER_USER);
  usersList = [{ username: OWNER_USER, password: OWNER_PASS, role: 'admin', balance: 0, email: '', phone: '' }, ...customers];
  writeLocal(KEYS.users, usersList);

  productsList = Array.isArray(readLocal(KEYS.products, [])) ? readLocal(KEYS.products, []) : [];
  ordersList = Array.isArray(readLocal(KEYS.orders, [])) ? readLocal(KEYS.orders, []) : [];
  topupsList = Array.isArray(readLocal(KEYS.topups, [])) ? readLocal(KEYS.topups, []) : [];
  notificationsList = Array.isArray(readLocal(KEYS.notifications, [])) ? readLocal(KEYS.notifications, []) : [];
}

async function initFirebase() {
  clearListeners();
  cloudEnabled = false;
  db = null;
  auth = null;
  currentAuthUser = null;

  try {
    const { config, source } = resolveFirebaseConfig();
    if (!config) {
      updateDbStatusUI(false, 'Chưa có firebaseConfig. Đang dùng LocalStorage.');
      return;
    }

    for (const existingApp of getApps()) { try { await deleteApp(existingApp); } catch (e) {} }

    const fbApp = initializeApp(config);
    db = getFirestore(fbApp);
    auth = getAuth(fbApp);

    if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
      await signInWithCustomToken(auth, __initial_auth_token);
    } else {
      await signInAnonymously(auth);
    }
    currentAuthUser = auth.currentUser;
    if (!currentAuthUser) throw new Error('Không thể xác thực Firebase Auth.');

    await setDoc(publicDoc('users', OWNER_USER), { username: OWNER_USER, password: OWNER_PASS, role: 'admin' }, { merge: true });

    for (const g of DEFAULT_GAMES) {
      await setDoc(publicDoc('games', encodeURIComponent(g.toLowerCase())), { name: g, createdAt: Date.now() }, { merge: true });
    }

    cloudEnabled = true;
    updateDbStatusUI(true, `Đang đồng bộ thời gian thực (${source}).`);

    unsubscribers.push(
      onSnapshot(publicCol('games'), (snap) => {
        const remoteGames = snap.docs.map((d) => String(d.data()?.name || '').trim()).filter(Boolean);
        if (remoteGames.length) {
          gamesList = Array.from(new Set(remoteGames));
          writeLocal(KEYS.games, gamesList);
        }
        refreshGameUI();
      })
    );

    unsubscribers.push(
      onSnapshot(publicCol('products'), (snap) => {
        productsList = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        writeLocal(KEYS.products, productsList);
        renderGameTabs();
        renderShop();
        if (currentView === 'admin') renderAdminProducts();
        updateDbCounts();
      }, (err) => updateDbStatusUI(false, `Lỗi products: ${err.message}`))
    );

    unsubscribers.push(
      onSnapshot(publicCol('orders'), (snap) => {
        ordersList = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        writeLocal(KEYS.orders, ordersList);
        updateBadges();
        if (currentView === 'orders') renderCustomerOrders();
        if (currentView === 'account') renderAccountView();
        if (currentView === 'admin') renderAdminOrders();
        updateDbCounts();
      })
    );

    unsubscribers.push(
      onSnapshot(publicCol('topups'), (snap) => {
        topupsList = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        writeLocal(KEYS.topups, topupsList);
        updateBadges();
        if (currentView === 'topup') renderCustomerTopups();
        if (currentView === 'account') renderAccountView();
        if (currentView === 'admin') renderAdminTopups();
      })
    );

    unsubscribers.push(
      onSnapshot(publicCol('users'), (snap) => {
        const remote = snap.docs.map((d) => d.data()).filter((u) => u && u.username);
        const customers = remote.filter((u) => u.username !== OWNER_USER);
        const ownerRemote = remote.find((u) => u.username === OWNER_USER);
        usersList = [{
          username: OWNER_USER,
          password: ownerRemote?.password || OWNER_PASS,
          role: 'admin',
          balance: 0,
          email: ownerRemote?.email || '',
          phone: ownerRemote?.phone || ''
        }, ...customers];
        writeLocal(KEYS.users, usersList);
        updateHeader();
        updateBalanceUI();
        if (currentView === 'account') renderAccountView();
        updateDbCounts();
      })
    );

    unsubscribers.push(
      onSnapshot(publicCol('notifications'), (snap) => {
        notificationsList = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
        writeLocal(KEYS.notifications, notificationsList);
        consumeNotifications();
      })
    );
  } catch (err) {
    cloudEnabled = false;
    updateDbStatusUI(false, `Fallback LocalStorage: ${err?.message || 'lỗi kết nối'}`);
  }
}

// ====== SHARED HELPERS ======
function renderList(elId, items, emptyHtml, rowHtml) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.innerHTML = items.length ? items.map(rowHtml).join('') : emptyHtml;
}

function refreshGameUI() {
  renderGameTabs();
  renderGameSelect();
  renderAdminGames();
  renderShop();
  updateDbCounts();
}

// ====== GAME CATEGORIES ======
function renderGameTabs() {
  const box = document.getElementById('game-tabs');
  if (!box) return;
  const items = ['all', ...gamesList];
  box.innerHTML = items.map((g) => {
    const active = selectedGame === g;
    const label = g === 'all' ? 'Tất cả game' : g;
    const count = g === 'all' ? productsList.length : productsList.filter((p) => (p.game || 'Khác') === g).length;
    return `
      <button type="button" onclick="window.app.selectGame('${escapeHtml(g)}')" class="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap border transition ${
        active
          ? 'bg-indigo-600 text-white border-indigo-500'
          : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
      }">
        ${escapeHtml(label)} <span class="ml-1 opacity-75">(${count})</span>
      </button>
    `;
  }).join('');
}

function selectGame(game) {
  selectedGame = game || 'all';
  renderGameTabs();
  renderShop();
}

function renderGameSelect() {
  const sel = document.getElementById('p-game');
  if (!sel) return;
  const cur = sel.value;
  const opts = gamesList.length ? gamesList : ['Khác'];
  sel.innerHTML = opts.map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');
  if (cur && opts.includes(cur)) sel.value = cur;
}

function renderAdminGames() {
  renderList(
    'admin-games-list',
    gamesList,
    `<div class="text-xs text-slate-500">Chưa có mục game nào.</div>`,
    (g) => `
      <span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold text-indigo-300">
        <span>${escapeHtml(g)}</span>
        <button type="button" onclick="window.app.deleteGame('${escapeHtml(g)}')" class="text-rose-400 hover:text-rose-200">×</button>
      </span>
    `
  );
}

async function handleAddGame(e) {
  e.preventDefault();
  if (getSession()?.role !== 'admin') return;
  const name = document.getElementById('g-name').value.trim();
  if (!name) return;
  if (gamesList.some((g) => g.toLowerCase() === name.toLowerCase())) {
    showToast('Đã tồn tại', 'Mục game này đã có.', 'warn');
    return;
  }
  gamesList.push(name);
  writeLocal(KEYS.games, gamesList);
  if (cloudEnabled && currentAuthUser) {
    try { await setDoc(publicDoc('games', encodeURIComponent(name.toLowerCase())), { name, createdAt: Date.now() }); } catch (err) {}
  }
  e.target.reset();
  selectedGame = name;
  refreshGameUI();
  showToast('Đã thêm mục game', `Đã tạo mục "${name}".`, 'success');
}

async function deleteGame(name) {
  if (getSession()?.role !== 'admin') return;
  gamesList = gamesList.filter((g) => g !== name);
  writeLocal(KEYS.games, gamesList);
  if (cloudEnabled && currentAuthUser) {
    try { await deleteDoc(publicDoc('games', encodeURIComponent(name.toLowerCase()))); } catch (err) {}
  }
  if (selectedGame === name) selectedGame = 'all';
  refreshGameUI();
  showToast('Đã xóa mục game', `Đã gỡ "${name}".`, 'info');
}

// ====== AUTH & NAVIGATION ======
function getSession() {
  const s = readLocal(KEYS.session, null);
  if (!s || !s.username) return null;
  return { username: String(s.username), role: s.username === OWNER_USER ? 'admin' : 'customer' };
}

function getUserRecord(username) {
  return usersList.find((x) => x.username === username) || null;
}

function getUserBalance(username) {
  return Math.max(0, Number(getUserRecord(username)?.balance || 0));
}

function updateBalanceUI() {
  const s = getSession();
  const bal = s && s.role === 'customer' ? fmtPrice(getUserBalance(s.username)) : '0đ';
  ['topup-balance-display', 'acc-balance'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = bal;
  });
}

function openModal(id) { document.getElementById(id)?.classList.remove('hidden'); refreshIcons(); }
function closeModal(id) { document.getElementById(id)?.classList.add('hidden'); }
function openAuthModal(mode = 'login') { setAuthMode(mode); openModal('auth-modal'); }

function setAuthMode(mode) {
  authMode = mode === 'register' ? 'register' : 'login';
  document.getElementById('auth-modal-title').textContent = authMode === 'login' ? 'Đăng nhập' : 'Đăng ký khách';
  document.getElementById('auth-submit-btn').textContent = authMode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản';
  document.getElementById('tab-login').className = authMode === 'login'
    ? 'flex-1 py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-indigo-600 text-white'
    : 'flex-1 py-1.5 rounded-lg text-xs sm:text-sm font-semibold text-slate-400';
  document.getElementById('tab-register').className = authMode === 'register'
    ? 'flex-1 py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-indigo-600 text-white'
    : 'flex-1 py-1.5 rounded-lg text-xs sm:text-sm font-semibold text-slate-400';
}

async function handleAuth(e) {
  e.preventDefault();
  unlockAudio();
  const username = document.getElementById('auth-user').value.trim();
  const password = document.getElementById('auth-pass').value;
  if (authMode === 'register') {
    if (username.toLowerCase() === OWNER_USER) { showToast('Không thể đăng ký', 'Tên tài khoản này đã được sử dụng.', 'error'); return; }
    if (usersList.some((u) => u.username.toLowerCase() === username.toLowerCase())) { showToast('Trùng tên tài khoản', 'Vui lòng chọn tên khác.', 'error'); return; }
    const newUser = { username, password, role: 'customer', balance: 0, email: '', phone: '', createdAt: Date.now() };
    usersList.push(newUser);
    writeLocal(KEYS.users, usersList);
    if (cloudEnabled && currentAuthUser) { try { await setDoc(publicDoc('users', username.toLowerCase()), newUser); } catch (err) {} }
    writeLocal(KEYS.session, { username, role: 'customer' });
    showToast('Đăng ký thành công', `Chào mừng ${username}!`, 'success');
  } else {
    const ownerPass = getUserRecord(OWNER_USER)?.password || OWNER_PASS;
    const matched = (username === OWNER_USER && password === ownerPass)
      ? { username: OWNER_USER, role: 'admin' }
      : usersList.find((u) => u.username === username && u.password === password);
    if (!matched) { showToast('Sai thông tin', 'Tên tài khoản hoặc mật khẩu không đúng.', 'error'); return; }
    writeLocal(KEYS.session, { username: matched.username, role: matched.role });
    showToast('Đăng nhập thành công', `Xin chào ${matched.username}!`, 'success');
  }
  closeModal('auth-modal');
  e.target.reset();
  updateHeader();
  updateBalanceUI();
  consumeNotifications();
  switchView(getSession()?.role === 'admin' ? 'admin' : 'shop');
}

function logout() {
  try { window.localStorage.removeItem(KEYS.session); } catch (e) {}
  delete memStore[KEYS.session];
  updateHeader();
  updateBalanceUI();
  switchView('shop');
  showToast('Đã đăng xuất', 'Hẹn gặp lại!', 'info');
}

function updateHeader() {
  const s = getSession();
  const authArea = document.getElementById('auth-area');
  const navOrders = document.getElementById('nav-orders');
  const navAccount = document.getElementById('nav-account');
  const navAdmin = document.getElementById('nav-admin');
  if (!authArea || !navOrders || !navAccount || !navAdmin) return;

  if (!s) {
    navOrders.classList.add('hidden'); navAccount.classList.add('hidden'); navAdmin.classList.add('hidden'); navAdmin.classList.remove('flex');
    authArea.innerHTML = `
      <button type="button" onclick="window.app.openAuthModal('login')" class="px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 transition">Đăng nhập</button>
      <button type="button" onclick="window.app.openAuthModal('register')" class="px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition">Đăng ký</button>
    `;
  } else if (s.role === 'admin') {
    navOrders.classList.add('hidden'); navAccount.classList.remove('hidden'); navAdmin.classList.remove('hidden'); navAdmin.classList.add('flex');
    authArea.innerHTML = `
      <button type="button" onclick="window.app.switchView('account')" class="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-xs sm:text-sm text-amber-300 font-semibold">${escapeHtml(s.username)}</button>
      <button type="button" onclick="window.app.logout()" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-rose-900/60 text-slate-200 transition">Thoát</button>
    `;
  } else {
    navAdmin.classList.add('hidden'); navAdmin.classList.remove('flex'); navOrders.classList.remove('hidden'); navAccount.classList.remove('hidden');
    authArea.innerHTML = `
      <span class="px-2.5 py-1 rounded-lg bg-emerald-950/80 border border-emerald-500/30 text-xs font-bold text-emerald-300">${escapeHtml(fmtPrice(getUserBalance(s.username)))}</span>
      <button type="button" onclick="window.app.switchView('account')" class="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-xs sm:text-sm text-indigo-300 font-semibold">${escapeHtml(s.username)}</button>
      <button type="button" onclick="window.app.logout()" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-rose-900/60 text-slate-200 transition">Thoát</button>
    `;
  }
  updateBadges();
  refreshIcons();
}

function updateBadges() {
  const s = getSession();
  if (s?.role !== 'admin') return;
  const pendingOrders = ordersList.filter((o) => o.status === 'Chờ xử lý').length;
  const pendingTopups = topupsList.filter((t) => t.status === 'Chờ duyệt').length;
  const badge = document.getElementById('admin-badge');
  const total = pendingOrders + pendingTopups;
  if (badge) { badge.textContent = total; badge.classList.toggle('hidden', total === 0); }
  const tBadge = document.getElementById('admin-topup-badge');
  if (tBadge) { tBadge.textContent = pendingTopups; tBadge.classList.toggle('hidden', pendingTopups === 0); }
}

function switchView(view) {
  const s = getSession();
  if (view === 'admin' && s?.role !== 'admin') view = 'shop';
  if (view === 'orders' && s?.role !== 'customer') view = 'shop';
  if (view === 'account' && !s) { showToast('Cần đăng nhập', 'Vui lòng đăng nhập để xem tài khoản.', 'warn'); openAuthModal('login'); return; }
  currentView = view;
  ['shop', 'topup', 'orders', 'account', 'admin'].forEach((v) => document.getElementById(`view-${v}`)?.classList.toggle('hidden', v !== view));
  if (view === 'shop') { renderGameTabs(); renderShop(); }
  if (view === 'topup') { updateBalanceUI(); renderCustomerTopups(); }
  if (view === 'orders') { renderCustomerOrders(); document.getElementById('customer-badge')?.classList.add('hidden'); }
  if (view === 'account') renderAccountView();
  if (view === 'admin') { renderAdminOrders(); renderAdminTopups(); renderGameSelect(); renderAdminGames(); renderAdminProducts(); syncConfigTextarea(); updateDbCounts(); consumeNotifications(); }
  refreshIcons();
}

function switchAdminTab(tab) {
  ['orders', 'topups', 'products', 'db'].forEach((t) => {
    document.getElementById(`admin-panel-${t}`)?.classList.toggle('hidden', t !== tab);
    const btn = document.getElementById(`admin-tab-${t}`);
    if (btn) btn.className = t === tab ? 'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-indigo-600 text-white relative' : 'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 relative';
  });
  if (tab === 'topups') renderAdminTopups();
  if (tab === 'products') { renderGameSelect(); renderAdminGames(); renderAdminProducts(); }
  if (tab === 'db') { syncConfigTextarea(); updateDbCounts(); }
}

// ====== ACCOUNT ======
function renderAccountView() {
  const s = getSession(); if (!s) return;
  const rec = getUserRecord(s.username) || { username: s.username, email: '', phone: '', balance: 0 };
  document.getElementById('acc-subtitle').textContent = `Tài khoản: ${s.username} (${s.role === 'admin' ? 'Quản trị viên' : 'Khách hàng'})`;
  document.getElementById('acc-username').value = s.username;
  document.getElementById('acc-email').value = rec.email || '';
  document.getElementById('acc-phone').value = rec.phone || '';
  updateBalanceUI();

  const orders = s.role === 'admin' ? ordersList : ordersList.filter((o) => o.customer === s.username);
  const topups = s.role === 'admin' ? topupsList : topupsList.filter((t) => t.customer === s.username);

  renderList('acc-orders-history', orders.slice(0, 10), `<div class="text-xs text-slate-500">Chưa có đơn hàng.</div>`, (o) => `
    <div class="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2">
      <div class="min-w-0">
        <div class="text-xs font-bold truncate">${escapeHtml(o.productName)} x${o.qty || 1} <span class="text-slate-500 font-mono">${escapeHtml(o.id)}</span></div>
        <div class="text-[11px] text-slate-400">${fmtPrice(o.price)} &bull; ${escapeHtml(o.status)}</div>
      </div>
      <button type="button" onclick="window.app.deleteOrderHistory('${escapeHtml(o.id)}')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-950 text-[11px] text-rose-300">Xóa</button>
    </div>
  `);

  renderList('acc-topups-history', topups.slice(0, 10), `<div class="text-xs text-slate-500">Chưa có lịch sử nạp thẻ.</div>`, (t) => `
    <div class="bg-slate-950 border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2">
      <div class="min-w-0">
        <div class="text-xs font-bold truncate">${escapeHtml(t.provider)} ${fmtPrice(t.amount)} <span class="text-slate-500 font-mono">${escapeHtml(t.id)}</span></div>
        <div class="text-[11px] text-slate-400">Seri: ${escapeHtml(t.serial)} &bull; ${escapeHtml(t.status)}</div>
      </div>
      <button type="button" onclick="window.app.deleteTopupHistory('${escapeHtml(t.id)}')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-950 text-[11px] text-rose-300">Xóa</button>
    </div>
  `);
}

async function handleUpdateProfile(e) {
  e.preventDefault(); const s = getSession(); if (!s) return;
  const email = document.getElementById('acc-email').value.trim();
  const phone = document.getElementById('acc-phone').value.trim();
  let rec = getUserRecord(s.username);
  if (!rec) { rec = { username: s.username, password: s.role === 'admin' ? OWNER_PASS : '', role: s.role, balance: 0 }; usersList.push(rec); }
  rec.email = email; rec.phone = phone; writeLocal(KEYS.users, usersList);
  if (cloudEnabled && currentAuthUser) {
    try { await setDoc(publicDoc('users', s.username.toLowerCase()), { email, phone }, { merge: true }); } catch (err) { showToast('Lỗi đồng bộ', err?.message || '', 'warn'); return; }
  }
  showToast('Đã lưu thông tin', 'Email và số điện thoại đã được cập nhật.', 'success');
}

async function handleChangePassword(e) {
  e.preventDefault(); const s = getSession(); if (!s) return;
  const oldPass = document.getElementById('acc-old-pass').value;
  const newPass = document.getElementById('acc-new-pass').value;
  const confirmPass = document.getElementById('acc-confirm-pass').value;
  if (newPass !== confirmPass) { showToast('Không khớp', 'Mật khẩu mới nhập lại không khớp.', 'error'); return; }
  const rec = getUserRecord(s.username);
  if (oldPass !== (rec?.password || (s.role === 'admin' ? OWNER_PASS : ''))) { showToast('Sai mật khẩu', 'Mật khẩu hiện tại không đúng.', 'error'); return; }
  if (rec) rec.password = newPass; else usersList.push({ username: s.username, password: newPass, role: s.role, balance: 0, email: '', phone: '' });
  writeLocal(KEYS.users, usersList);
  if (cloudEnabled && currentAuthUser) { try { await setDoc(publicDoc('users', s.username.toLowerCase()), { password: newPass }, { merge: true }); } catch (err) {} }
  e.target.reset();
  showToast('Đổi mật khẩu thành công', 'Mật khẩu mới đã được áp dụng.', 'success');
}

// ====== HISTORY DELETE (SHARED) ======
async function deleteRecordById(kind, id) {
  const s = getSession(); if (!s) return;
  const isOrder = kind === 'orders';
  const list = isOrder ? ordersList : topupsList;
  const item = list.find((x) => x.id === id);
  if (!item || (s.role !== 'admin' && item.customer !== s.username)) return;
  if (cloudEnabled && currentAuthUser) await deleteDoc(publicDoc(kind, id));
  const next = list.filter((x) => x.id !== id);
  if (isOrder) { ordersList = next; writeLocal(KEYS.orders, ordersList); }
  else { topupsList = next; writeLocal(KEYS.topups, topupsList); }
  updateBadges(); renderCustomerOrders(); renderAdminOrders(); renderCustomerTopups(); renderAdminTopups();
  if (currentView === 'account') renderAccountView();
  showToast('Đã xóa', `Đã xóa ${id}.`, 'info');
}

async function clearFinishedByKind(kind, doneStatuses) {
  const s = getSession(); if (!s) return;
  const isOrder = kind === 'orders';
  const list = isOrder ? ordersList : topupsList;
  const targets = list.filter((x) => doneStatuses.includes(x.status) && (s.role === 'admin' ? true : x.customer === s.username));
  if (!targets.length) { showToast('Không có gì để xóa', 'Chưa có mục đã xử lý.', 'info'); return; }
  for (const x of targets) { if (cloudEnabled && currentAuthUser) { try { await deleteDoc(publicDoc(kind, x.id)); } catch (e) {} } }
  const ids = new Set(targets.map((x) => x.id));
  const next = list.filter((x) => !ids.has(x.id));
  if (isOrder) { ordersList = next; writeLocal(KEYS.orders, ordersList); }
  else { topupsList = next; writeLocal(KEYS.topups, topupsList); }
  updateBadges(); renderCustomerOrders(); renderAdminOrders(); renderCustomerTopups(); renderAdminTopups();
  if (currentView === 'account') renderAccountView();
  showToast('Đã dọn lịch sử', `Đã xóa ${targets.length} mục.`, 'success');
}

const deleteOrderHistory = (id) => deleteRecordById('orders', id);
const clearFinishedOrders = () => clearFinishedByKind('orders', ['Hoàn tất', 'Đã hủy']);
const deleteTopupHistory = (id) => deleteRecordById('topups', id);
const clearFinishedTopups = () => clearFinishedByKind('topups', ['Đã duyệt', 'Từ chối']);

// ====== TOP-UP ======
async function handleSubmitTopup(e) {
  e.preventDefault(); if (isSubmittingTopup) return; unlockAudio();
  const s = getSession(); if (!s || s.role !== 'customer') { showToast('Cần đăng nhập', 'Dùng tài khoản khách để nạp thẻ.', 'warn'); return; }
  const provider = document.getElementById('topup-provider').value;
  const amount = Math.max(10000, Number(document.getElementById('topup-amount').value || 0));
  const serial = document.getElementById('topup-serial').value.trim();
  const pin = document.getElementById('topup-pin').value.trim();
  isSubmittingTopup = true;
  try {
    const id = 'CARD' + Date.now().toString().slice(-6);
    const record = { id, customer: s.username, provider, amount, serial, pin, status: 'Chờ duyệt', createdAt: Date.now(), createdAtLabel: new Date().toLocaleString('vi-VN') };
    if (cloudEnabled && currentAuthUser) await setDoc(publicDoc('topups', id), record);
    else { topupsList.unshift(record); writeLocal(KEYS.topups, topupsList); }
    await pushNotif(OWNER_USER, `Thẻ mới ${id}`, `${s.username} gửi thẻ ${provider} ${fmtPrice(amount)}`);
    e.target.reset(); playTing(); showToast('Đã gửi thẻ', 'Chờ admin duyệt.', 'success'); renderCustomerTopups(); updateBadges();
  } finally { isSubmittingTopup = false; }
}

function renderCustomerTopups() {
  const s = getSession();
  if (!s || s.role !== 'customer') {
    renderList('customer-topups-list', [], `<div class="text-center py-8 bg-slate-900 border border-slate-800 rounded-2xl text-slate-400 text-sm">Đăng nhập tài khoản khách để xem lịch sử nạp thẻ.</div>`, () => '');
    return;
  }
  const mine = topupsList.filter((t) => t.customer === s.username);
  renderList('customer-topups-list', mine, `<div class="text-center py-8 bg-slate-900 border border-slate-800 rounded-2xl text-slate-400 text-sm">Chưa có thẻ nào.</div>`, (t) => `
    <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div class="font-bold text-sm">${escapeHtml(t.provider)} &bull; ${fmtPrice(t.amount)} <span class="text-slate-500 font-mono">${escapeHtml(t.id)}</span></div>
        <div class="text-xs text-slate-400">Seri: ${escapeHtml(t.serial)} &bull; ${escapeHtml(t.createdAtLabel || '')}</div>
      </div>
      <div class="flex items-center gap-2">
        <span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-800 text-emerald-300">${escapeHtml(t.status)}</span>
        ${t.status !== 'Chờ duyệt' ? `<button type="button" onclick="window.app.deleteTopupHistory('${escapeHtml(t.id)}')" class="px-2.5 py-1 rounded-lg bg-slate-800 text-xs text-rose-300">Xóa</button>` : ''}
      </div>
    </div>
  `);
}

function renderAdminTopups() {
  renderList('admin-topups-list', topupsList, `<div class="text-center py-10 bg-slate-900 border border-slate-800 rounded-2xl text-slate-400 text-sm">Chưa có yêu cầu nạp thẻ.</div>`, (t) => `
    <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
      <div class="space-y-0.5">
        <div class="font-bold text-sm">${escapeHtml(t.provider)} &bull; <span class="text-emerald-400">${fmtPrice(t.amount)}</span> <span class="text-slate-500 font-mono">${escapeHtml(t.id)}</span></div>
        <div class="text-xs text-slate-300">Khách: <b>${escapeHtml(t.customer)}</b></div>
        <div class="text-xs font-mono text-amber-300">Seri: ${escapeHtml(t.serial)} | Mã: ${escapeHtml(t.pin)}</div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        ${t.status === 'Chờ duyệt'
          ? `<button type="button" onclick="window.app.approveTopup('${escapeHtml(t.id)}')" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-xs font-bold">Duyệt thẻ (+tiền)</button><button type="button" onclick="window.app.rejectTopup('${escapeHtml(t.id)}')" class="px-3 py-1.5 rounded-xl bg-rose-950 text-rose-200 text-xs font-bold">Từ chối</button>`
          : `<span class="px-2.5 py-1 rounded-full text-xs bg-slate-800">${escapeHtml(t.status)}</span><button type="button" onclick="window.app.deleteTopupHistory('${escapeHtml(t.id)}')" class="px-2.5 py-1.5 rounded-xl bg-slate-800 text-xs text-rose-300">Xóa</button>`}
      </div>
    </div>
  `);
}

async function approveTopup(id) {
  if (getSession()?.role !== 'admin') return; unlockAudio();
  const t = topupsList.find((x) => x.id === id); if (!t || t.status !== 'Chờ duyệt') return;
  const amt = Math.max(0, Number(t.amount || 0));
  if (cloudEnabled && currentAuthUser) {
    const uRef = publicDoc('users', t.customer.toLowerCase());
    await runTransaction(db, async (tx) => {
      const uSnap = await tx.get(uRef);
      const curBal = uSnap.exists() ? Math.max(0, Number(uSnap.data().balance || 0)) : getUserBalance(t.customer);
      tx.set(uRef, { username: t.customer, role: 'customer', balance: curBal + amt }, { merge: true });
      tx.update(publicDoc('topups', id), { status: 'Đã duyệt' });
    });
  }
  await pushNotif(t.customer, 'Nạp thẻ thành công!', `Thẻ ${t.provider} ${fmtPrice(amt)} đã được cộng.`);
  playTing(); showToast('Đã duyệt thẻ', `Cộng ${fmtPrice(amt)} cho ${t.customer}.`, 'success');
}

async function rejectTopup(id) {
  if (getSession()?.role !== 'admin') return;
  if (cloudEnabled && currentAuthUser) await updateDoc(publicDoc('topups', id), { status: 'Từ chối' });
  showToast('Đã từ chối thẻ', `Thẻ ${id} bị từ chối.`, 'info');
}

// ====== SHOP & ORDERS ======
function renderShop() {
  const q = (document.getElementById('search-input')?.value || '').toLowerCase();
  const cat = document.getElementById('category-filter')?.value || 'all';
  const filtered = productsList.filter((p) => (
    String(p.name || '').toLowerCase().includes(q)
    && (cat === 'all' || (p.category || 'Khác') === cat)
    && (selectedGame === 'all' || (p.game || 'Khác') === selectedGame)
  ));
  renderList('product-grid', filtered, `<div class="col-span-full text-center py-14 bg-slate-900/60 border border-dashed border-slate-800 rounded-2xl text-slate-400 text-sm">Hiện chưa có vật phẩm phù hợp trong mục này.</div>`, (p) => {
    const stock = Math.max(0, Number(p.stock ?? 0)); const isOut = stock <= 0;
    return `
      <div class="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden flex flex-col hover:border-indigo-500/40 transition">
        <div class="aspect-[4/3] bg-slate-950 overflow-hidden relative">
          <img src="${escapeHtml(p.image || PLACEHOLDER_IMG)}" onerror="this.src='${PLACEHOLDER_IMG}'" class="w-full h-full object-cover" />
          <span class="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-950/90 text-indigo-300 border border-indigo-500/30">${escapeHtml(p.game || 'Khác')}</span>
          <span class="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${isOut ? 'bg-rose-600 text-white' : 'bg-slate-950/85 text-emerald-300 border border-emerald-500/30'}">${isOut ? 'Hết hàng' : 'Còn ' + stock}</span>
        </div>
        <div class="p-4 flex-1 flex flex-col">
          <div class="text-[11px] text-slate-400">${escapeHtml(p.category || 'Khác')}</div>
          <h3 class="font-bold text-base text-slate-100">${escapeHtml(p.name)}</h3>
          <p class="text-xs text-slate-400 mt-1 line-clamp-2 flex-1">${escapeHtml(p.desc || '')}</p>
          <div class="flex items-center justify-between mt-4 pt-3 border-t border-slate-800 gap-2">
            <span class="font-extrabold text-emerald-400">${fmtPrice(p.price)}</span>
            <button type="button" ${isOut ? 'disabled' : `onclick="window.app.openBuyModal('${escapeHtml(p.id)}')"`} class="px-3.5 py-1.5 rounded-xl text-xs font-semibold ${isOut ? 'bg-slate-800 text-slate-500' : 'bg-indigo-600 hover:bg-indigo-500 text-white'}">${isOut ? 'Hết hàng' : 'Mua ngay'}</button>
          </div>
        </div>
      </div>
    `;
  });
}

function openBuyModal(id) {
  unlockAudio(); const s = getSession(); if (!s) { openAuthModal('login'); return; } if (s.role === 'admin') { showToast('Tài khoản quản trị', 'Dùng tài khoản khách để mua.', 'info'); return; }
  const p = productsList.find((x) => x.id === id); const stock = Math.max(0, Number(p?.stock ?? 0)); if (!p || stock <= 0) return;
  selectedProductId = p.id;
  document.getElementById('buy-item-preview').innerHTML = `<img src="${escapeHtml(p.image || PLACEHOLDER_IMG)}" class="w-16 h-12 rounded-lg object-cover shrink-0" /><div><div class="font-bold text-sm">${escapeHtml(p.name)}</div><div class="text-xs text-indigo-300">${escapeHtml(p.game || 'Khác')} &bull; ${fmtPrice(p.price)}</div></div>`;
  const qtyInput = document.getElementById('order-qty'); qtyInput.max = String(stock); qtyInput.value = '1';
  document.getElementById('order-stock-hint').textContent = `Tối đa: ${stock}`;
  updateOrderTotal(); openModal('buy-modal');
}

function updateOrderTotal() {
  const p = productsList.find((x) => x.id === selectedProductId);
  const qty = Math.max(1, Number(document.getElementById('order-qty')?.value || 1));
  document.getElementById('order-total-price').textContent = fmtPrice((p?.price || 0) * qty);
}

async function handlePlaceOrder(e) {
  e.preventDefault(); if (isSubmittingOrder) return; unlockAudio();
  const s = getSession(); if (!s || s.role !== 'customer' || !selectedProductId) return;
  const qty = Math.max(1, Math.floor(Number(document.getElementById('order-qty').value || 1)));
  const gameId = document.getElementById('order-game-id').value.trim();
  const note = document.getElementById('order-note').value.trim();
  isSubmittingOrder = true;
  try {
    const orderId = 'DH' + Date.now().toString().slice(-6);
    let orderRecord = null;
    if (cloudEnabled && currentAuthUser) {
      const pRef = publicDoc('products', selectedProductId);
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(pRef); if (!snap.exists()) throw new Error('Không có sản phẩm.');
        const data = snap.data(); const stock = Math.max(0, Number(data.stock ?? 0)); if (qty > stock) throw new Error('Không đủ hàng.');
        tx.update(pRef, { stock: stock - qty });
        orderRecord = { id: orderId, customer: s.username, productId: selectedProductId, productName: data.name, game: data.game || 'Khác', qty, price: Number(data.price || 0) * qty, gameId, note, status: 'Chờ xử lý', createdAt: Date.now(), createdAtLabel: new Date().toLocaleString('vi-VN') };
        tx.set(publicDoc('orders', orderId), orderRecord);
      });
    } else {
      const p = productsList.find((x) => x.id === selectedProductId); p.stock -= qty; writeLocal(KEYS.products, productsList);
      orderRecord = { id: orderId, customer: s.username, productId: selectedProductId, productName: p.name, game: p.game || 'Khác', qty, price: Number(p.price || 0) * qty, gameId, note, status: 'Chờ xử lý', createdAt: Date.now(), createdAtLabel: new Date().toLocaleString('vi-VN') };
      ordersList.unshift(orderRecord); writeLocal(KEYS.orders, ordersList);
    }
    await pushNotif(OWNER_USER, `Đơn mới ${orderRecord.id}`, `${s.username} đặt ${qty}x ${orderRecord.productName}`);
    closeModal('buy-modal'); e.target.reset(); playTing(); showToast('Đặt hàng thành công!', `Mã đơn ${orderRecord.id}`, 'success');
    switchView('orders');
  } catch (err) { showToast('Lỗi đặt hàng', err?.message || '', 'error'); } finally { isSubmittingOrder = false; }
}

function renderCustomerOrders() {
  const s = getSession(); if (!s || s.role !== 'customer') return;
  const mine = ordersList.filter((o) => o.customer === s.username);
  renderList('customer-orders-list', mine, `<div class="text-center py-12 bg-slate-900 border border-slate-800 rounded-2xl text-slate-400 text-sm">Chưa có đơn hàng.</div>`, (o) => `
    <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div class="font-bold text-sm">${escapeHtml(o.productName)} x${o.qty || 1} <span class="text-indigo-300">[${escapeHtml(o.game || 'Khác')}]</span></div>
        <div class="text-xs text-slate-400">Nhận: ${escapeHtml(o.gameId)} &bull; ${escapeHtml(o.createdAtLabel || '')}</div>
      </div>
      <div class="flex items-center gap-2">
        <span class="font-bold text-emerald-400 text-sm">${fmtPrice(o.price)}</span>
        <span class="px-2.5 py-1 rounded-full text-xs bg-slate-800">${escapeHtml(o.status)}</span>
        ${o.status !== 'Chờ xử lý' ? `<button type="button" onclick="window.app.deleteOrderHistory('${escapeHtml(o.id)}')" class="px-2.5 py-1 rounded-lg bg-slate-800 text-xs text-rose-300">Xóa</button>` : ''}
      </div>
    </div>
  `);
}

function renderAdminOrders() {
  document.getElementById('stat-total').textContent = ordersList.length;
  document.getElementById('stat-pending').textContent = ordersList.filter((o) => o.status === 'Chờ xử lý').length;
  document.getElementById('stat-revenue').textContent = fmtPrice(ordersList.filter((o) => o.status === 'Hoàn tất').reduce((sum, o) => sum + Number(o.price || 0), 0));
  renderList('admin-orders-list', ordersList, `<div class="text-center py-12 bg-slate-900 border border-slate-800 rounded-2xl text-slate-400 text-sm">Chưa có đơn hàng.</div>`, (o) => `
    <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div class="font-bold text-sm">${escapeHtml(o.productName)} x${o.qty || 1} <span class="text-indigo-300">[${escapeHtml(o.game || 'Khác')}]</span> <span class="text-slate-500 font-mono">${escapeHtml(o.id)}</span></div>
        <div class="text-xs text-slate-300">Khách: <b>${escapeHtml(o.customer)}</b> &bull; ID Game: <b>${escapeHtml(o.gameId)}</b></div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-extrabold text-emerald-400 text-sm">${fmtPrice(o.price)}</span>
        ${o.status === 'Chờ xử lý'
          ? `<button type="button" onclick="window.app.completeOrder('${escapeHtml(o.id)}')" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-xs font-bold">Hoàn tất</button><button type="button" onclick="window.app.cancelOrder('${escapeHtml(o.id)}')" class="px-3 py-1.5 rounded-xl bg-rose-950 text-rose-200 text-xs font-bold">Hủy đơn</button>`
          : `<span class="px-2.5 py-1 rounded-full text-xs bg-slate-800">${escapeHtml(o.status)}</span><button type="button" onclick="window.app.deleteOrderHistory('${escapeHtml(o.id)}')" class="px-2.5 py-1.5 rounded-xl bg-slate-800 text-xs text-rose-300">Xóa</button>`}
      </div>
    </div>
  `);
}

async function completeOrder(id) {
  if (getSession()?.role !== 'admin') return; unlockAudio();
  const order = ordersList.find((o) => o.id === id); if (!order) return;
  if (cloudEnabled && currentAuthUser) await updateDoc(publicDoc('orders', id), { status: 'Hoàn tất' }); else { order.status = 'Hoàn tất'; writeLocal(KEYS.orders, ordersList); }
  await pushNotif(order.customer, 'Đơn hàng đã hoàn tất!', `Đơn ${id} đã hoàn tất.`);
  playTing(); showToast('Đã hoàn tất đơn', `Đã báo Ting cho ${order.customer}.`, 'success');
}

async function cancelOrder(id) {
  if (getSession()?.role !== 'admin') return; unlockAudio();
  const order = ordersList.find((o) => o.id === id); if (!order || order.status !== 'Chờ xử lý') return;
  const qty = Math.max(1, Number(order.qty || 1));
  if (cloudEnabled && currentAuthUser) {
    await runTransaction(db, async (tx) => {
      const pRef = publicDoc('products', order.productId); const pSnap = await tx.get(pRef);
      tx.update(publicDoc('orders', id), { status: 'Đã hủy' });
      if (pSnap.exists()) tx.update(pRef, { stock: Math.max(0, Number(pSnap.data().stock ?? 0)) + qty });
    });
  }
  showToast('Đã hủy đơn', `Đã hoàn ${qty} vào kho.`, 'info');
}

async function handleAddProduct(e) {
  e.preventDefault(); if (getSession()?.role !== 'admin' || isSubmittingProduct) return; unlockAudio();
  const name = document.getElementById('p-name').value.trim();
  const game = document.getElementById('p-game').value || gamesList[0] || 'Khác';
  const category = document.getElementById('p-category').value || 'Khác';
  const price = Math.max(0, Number(document.getElementById('p-price').value || 0));
  const stock = Math.max(0, Math.floor(Number(document.getElementById('p-stock').value || 0)));
  const desc = document.getElementById('p-desc').value.trim();
  const urlInput = document.getElementById('p-img-url').value.trim();
  const file = document.getElementById('p-img-file')?.files?.[0];
  isSubmittingProduct = true;
  try {
    let image = urlInput || PLACEHOLDER_IMG;
    if (file) image = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result || PLACEHOLDER_IMG)); r.onerror = rej; r.readAsDataURL(file); });
    const item = { id: 'P' + Date.now(), name, game, category, price, stock, desc, image, createdAt: Date.now() };
    if (cloudEnabled && currentAuthUser) await setDoc(publicDoc('products', item.id), item); else { productsList.unshift(item); writeLocal(KEYS.products, productsList); }
    e.target.reset(); document.getElementById('p-stock').value = '5';
    showToast('Đã đăng bán', `"${name}" (${game}) đã lên kệ.`, 'success');
    refreshGameUI(); renderAdminProducts();
  } finally { isSubmittingProduct = false; }
}

async function adjustStock(id, delta) {
  if (getSession()?.role !== 'admin') return;
  const p = productsList.find((x) => x.id === id); if (!p) return;
  const nextStock = Math.max(0, Number(p.stock ?? 0) + delta);
  if (cloudEnabled && currentAuthUser) await updateDoc(publicDoc('products', id), { stock: nextStock }); else { p.stock = nextStock; writeLocal(KEYS.products, productsList); }
  renderShop(); renderAdminProducts();
}

async function deleteProduct(id) {
  if (getSession()?.role !== 'admin') return;
  if (cloudEnabled && currentAuthUser) await deleteDoc(publicDoc('products', id)); else { productsList = productsList.filter((p) => p.id !== id); writeLocal(KEYS.products, productsList); }
  refreshGameUI(); renderAdminProducts();
}

function renderAdminProducts() {
  renderList('admin-products-list', productsList, `<div class="col-span-full text-center py-8 text-slate-400 text-sm">Chưa có sản phẩm.</div>`, (p) => `
    <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3 flex items-center gap-3">
      <img src="${escapeHtml(p.image || PLACEHOLDER_IMG)}" class="w-16 h-12 rounded-lg object-cover shrink-0" />
      <div class="min-w-0 flex-1">
        <div class="font-bold text-sm truncate">${escapeHtml(p.name)}</div>
        <div class="text-xs text-indigo-300">${escapeHtml(p.game || 'Khác')} &bull; ${fmtPrice(p.price)} &bull; Còn ${Math.max(0, Number(p.stock ?? 0))}</div>
      </div>
      <div class="flex items-center gap-1">
        <button type="button" onclick="window.app.adjustStock('${escapeHtml(p.id)}', -1)" class="w-7 h-7 rounded-lg bg-slate-800 text-xs font-bold">-</button>
        <button type="button" onclick="window.app.adjustStock('${escapeHtml(p.id)}', 1)" class="w-7 h-7 rounded-lg bg-slate-800 text-xs font-bold">+</button>
        <button type="button" onclick="window.app.deleteProduct('${escapeHtml(p.id)}')" class="p-1.5 rounded-lg bg-rose-950 text-rose-200"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
      </div>
    </div>
  `);
  refreshIcons();
}

// ====== NOTIFICATIONS & BACKUP ======
async function pushNotif(target, title, msg) {
  const id = 'N' + Date.now() + Math.floor(Math.random() * 1000);
  const record = { id, target, title, msg, read: false, createdAt: Date.now() };
  notificationsList.push(record); writeLocal(KEYS.notifications, notificationsList);
  if (cloudEnabled && currentAuthUser) { try { await setDoc(publicDoc('notifications', id), record); } catch (err) {} }
}

function consumeNotifications() {
  const s = getSession(); if (!s) return;
  let changed = false;
  notificationsList.forEach((n) => {
    if (!n.read && n.target === s.username) {
      n.read = true; changed = true; playTing(); showToast(n.title, n.msg, 'success');
      if (cloudEnabled && currentAuthUser) updateDoc(publicDoc('notifications', n.id), { read: true }).catch(() => {});
    }
  });
  if (changed) writeLocal(KEYS.notifications, notificationsList);
  updateBadges();
}

async function seedDemoData() {
  if (getSession()?.role !== 'admin') return;
  const sample = { id: 'P-DEMO-1', name: 'Stitched Scythemaster', game: gamesList[0] || 'Roblox', category: 'Vũ khí', price: 20000, stock: 5, desc: 'Vật phẩm mẫu.', image: PLACEHOLDER_IMG, createdAt: Date.now() };
  if (cloudEnabled && currentAuthUser) await setDoc(publicDoc('products', sample.id), sample); else { productsList.unshift(sample); writeLocal(KEYS.products, productsList); }
  refreshGameUI(); renderAdminProducts(); showToast('Đã nạp mẫu', 'Đã thêm Stitched Scythemaster.', 'success');
}

async function migrateLegacyStorage() { ensureLocalSeed(); showToast('Đã gom dữ liệu', 'Hoàn tất.', 'success'); }

async function saveFirebaseConfigOverride() {
  if (getSession()?.role !== 'admin') return;
  const parsed = JSON.parse(document.getElementById('firebase-config-input')?.value?.trim() || '');
  writeLocal(KEYS.dbConfig, parsed); await initFirebase(); showToast('Đã lưu cấu hình', 'Đã kết nối lại.', 'success');
}

async function clearFirebaseConfigOverride() {
  if (getSession()?.role !== 'admin') return;
  try { window.localStorage.removeItem(KEYS.dbConfig); } catch (e) {}
  syncConfigTextarea(); await initFirebase();
}

function buildBackupPayload() {
  return { version: 3, exportedAt: new Date().toISOString(), games: gamesList, users: usersList.filter((u) => u.username !== OWNER_USER), products: productsList, orders: ordersList, topups: topupsList, notifications: notificationsList };
}

function copyTextFallback(text) {
  try { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); return true; } catch (e) { return false; }
}

function copyBackupJson() { if (getSession()?.role !== 'admin') return; copyTextFallback(JSON.stringify(buildBackupPayload(), null, 2)); showToast('Đã sao chép JSON', '', 'success'); }
function openPasteJsonModal() { if (getSession()?.role !== 'admin') return; document.getElementById('paste-json-textarea').value = JSON.stringify(buildBackupPayload(), null, 2); openModal('paste-json-modal'); }
function copyPasteJsonTextarea() { copyTextFallback(document.getElementById('paste-json-textarea')?.value || ''); showToast('Đã sao chép', '', 'success'); }

async function applyBackupData(data) {
  gamesList = Array.isArray(data.games) && data.games.length ? data.games : [...DEFAULT_GAMES];
  productsList = Array.isArray(data.products) ? data.products : [];
  ordersList = Array.isArray(data.orders) ? data.orders : [];
  topupsList = Array.isArray(data.topups) ? data.topups : [];
  notificationsList = Array.isArray(data.notifications) ? data.notifications : [];
  writeLocal(KEYS.games, gamesList); writeLocal(KEYS.products, productsList); writeLocal(KEYS.orders, ordersList); writeLocal(KEYS.topups, topupsList); writeLocal(KEYS.notifications, notificationsList);
  refreshGameUI(); renderAdminProducts(); showToast('Khôi phục thành công', '', 'success');
}

async function applyPastedJson() { if (getSession()?.role !== 'admin') return; await applyBackupData(JSON.parse(document.getElementById('paste-json-textarea')?.value?.trim() || '')); closeModal('paste-json-modal'); }

function exportBackupJson() {
  if (getSession()?.role !== 'admin') return;
  const blob = new Blob([JSON.stringify(buildBackupPayload(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `passgate-shop-backup-${Date.now()}.json`;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

async function importBackupJson(event) {
  if (getSession()?.role !== 'admin') return;
  const file = event.target?.files?.[0]; if (!file) return;
  await applyBackupData(JSON.parse(await file.text()));
  event.target.value = '';
}

window.app = {
  switchView, switchAdminTab, openModal, closeModal, openAuthModal, setAuthMode, handleAuth, logout, toggleSound,
  selectGame, handleAddGame, deleteGame,
  renderShop, openBuyModal, updateOrderTotal, handlePlaceOrder, completeOrder, cancelOrder,
  deleteOrderHistory, clearFinishedOrders, handleSubmitTopup, approveTopup, rejectTopup, deleteTopupHistory, clearFinishedTopups,
  handleUpdateProfile, handleChangePassword, handleAddProduct, adjustStock, deleteProduct, seedDemoData,
  saveFirebaseConfigOverride, clearFirebaseConfigOverride, migrateLegacyStorage,
  exportBackupJson, copyBackupJson, openPasteJsonModal, copyPasteJsonTextarea, applyPastedJson, importBackupJson
};

try {
  ensureLocalSeed();
  syncConfigTextarea();
  updateHeader();
  updateBalanceUI();
  refreshGameUI();
  renderCustomerTopups();
  consumeNotifications();
  initFirebase();
} catch (err) {
  console.error('Bootstrap error:', err);
}
