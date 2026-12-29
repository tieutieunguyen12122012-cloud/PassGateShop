import { initializeApp, getApps, deleteApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, collection, doc, setDoc, updateDoc, deleteDoc,
  onSnapshot, runTransaction, writeBatch
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const DEFAULT_FIREBASE_CONFIG = {
  apiKey: '',
  authDomain: 'pass-gate-a19f2.firebaseapp.com',
  projectId: 'pass-gate-a19f2',
  storageBucket: 'pass-gate-a19f2.firebasestorage.app',
  messagingSenderId: '',
  appId: ''
};

const DB_CONFIG_STORAGE_KEY = 'pg_shop_db_config_v3';
const OWNER_USER = 'admin';
const DEFAULT_GAMES = ['Roblox', 'Liên Quân', 'Genshin Impact'];
const PLACEHOLDER_IMG = 'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=800&q=80';

const KEYS = {
  games: 'pg_shop_games_v3',
  products: 'pg_shop_products_v3',
  orders: 'pg_shop_orders_v3',
  topups: 'pg_shop_topups_v3',
  users: 'pg_shop_users_v3',
  notifs: 'pg_shop_notifs_v3',
  session: 'pg_shop_session_v3',
  sound: 'pg_shop_sound_v3'
};

const LEGACY_KEYS = {
  games: ['pg_shop_games_v2', 'pg_shop_games_v1'],
  products: ['pg_shop_products_v2', 'pg_shop_products_v1'],
  orders: ['pg_shop_orders_v2', 'pg_shop_orders_v1'],
  topups: ['pg_shop_topups_v2', 'pg_shop_topups_v1'],
  users: ['pg_shop_users_v2', 'pg_shop_users_v1'],
  notifs: ['pg_shop_notifs_v2', 'pg_shop_notifs_v1']
};

let firebaseApp = null;
let auth = null;
let db = null;
let cloudEnabled = false;
let currentAuthUser = null;
let unsubs = [];

let gamesList = [];
let productsList = [];
let ordersList = [];
let topupsList = [];
let usersList = [];
let notifsList = [];

let currentView = 'shop';
let currentAdminTab = 'orders';
let selectedGame = 'all';
let authMode = 'login';
let selectedProductId = null;
let soundEnabled = localStorage.getItem(KEYS.sound) !== 'off';
let audioCtx = null;
let isSubmittingProduct = false;
let isSubmittingOrder = false;
let isSubmittingTopup = false;
let knownOrderIds = new Set();
let knownTopupIds = new Set();
let hasLoadedOrdersOnce = false;
let hasLoadedTopupsOnce = false;

function readLocal(key, fallback = []) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn('LocalStorage write failed:', e);
  }
}

function normalizeGameName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ');
}

function normalizeGamesList(raw) {
  const out = [];
  const seen = new Set();
  const source = Array.isArray(raw) && raw.length ? raw : DEFAULT_GAMES;
  for (const item of source) {
    const name = typeof item === 'string' ? item : item?.name;
    const clean = normalizeGameName(name);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out.length ? out : [...DEFAULT_GAMES];
}

function getGameDocId(name) {
  return encodeURIComponent(normalizeGameName(name).toLowerCase());
}

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

function fmtPrice(n) {
  return Number(n || 0).toLocaleString('vi-VN') + 'đ';
}

function getSession() {
  try {
    return JSON.parse(localStorage.getItem(KEYS.session) || 'null');
  } catch {
    return null;
  }
}

function setSession(s) {
  if (s) localStorage.setItem(KEYS.session, JSON.stringify(s));
  else localStorage.removeItem(KEYS.session);
}

function getUserRecord(username) {
  const u = String(username || '').trim().toLowerCase();
  return usersList.find((x) => String(x.username || x.id || '').toLowerCase() === u) || null;
}

function getUserBalance(username) {
  return Math.max(0, Number(getUserRecord(username)?.balance || 0));
}

function unlockAudio() {
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  } catch {}
}

function playTing() {
  if (!soundEnabled) return;
  try {
    unlockAudio();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046.5, now);
    osc.frequency.exponentialRampToValueAtTime(1567.98, now + 0.08);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.22, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.58);
  } catch {}
}

function toggleSound() {
  soundEnabled = !soundEnabled;
  localStorage.setItem(KEYS.sound, soundEnabled ? 'on' : 'off');
  updateSoundIcon();
  if (soundEnabled) playTing();
  showToast(soundEnabled ? 'Đã bật tiếng Ting' : 'Đã tắt tiếng Ting', '', 'info');
}

function updateSoundIcon() {
  const icon = document.getElementById('sound-icon');
  if (!icon) return;
  icon.setAttribute('data-lucide', soundEnabled ? 'volume-2' : 'volume-x');
  if (window.lucide) window.lucide.createIcons();
}

function showToast(title, message = '', type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const styles = {
    success: 'border-emerald-500/50 bg-slate-900/95 text-emerald-200',
    error: 'border-rose-500/50 bg-slate-900/95 text-rose-200',
    info: 'border-indigo-500/50 bg-slate-900/95 text-indigo-200'
  };
  const el = document.createElement('div');
  el.className = `toast-enter pointer-events-auto border ${styles[type] || styles.info} rounded-xl px-4 py-3 shadow-2xl flex items-start gap-3`;
  el.innerHTML = `
    <div class="flex-1 min-w-0">
      <div class="text-sm font-bold leading-snug">${escapeHtml(title)}</div>
      ${message ? `<div class="text-xs text-slate-300 mt-0.5 break-words">${escapeHtml(message)}</div>` : ''}
    </div>
    <button type="button" class="text-slate-400 hover:text-white text-xs font-bold">✕</button>
  `;
  el.querySelector('button').onclick = () => el.remove();
  container.appendChild(el);
  setTimeout(() => { if (el.isConnected) el.remove(); }, 4500);
}

function openModal(id) { document.getElementById(id)?.classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id)?.classList.add('hidden'); }

function getActiveFirebaseConfig() {
  try {
    const raw = localStorage.getItem(DB_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.apiKey && parsed.projectId) return { config: parsed, source: 'override' };
    }
  } catch {}
  if (DEFAULT_FIREBASE_CONFIG.apiKey && DEFAULT_FIREBASE_CONFIG.projectId) {
    return { config: DEFAULT_FIREBASE_CONFIG, source: 'default' };
  }
  return { config: null, source: 'none' };
}

function publicCol(name) { return collection(db, name); }
function publicDoc(name, id) { return doc(db, name, String(id)); }

function cleanupListeners() {
  unsubs.forEach((fn) => { try { fn(); } catch {} });
  unsubs = [];
}

function updateSyncBanner(state, detail = '') {
  const mini = document.getElementById('db-mini-status');
  const banner = document.getElementById('sync-banner');
  const text = document.getElementById('sync-banner-text');
  const hint = document.getElementById('sync-banner-hint');
  const badge = document.getElementById('db-mode-badge');
  const log = document.getElementById('db-status-log');

  if (state === 'connected') {
    if (mini) mini.textContent = `Firebase Firestore • ${detail || DEFAULT_FIREBASE_CONFIG.projectId}`;
    if (banner) banner.className = 'border-t border-emerald-900/60 bg-emerald-950/40 px-3 sm:px-4 py-1.5 text-[11px] sm:text-xs';
    if (text) { text.className = 'text-emerald-300 font-semibold'; text.textContent = `Đã kết nối đám mây Firebase Firestore (${detail || DEFAULT_FIREBASE_CONFIG.projectId}).`; }
    if (hint) hint.textContent = 'Đồng bộ thời gian thực trên mọi thiết bị.';
    if (badge) { badge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'; badge.textContent = 'Firestore Online'; }
    if (log) log.textContent = `Trạng thái: Đang đồng bộ Firestore (${detail || DEFAULT_FIREBASE_CONFIG.projectId}).`;
  } else {
    if (mini) mini.textContent = 'LocalStorage (Chưa cấu hình Firebase)';
    if (banner) banner.className = 'border-t border-slate-800/70 bg-slate-900/80 px-3 sm:px-4 py-1.5 text-[11px] sm:text-xs';
    if (text) { text.className = 'text-amber-300 font-medium'; text.textContent = 'Đang chạy dự phòng LocalStorage (chưa bật đồng bộ đám mây Firebase Firestore).'; }
    if (hint) hint.textContent = detail || 'Khác máy sẽ không thấy dữ liệu cho đến khi gắn firebaseConfig.';
    if (badge) { badge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30'; badge.textContent = 'LocalStorage'; }
    if (log) log.textContent = `Trạng thái: LocalStorage (${detail || 'chưa có apiKey'}).`;
  }
}

function updateDbCounts() {
  const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
  setText('db-count-products', productsList.length);
  setText('db-count-orders', ordersList.length);
  setText('db-count-users', usersList.filter((u) => u.role === 'customer').length);
  setText('db-count-notifs', gamesList.length);
}

async function initDatabase() {
  gamesList = normalizeGamesList(readLocal(KEYS.games, []));
  productsList = readLocal(KEYS.products, []);
  ordersList = readLocal(KEYS.orders, []);
  topupsList = readLocal(KEYS.topups, []);
  usersList = readLocal(KEYS.users, []);
  notifsList = readLocal(KEYS.notifs, []);

  const { config } = getActiveFirebaseConfig();
  const cfgInput = document.getElementById('firebase-config-input');
  if (cfgInput && !cfgInput.value.trim()) {
    cfgInput.value = JSON.stringify(config || DEFAULT_FIREBASE_CONFIG, null, 2);
  }

  renderAll();

  if (!config) {
    cloudEnabled = false;
    updateSyncBanner('local', 'Chưa gắn apiKey Firebase.');
    return;
  }

  try {
    cleanupListeners();
    for (const app of getApps()) {
      await deleteApp(app);
    }
    firebaseApp = initializeApp(config);
    auth = getAuth(firebaseApp);
    db = getFirestore(firebaseApp);

    onAuthStateChanged(auth, (user) => {
      currentAuthUser = user;
      if (user) {
        cloudEnabled = true;
        updateSyncBanner('connected', config.projectId);
        startCloudListeners();
      }
    });

    await signInAnonymously(auth);
  } catch (err) {
    console.warn('Firebase init fallback:', err);
    cloudEnabled = false;
    updateSyncBanner('local', err?.message || 'Không kết nối được Firebase.');
  }
}

function startCloudListeners() {
  cleanupListeners();

  unsubs.push(onSnapshot(publicCol('games'), (snap) => {
    const cloudGames = [];
    snap.forEach((d) => {
      const data = d.data() || {};
      const name = normalizeGameName(data.name || decodeURIComponent(d.id));
      if (name) cloudGames.push(name);
    });
    if (cloudGames.length) {
      gamesList = normalizeGamesList(cloudGames);
      writeLocal(KEYS.games, gamesList);
    } else if (!gamesList.length) {
      gamesList = [...DEFAULT_GAMES];
    }
    renderGameTabs();
    renderGameSelects();
    renderAdminGames();
    updateDbCounts();
  }));

  unsubs.push(onSnapshot(publicCol('products'), (snap) => {
    const list = [];
    snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
    list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    productsList = list;
    writeLocal(KEYS.products, productsList);
    renderShop();
    renderAdminProducts();
    updateDbCounts();
  }));

  unsubs.push(onSnapshot(publicCol('orders'), (snap) => {
    const list = [];
    snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
    list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const s = getSession();

    if (hasLoadedOrdersOnce) {
      for (const o of list) {
        if (!knownOrderIds.has(o.id)) {
          if (s?.role === 'admin') {
            playTing();
            showToast('Đơn hàng mới!', `${o.customer} đặt ${o.qty}x ${o.productName}`, 'info');
          }
        } else {
          const prev = ordersList.find((x) => x.id === o.id);
          if (prev && prev.status !== o.status && s?.role === 'customer' && o.customer === s.username && o.status === 'Hoàn tất') {
            playTing();
            showToast('Đơn hàng hoàn tất!', `Đơn ${o.id} đã được giao.`, 'success');
          }
        }
      }
    }
    knownOrderIds = new Set(list.map((x) => x.id));
    hasLoadedOrdersOnce = true;

    ordersList = list;
    writeLocal(KEYS.orders, ordersList);
    renderOrders();
    renderAccountHistory();
    renderAdminOrders();
    updateBadges();
    updateDbCounts();
  }));

  unsubs.push(onSnapshot(publicCol('topups'), (snap) => {
    const list = [];
    snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
    list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const s = getSession();

    if (hasLoadedTopupsOnce && s?.role === 'admin') {
      for (const t of list) {
        if (!knownTopupIds.has(t.id)) {
          playTing();
          showToast('Yêu cầu nạp thẻ mới!', `${t.username} gửi thẻ ${t.provider} ${fmtPrice(t.amount)}`, 'info');
        }
      }
    }
    knownTopupIds = new Set(list.map((x) => x.id));
    hasLoadedTopupsOnce = true;

    topupsList = list;
    writeLocal(KEYS.topups, topupsList);
    renderTopups();
    renderAccountHistory();
    renderAdminTopups();
    updateBadges();
  }));

  unsubs.push(onSnapshot(publicCol('users'), (snap) => {
    const list = [];
    snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
    usersList = list;
    writeLocal(KEYS.users, usersList);
    updateBalanceUI();
    renderAccountProfile();
    renderAdminUsers();
    updateDbCounts();
  }));
}

function switchView(view) {
  currentView = view;
  const s = getSession();
  if ((view === 'orders' || view === 'account') && !s) { openAuthModal('login'); return; }
  if (view === 'admin' && s?.role !== 'admin') { showToast('Không có quyền', 'Chỉ admin mới mở được trang này.', 'error'); return; }

  for (const v of ['shop', 'topup', 'orders', 'account', 'admin']) {
    document.getElementById(`view-${v}`)?.classList.toggle('hidden', v !== view);
    const nav = document.getElementById(`nav-${v}`);
    if (nav) {
      const active = v === view;
      nav.className = active
        ? 'px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-indigo-600 text-white transition flex items-center gap-1.5 relative'
        : v === 'admin'
          ? 'hidden px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold text-amber-400 hover:bg-slate-800 items-center gap-1.5 transition relative'
          : v === 'topup'
            ? 'px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold text-emerald-300 hover:bg-slate-800 transition relative'
            : `${(v === 'orders' || v === 'account') && !s ? 'hidden ' : ''}px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold text-slate-300 hover:bg-slate-800 transition relative`;
      if (v === 'admin' && s?.role === 'admin') {
        nav.classList.remove('hidden');
        nav.classList.add('flex');
      }
      if ((v === 'orders' || v === 'account') && s) {
        nav.classList.remove('hidden');
      }
    }
  }
  renderAll();
}

function switchAdminTab(tab) {
  currentAdminTab = tab;
  for (const t of ['orders', 'topups', 'products', 'users', 'db']) {
    document.getElementById(`admin-panel-${t}`)?.classList.toggle('hidden', t !== tab);
    const btn = document.getElementById(`admin-tab-${t}`);
    if (btn) {
      btn.className = t === tab
        ? 'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-indigo-600 text-white relative'
        : 'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 relative';
    }
  }
  renderAll();
}

function openAuthModal(mode = 'login') {
  setAuthMode(mode);
  openModal('auth-modal');
}

function setAuthMode(mode) {
  authMode = mode;
  const isLogin = mode === 'login';
  document.getElementById('auth-modal-title').textContent = isLogin ? 'Đăng nhập' : 'Đăng ký khách';
  document.getElementById('auth-submit-btn').textContent = isLogin ? 'Đăng nhập' : 'Tạo tài khoản';
  document.getElementById('tab-login').className = isLogin ? 'flex-1 py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-indigo-600 text-white' : 'flex-1 py-1.5 rounded-lg text-xs sm:text-sm font-semibold text-slate-400';
  document.getElementById('tab-register').className = !isLogin ? 'flex-1 py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-indigo-600 text-white' : 'flex-1 py-1.5 rounded-lg text-xs sm:text-sm font-semibold text-slate-400';
}

async function handleAuth(e) {
  e.preventDefault();
  const username = document.getElementById('auth-user').value.trim();
  const password = document.getElementById('auth-pass').value;
  if (!username || !password) return;

  if (username.toLowerCase() === OWNER_USER && password === '123456') {
    setSession({ username: OWNER_USER, role: 'admin' });
    closeModal('auth-modal');
    showToast('Xin chào Admin', 'Đã đăng nhập quyền quản trị.', 'success');
    updateHeader();
    switchView('admin');
    return;
  }

  const existing = getUserRecord(username);
  if (authMode === 'register') {
    if (existing) { showToast('Tên đã tồn tại', 'Hãy chọn tên tài khoản khác.', 'error'); return; }
    const userDoc = { username, password, role: 'customer', balance: 0, email: '', phone: '', createdAt: Date.now() };
    usersList.push(userDoc);
    writeLocal(KEYS.users, usersList);
    if (cloudEnabled && currentAuthUser) {
      await setDoc(publicDoc('users', username.toLowerCase()), userDoc, { merge: true });
    }
    setSession({ username, role: 'customer' });
    closeModal('auth-modal');
    showToast('Đăng ký thành công', `Chào mừng ${username}!`, 'success');
    updateHeader();
    switchView('shop');
    return;
  }

  if (!existing || existing.password !== password) {
    showToast('Sai thông tin', 'Kiểm tra lại tài khoản hoặc mật khẩu.', 'error');
    return;
  }
  setSession({ username: existing.username, role: 'customer' });
  closeModal('auth-modal');
  showToast('Đăng nhập thành công', `Chào mừng ${existing.username}!`, 'success');
  updateHeader();
  switchView('shop');
}

function logout() {
  setSession(null);
  updateHeader();
  updateBalanceUI();
  switchView('shop');
  showToast('Đã đăng xuất', '', 'info');
}

function updateHeader() {
  const s = getSession();
  const authArea = document.getElementById('auth-area');
  const adminNav = document.getElementById('nav-admin');
  const ordersNav = document.getElementById('nav-orders');
  const accNav = document.getElementById('nav-account');

  if (s) {
    authArea.innerHTML = `
      <span id="header-balance-display" class="${s.role === 'customer' ? '' : 'hidden '}px-2.5 py-1.5 rounded-lg text-xs font-extrabold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">${fmtPrice(getUserBalance(s.username))}</span>
      <span class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-200">${escapeHtml(s.username)}</span>
      <button type="button" onclick="window.app.logout()" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600/80 hover:bg-rose-600 text-white transition">Thoát</button>
    `;
  } else {
    authArea.innerHTML = `
      <button type="button" onclick="window.app.openAuthModal('login')" class="px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 transition">Đăng nhập</button>
      <button type="button" onclick="window.app.openAuthModal('register')" class="px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition">Đăng ký</button>
    `;
  }

  const isAdmin = s?.role === 'admin';
  adminNav.classList.toggle('hidden', !isAdmin);
  adminNav.classList.toggle('flex', isAdmin);
  ordersNav.classList.toggle('hidden', !s);
  accNav.classList.toggle('hidden', !s);
  updateBadges();
}

function updateBalanceUI() {
  const s = getSession();
  const bal = s && s.role === 'customer' ? getUserBalance(s.username) : 0;
  const formatted = fmtPrice(bal);

  const topupBal = document.getElementById('topup-balance-display');
  if (topupBal) topupBal.textContent = formatted;

  const accBal = document.getElementById('acc-balance');
  if (accBal) accBal.textContent = formatted;

  const headerBal = document.getElementById('header-balance-display');
  if (headerBal) {
    if (s && s.role === 'customer') {
      headerBal.textContent = formatted;
      headerBal.classList.remove('hidden');
    } else {
      headerBal.classList.add('hidden');
    }
  }
}

function updateBadges() {
  const s = getSession();
  const pendingOrders = ordersList.filter((o) => o.status === 'Chờ xử lý').length;
  const pendingTopups = topupsList.filter((t) => t.status === 'Chờ duyệt').length;

  const adminBadge = document.getElementById('admin-badge');
  if (adminBadge) {
    const total = pendingOrders + pendingTopups;
    adminBadge.textContent = String(total);
    adminBadge.classList.toggle('hidden', total === 0);
  }
  const topupBadge = document.getElementById('admin-topup-badge');
  if (topupBadge) {
    topupBadge.textContent = String(pendingTopups);
    topupBadge.classList.toggle('hidden', pendingTopups === 0);
  }
  const custBadge = document.getElementById('customer-badge');
  if (custBadge) {
    const hasDone = s?.role === 'customer' && ordersList.some((o) => o.customer === s.username && o.status === 'Hoàn tất');
    custBadge.classList.toggle('hidden', !hasDone);
  }
}

function renderGameTabs() {
  const wrap = document.getElementById('game-tabs');
  if (!wrap) return;
  const allGames = ['all', ...gamesList];
  wrap.innerHTML = allGames.map((g) => {
    const active = selectedGame === g;
    const label = g === 'all' ? 'Tất cả game' : g;
    return `<button type="button" onclick="window.app.selectGame('${escapeHtml(g)}')" class="px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition ${active ? 'bg-indigo-600 text-white' : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800'}">${escapeHtml(label)}</button>`;
  }).join('');
}

function selectGame(game) {
  selectedGame = game;
  renderGameTabs();
  renderShop();
}

function renderGameSelects() {
  const sel = document.getElementById('p-game');
  if (!sel) return;
  const prev = sel.value;
  sel.innerHTML = gamesList.map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('');
  if (prev && gamesList.includes(prev)) sel.value = prev;
}

function renderAdminGames() {
  const wrap = document.getElementById('admin-games-list');
  if (!wrap) return;
  wrap.innerHTML = gamesList.map((g) => `
    <span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-semibold text-slate-200">
      ${escapeHtml(g)}
      <button type="button" onclick="window.app.deleteGame('${escapeHtml(g)}')" class="text-rose-400 hover:text-rose-300 font-bold">✕</button>
    </span>
  `).join('');
}

async function handleAddGame(e) {
  e.preventDefault();
  if (getSession()?.role !== 'admin') return;
  const input = document.getElementById('g-name');
  const name = normalizeGameName(input.value);
  if (!name) return;
  if (gamesList.some((g) => g.toLowerCase() === name.toLowerCase())) {
    showToast('Đã có mục game này', '', 'info');
    return;
  }
  gamesList = normalizeGamesList([...gamesList, name]);
  writeLocal(KEYS.games, gamesList);
  if (cloudEnabled && currentAuthUser) {
    await setDoc(publicDoc('games', getGameDocId(name)), { name, createdAt: Date.now() }, { merge: true });
  }
  input.value = '';
  renderGameTabs();
  renderGameSelects();
  renderAdminGames();
  updateDbCounts();
  showToast('Đã thêm mục game', name, 'success');
}

async function deleteGame(name) {
  if (getSession()?.role !== 'admin') return;
  gamesList = gamesList.filter((g) => g.toLowerCase() !== String(name).toLowerCase());
  if (!gamesList.length) gamesList = [...DEFAULT_GAMES];
  if (selectedGame.toLowerCase() === String(name).toLowerCase()) selectedGame = 'all';
  writeLocal(KEYS.games, gamesList);
  if (cloudEnabled && currentAuthUser) {
    await deleteDoc(publicDoc('games', getGameDocId(name))).catch(() => {});
  }
  renderGameTabs();
  renderGameSelects();
  renderAdminGames();
  renderShop();
  updateDbCounts();
  showToast('Đã xóa mục game', name, 'info');
}

function renderShop() {
  const grid = document.getElementById('product-grid');
  if (!grid) return;
  const q = (document.getElementById('search-input')?.value || '').trim().toLowerCase();
  const cat = document.getElementById('category-filter')?.value || 'all';

  const items = productsList.filter((p) => {
    const matchGame = selectedGame === 'all' || String(p.game || '').toLowerCase() === selectedGame.toLowerCase();
    const matchCat = cat === 'all' || p.category === cat;
    const matchQ = !q || String(p.name || '').toLowerCase().includes(q) || String(p.desc || '').toLowerCase().includes(q);
    return matchGame && matchCat && matchQ;
  });

  if (!items.length) {
    grid.innerHTML = `<div class="col-span-full text-center py-12 text-slate-400 bg-slate-900/50 border border-slate-800 rounded-2xl">Chưa có vật phẩm phù hợp.</div>`;
    return;
  }

  grid.innerHTML = items.map((p) => {
    const stock = Math.max(0, Number(p.stock ?? 0));
    const out = stock <= 0;
    return `
      <div class="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden flex flex-col hover:border-indigo-500/40 transition">
        <div class="relative aspect-[16/10] bg-slate-950 overflow-hidden">
          <img src="${escapeHtml(p.image || PLACEHOLDER_IMG)}" alt="${escapeHtml(p.name)}" class="w-full h-full object-cover" />
          <span class="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-950/85 text-indigo-300 border border-indigo-500/30">${escapeHtml(p.game || 'Khác')}</span>
          <span class="absolute top-2.5 right-2.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${out ? 'bg-rose-600 text-white' : 'bg-slate-950/85 text-slate-200'}">${out ? 'Hết hàng' : `Còn ${stock}`}</span>
        </div>
        <div class="p-4 flex-1 flex flex-col justify-between gap-3">
          <div>
            <div class="text-[11px] text-slate-400">${escapeHtml(p.category || 'Khác')}</div>
            <h3 class="font-bold text-base mt-0.5 line-clamp-1">${escapeHtml(p.name)}</h3>
            <p class="text-xs text-slate-400 mt-1 line-clamp-2">${escapeHtml(p.desc || 'Giao nhanh sau khi đặt.')}</p>
          </div>
          <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
            <span class="font-extrabold text-emerald-400 text-base">${fmtPrice(p.price)}</span>
            <button type="button" ${out ? 'disabled' : ''} onclick="window.app.openBuyModal('${escapeHtml(p.id)}')" class="px-3.5 py-2 rounded-xl text-xs font-bold ${out ? 'bg-slate-800 text-slate-500 cursor-not-allowed' : 'bg-indigo-600 hover:bg-indigo-500 text-white'} transition">${out ? 'Hết hàng' : 'Mua ngay'}</button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

async function handleAddProduct(e) {
  e.preventDefault();
  if (getSession()?.role !== 'admin' || isSubmittingProduct) return;
  isSubmittingProduct = true;
  const btn = document.getElementById('btn-add-product');
  if (btn) btn.disabled = true;

  try {
    const name = document.getElementById('p-name').value.trim();
    const game = document.getElementById('p-game').value || gamesList[0] || 'Khác';
    const category = document.getElementById('p-category').value;
    const price = Math.max(0, Number(document.getElementById('p-price').value || 0));
    const stock = Math.max(0, Math.floor(Number(document.getElementById('p-stock').value || 0)));
    const urlInput = document.getElementById('p-img-url').value.trim();
    const fileInput = document.getElementById('p-img-file');
    const desc = document.getElementById('p-desc').value.trim();

    let image = urlInput || PLACEHOLDER_IMG;
    if (fileInput?.files?.[0]) {
      image = await readFileAsDataUrl(fileInput.files[0]);
    }

    const id = 'SP' + Date.now().toString().slice(-6);
    const item = { id, name, game, category, price, stock, image, desc, createdAt: Date.now() };

    if (cloudEnabled && currentAuthUser) {
      await setDoc(publicDoc('products', id), item);
    } else {
      productsList.unshift(item);
      writeLocal(KEYS.products, productsList);
      renderShop();
      renderAdminProducts();
      updateDbCounts();
    }
    e.target.reset();
    showToast('Đã đăng bán item', name, 'success');
  } catch (err) {
    showToast('Lỗi đăng bán', err?.message || '', 'error');
  } finally {
    isSubmittingProduct = false;
    if (btn) btn.disabled = false;
  }
}

async function deleteProduct(id) {
  if (getSession()?.role !== 'admin') return;
  if (cloudEnabled && currentAuthUser) {
    await deleteDoc(publicDoc('products', id));
  } else {
    productsList = productsList.filter((p) => p.id !== id);
    writeLocal(KEYS.products, productsList);
    renderShop();
    renderAdminProducts();
    updateDbCounts();
  }
  showToast('Đã xóa sản phẩm', id, 'info');
}

function renderAdminProducts() {
  const wrap = document.getElementById('admin-products-list');
  if (!wrap) return;
  if (!productsList.length) {
    wrap.innerHTML = `<div class="col-span-full text-center py-8 text-slate-400 bg-slate-900 border border-slate-800 rounded-2xl">Chưa có sản phẩm nào.</div>`;
    return;
  }
  wrap.innerHTML = productsList.map((p) => `
    <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex items-center gap-3">
      <img src="${escapeHtml(p.image || PLACEHOLDER_IMG)}" class="w-16 h-14 rounded-xl object-cover shrink-0" />
      <div class="flex-1 min-w-0">
        <div class="font-bold text-sm truncate">${escapeHtml(p.name)}</div>
        <div class="text-xs text-indigo-300">${escapeHtml(p.game || 'Khác')} &bull; ${fmtPrice(p.price)} &bull; Kho: ${Number(p.stock ?? 0)}</div>
      </div>
      <button type="button" onclick="window.app.deleteProduct('${escapeHtml(p.id)}')" class="px-3 py-1.5 rounded-xl bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white text-xs font-bold transition">Xóa</button>
    </div>
  `).join('');
}

async function seedDemoData() {
  if (getSession()?.role !== 'admin') return;
  const demoGames = normalizeGamesList([...gamesList, ...DEFAULT_GAMES]);
  const demoProducts = [
    { id: 'SPDEMO1', name: 'Kiếm Rồng VIP', game: 'Roblox', category: 'Vũ khí', price: 120000, stock: 5, image: PLACEHOLDER_IMG, desc: 'Giao nhanh trong 5 phút.', createdAt: Date.now() - 2000 },
    { id: 'SPDEMO2', name: 'Acc Rank Cao Thủ', game: 'Liên Quân', category: 'Tài khoản', price: 250000, stock: 3, image: PLACEHOLDER_IMG, desc: 'Thông tin trắng, đổi mật khẩu ngay.', createdAt: Date.now() - 1000 }
  ];

  gamesList = demoGames;
  writeLocal(KEYS.games, gamesList);
  for (const p of demoProducts) {
    if (!productsList.some((x) => x.id === p.id)) productsList.unshift(p);
  }
  writeLocal(KEYS.products, productsList);

  if (cloudEnabled && currentAuthUser) {
    const batch = writeBatch(db);
    for (const g of demoGames) batch.set(publicDoc('games', getGameDocId(g)), { name: g, createdAt: Date.now() }, { merge: true });
    for (const p of demoProducts) batch.set(publicDoc('products', p.id), p, { merge: true });
    await batch.commit();
  }
  renderAll();
  showToast('Đã nạp dữ liệu mẫu', '', 'success');
}

function openBuyModal(id) {
  unlockAudio();
  const s = getSession();
  if (!s) { openAuthModal('login'); return; }
  if (s.role === 'admin') { showToast('Tài khoản quản trị', 'Dùng tài khoản khách để mua.', 'info'); return; }
  const p = productsList.find((x) => x.id === id);
  const stock = Math.max(0, Number(p?.stock ?? 0));
  if (!p || stock <= 0) return;

  selectedProductId = p.id;
  const bal = getUserBalance(s.username);
  document.getElementById('buy-item-preview').innerHTML = `
    <img src="${escapeHtml(p.image || PLACEHOLDER_IMG)}" class="w-16 h-12 rounded-lg object-cover shrink-0" />
    <div>
      <div class="font-bold text-sm">${escapeHtml(p.name)}</div>
      <div class="text-xs text-indigo-300">${escapeHtml(p.game || 'Khác')} &bull; ${fmtPrice(p.price)}</div>
      <div class="text-[11px] text-emerald-400 mt-0.5">Số dư tài khoản: ${fmtPrice(bal)}</div>
    </div>
  `;
  const qtyInput = document.getElementById('order-qty');
  qtyInput.max = String(stock);
  qtyInput.value = '1';
  document.getElementById('order-stock-hint').textContent = `Tối đa: ${stock} • Số dư: ${fmtPrice(bal)}`;
  updateOrderTotal();
  openModal('buy-modal');
}

function updateOrderTotal() {
  const p = productsList.find((x) => x.id === selectedProductId);
  const qty = Math.max(1, Math.floor(Number(document.getElementById('order-qty')?.value || 1)));
  document.getElementById('order-total-price').textContent = fmtPrice((p?.price || 0) * qty);
}

async function handlePlaceOrder(e) {
  e.preventDefault();
  if (isSubmittingOrder) return;
  unlockAudio();

  const s = getSession();
  if (!s || s.role !== 'customer' || !selectedProductId) return;

  const qty = Math.max(1, Math.floor(Number(document.getElementById('order-qty').value || 1)));
  const gameId = document.getElementById('order-game-id').value.trim();
  const note = document.getElementById('order-note').value.trim();
  isSubmittingOrder = true;

  try {
    const orderId = 'DH' + Date.now().toString().slice(-6);
    let orderRecord = null;
    let remainingBalance = 0;

    if (cloudEnabled && currentAuthUser) {
      const pRef = publicDoc('products', selectedProductId);
      const uRef = publicDoc('users', s.username.toLowerCase());

      await runTransaction(db, async (tx) => {
        const [pSnap, uSnap] = await Promise.all([tx.get(pRef), tx.get(uRef)]);
        if (!pSnap.exists()) throw new Error('Không có sản phẩm.');

        const pData = pSnap.data();
        const stock = Math.max(0, Number(pData.stock ?? 0));
        if (qty > stock) throw new Error('Không đủ hàng.');

        const totalPrice = Number(pData.price || 0) * qty;
        const curBal = uSnap.exists()
          ? Math.max(0, Number(uSnap.data().balance || 0))
          : getUserBalance(s.username);

        if (curBal < totalPrice) {
          throw new Error(`Số dư không đủ (còn ${fmtPrice(curBal)}, cần ${fmtPrice(totalPrice)}).`);
        }

        remainingBalance = curBal - totalPrice;
        tx.update(pRef, { stock: stock - qty });
        tx.set(uRef, { username: s.username, role: 'customer', balance: remainingBalance }, { merge: true });

        orderRecord = {
          id: orderId,
          customer: s.username,
          productId: selectedProductId,
          productName: pData.name,
          game: pData.game || 'Khác',
          qty,
          price: totalPrice,
          gameId,
          note,
          status: 'Chờ xử lý',
          createdAt: Date.now(),
          createdAtLabel: new Date().toLocaleString('vi-VN')
        };
        tx.set(publicDoc('orders', orderId), orderRecord);
      });

      const uRec = getUserRecord(s.username);
      if (uRec) { uRec.balance = remainingBalance; writeLocal(KEYS.users, usersList); }
    } else {
      const p = productsList.find((x) => x.id === selectedProductId);
      if (!p) throw new Error('Không có sản phẩm.');
      const stock = Math.max(0, Number(p.stock ?? 0));
      if (qty > stock) throw new Error('Không đủ hàng.');

      const totalPrice = Number(p.price || 0) * qty;
      const curBal = getUserBalance(s.username);
      if (curBal < totalPrice) {
        throw new Error(`Số dư không đủ (còn ${fmtPrice(curBal)}, cần ${fmtPrice(totalPrice)}).`);
      }

      remainingBalance = curBal - totalPrice;
      p.stock = stock - qty;
      writeLocal(KEYS.products, productsList);

      let uRec = getUserRecord(s.username);
      if (!uRec) {
        uRec = { username: s.username, password: '', role: 'customer', balance: curBal, email: '', phone: '' };
        usersList.push(uRec);
      }
      uRec.balance = remainingBalance;
      writeLocal(KEYS.users, usersList);

      orderRecord = {
        id: orderId,
        customer: s.username,
        productId: selectedProductId,
        productName: p.name,
        game: p.game || 'Khác',
        qty,
        price: totalPrice,
        gameId,
        note,
        status: 'Chờ xử lý',
        createdAt: Date.now(),
        createdAtLabel: new Date().toLocaleString('vi-VN')
      };
      ordersList.unshift(orderRecord);
      writeLocal(KEYS.orders, ordersList);
    }

    updateHeader();
    updateBalanceUI();
    closeModal('buy-modal');
    e.target.reset();
    playTing();
    showToast('Đặt hàng thành công!', `Đã trừ ${fmtPrice(orderRecord.price)} • Số dư còn ${fmtPrice(remainingBalance)}`, 'success');
    switchView('orders');
  } catch (err) {
    showToast('Lỗi đặt hàng', err?.message || '', 'error');
  } finally {
    isSubmittingOrder = false;
  }
}

async function completeOrder(id) {
  if (getSession()?.role !== 'admin') return;
  unlockAudio();
  if (cloudEnabled && currentAuthUser) {
    await updateDoc(publicDoc('orders', id), { status: 'Hoàn tất' });
  } else {
    const o = ordersList.find((x) => x.id === id);
    if (o) { o.status = 'Hoàn tất'; writeLocal(KEYS.orders, ordersList); }
    renderOrders(); renderAdminOrders(); updateBadges();
  }
  playTing();
  showToast('Đã hoàn tất đơn', id, 'success');
}

async function cancelOrder(id) {
  if (getSession()?.role !== 'admin') return;
  unlockAudio();
  const order = ordersList.find((o) => o.id === id);
  if (!order || order.status !== 'Chờ xử lý') return;

  const qty = Math.max(1, Number(order.qty || 1));
  const refund = Math.max(0, Number(order.price || 0));

  if (cloudEnabled && currentAuthUser) {
    const pRef = publicDoc('products', order.productId);
    const uRef = publicDoc('users', String(order.customer || '').toLowerCase());
    let nextBal = 0;
    await runTransaction(db, async (tx) => {
      const [pSnap, uSnap] = await Promise.all([tx.get(pRef), tx.get(uRef)]);
      tx.update(publicDoc('orders', id), { status: 'Đã hủy' });
      if (pSnap.exists()) {
        tx.update(pRef, { stock: Math.max(0, Number(pSnap.data().stock ?? 0)) + qty });
      }
      if (refund > 0 && order.customer) {
        const curBal = uSnap.exists()
          ? Math.max(0, Number(uSnap.data().balance || 0))
          : getUserBalance(order.customer);
        nextBal = curBal + refund;
        tx.set(uRef, { username: order.customer, role: 'customer', balance: nextBal }, { merge: true });
      }
    });
    const uRec = getUserRecord(order.customer);
    if (uRec && refund > 0) { uRec.balance = nextBal; writeLocal(KEYS.users, usersList); }
  } else {
    order.status = 'Đã hủy';
    writeLocal(KEYS.orders, ordersList);
    const p = productsList.find((x) => x.id === order.productId);
    if (p) { p.stock = Math.max(0, Number(p.stock ?? 0)) + qty; writeLocal(KEYS.products, productsList); }
    const uRec = getUserRecord(order.customer);
    if (uRec && refund > 0) { uRec.balance = Math.max(0, Number(uRec.balance || 0)) + refund; writeLocal(KEYS.users, usersList); }
  }

  updateBalanceUI();
  renderOrders();
  renderAdminOrders();
  renderAdminUsers();
  renderShop();
  updateBadges();
  showToast('Đã hủy đơn', `Đã hoàn ${qty} kho và ${fmtPrice(refund)} cho ${order.customer}.`, 'info');
}

async function clearFinishedOrders() {
  const s = getSession();
  if (!s) return;
  const targets = ordersList.filter((o) => o.status !== 'Chờ xử lý' && (s.role === 'admin' || o.customer === s.username));
  if (!targets.length) return;
  if (cloudEnabled && currentAuthUser) {
    const batch = writeBatch(db);
    for (const o of targets) batch.delete(publicDoc('orders', o.id));
    await batch.commit();
  } else {
    const ids = new Set(targets.map((x) => x.id));
    ordersList = ordersList.filter((x) => !ids.has(x.id));
    writeLocal(KEYS.orders, ordersList);
    renderOrders(); renderAdminOrders(); renderAccountHistory();
  }
  showToast('Đã xóa đơn đã xử lý', '', 'info');
}

async function handleSubmitTopup(e) {
  e.preventDefault();
  if (isSubmittingTopup) return;
  const s = getSession();
  if (!s) { openAuthModal('login'); return; }
  if (s.role === 'admin') { showToast('Tài khoản quản trị', 'Dùng tài khoản khách để nạp thẻ.', 'info'); return; }

  isSubmittingTopup = true;
  try {
    const provider = document.getElementById('topup-provider').value;
    const amount = Number(document.getElementById('topup-amount').value || 0);
    const serial = document.getElementById('topup-serial').value.trim();
    const pin = document.getElementById('topup-pin').value.trim();
    const id = 'NT' + Date.now().toString().slice(-6);
    const record = { id, username: s.username, provider, amount, serial, pin, status: 'Chờ duyệt', createdAt: Date.now(), createdAtLabel: new Date().toLocaleString('vi-VN') };

    if (cloudEnabled && currentAuthUser) {
      await setDoc(publicDoc('topups', id), record);
    } else {
      topupsList.unshift(record);
      writeLocal(KEYS.topups, topupsList);
      renderTopups(); renderAdminTopups(); renderAccountHistory(); updateBadges();
    }
    e.target.reset();
    showToast('Đã gửi thẻ', 'Chờ admin duyệt.', 'success');
  } finally {
    isSubmittingTopup = false;
  }
}

async function approveTopup(id) {
  if (getSession()?.role !== 'admin') return;
  const t = topupsList.find((x) => x.id === id);
  if (!t || t.status !== 'Chờ duyệt') return;
  const amt = Math.max(0, Number(t.amount || 0));

  if (cloudEnabled && currentAuthUser) {
    const uRef = publicDoc('users', String(t.username || '').toLowerCase());
    await runTransaction(db, async (tx) => {
      const uSnap = await tx.get(uRef);
      const curBal = uSnap.exists() ? Math.max(0, Number(uSnap.data().balance || 0)) : getUserBalance(t.username);
      tx.set(uRef, { username: t.username, role: 'customer', balance: curBal + amt }, { merge: true });
      tx.update(publicDoc('topups', id), { status: 'Done' });
    });
  } else {
    t.status = 'Done';
    writeLocal(KEYS.topups, topupsList);
    let u = getUserRecord(t.username);
    if (!u) { u = { username: t.username, password: '', role: 'customer', balance: 0, email: '', phone: '' }; usersList.push(u); }
    u.balance = Math.max(0, Number(u.balance || 0)) + amt;
    writeLocal(KEYS.users, usersList);
    renderTopups(); renderAdminTopups(); renderAdminUsers(); updateBalanceUI(); updateBadges();
  }
  playTing();
  showToast('Đã duyệt thẻ', `Cộng ${fmtPrice(amt)} cho ${t.username}`, 'success');
}

async function rejectTopup(id) {
  if (getSession()?.role !== 'admin') return;
  if (cloudEnabled && currentAuthUser) {
    await updateDoc(publicDoc('topups', id), { status: 'Từ chối' });
  } else {
    const t = topupsList.find((x) => x.id === id);
    if (t) { t.status = 'Từ chối'; writeLocal(KEYS.topups, topupsList); }
    renderTopups(); renderAdminTopups(); updateBadges();
  }
  showToast('Đã từ chối thẻ', id, 'info');
}

async function clearFinishedTopups() {
  const s = getSession();
  if (!s) return;
  const targets = topupsList.filter((t) => t.status !== 'Chờ duyệt' && (s.role === 'admin' || t.username === s.username));
  if (!targets.length) return;
  if (cloudEnabled && currentAuthUser) {
    const batch = writeBatch(db);
    for (const t of targets) batch.delete(publicDoc('topups', t.id));
    await batch.commit();
  } else {
    const ids = new Set(targets.map((x) => x.id));
    topupsList = topupsList.filter((x) => !ids.has(x.id));
    writeLocal(KEYS.topups, topupsList);
    renderTopups(); renderAdminTopups(); renderAccountHistory();
  }
  showToast('Đã xóa thẻ đã xử lý', '', 'info');
}

function renderOrders() {
  const wrap = document.getElementById('customer-orders-list');
  const s = getSession();
  if (!wrap || !s) return;
  const list = ordersList.filter((o) => o.customer === s.username);
  if (!list.length) { wrap.innerHTML = `<div class="text-center py-10 text-slate-400 bg-slate-900 border border-slate-800 rounded-2xl">Bạn chưa có đơn hàng nào.</div>`; return; }
  wrap.innerHTML = list.map((o) => `
    <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div class="font-bold text-sm">#${escapeHtml(o.id)} &bull; ${escapeHtml(o.productName)} (x${o.qty})</div>
        <div class="text-xs text-slate-400 mt-0.5">ID Game: ${escapeHtml(o.gameId)} &bull; ${escapeHtml(o.createdAtLabel || '')}</div>
      </div>
      <div class="text-right">
        <div class="font-extrabold text-emerald-400">${fmtPrice(o.price)}</div>
        <span class="inline-block mt-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${o.status === 'Hoàn tất' ? 'bg-emerald-500/20 text-emerald-300' : o.status === 'Đã hủy' ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'}">${escapeHtml(o.status)}</span>
      </div>
    </div>
  `).join('');
}

function renderTopups() {
  const wrap = document.getElementById('customer-topups-list');
  const s = getSession();
  if (!wrap) return;
  const list = s ? topupsList.filter((t) => t.username === s.username) : [];
  if (!list.length) { wrap.innerHTML = `<div class="text-center py-8 text-slate-400 bg-slate-900 border border-slate-800 rounded-2xl">Chưa có lịch sử nạp thẻ.</div>`; return; }
  wrap.innerHTML = list.map((t) => `
    <div class="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2">
      <div>
        <div class="font-bold text-sm">${escapeHtml(t.provider)} &bull; ${fmtPrice(t.amount)}</div>
        <div class="text-xs text-slate-400">Seri: ${escapeHtml(t.serial)} &bull; ${escapeHtml(t.createdAtLabel || '')}</div>
      </div>
      <span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${t.status === 'Done' ? 'bg-emerald-500/20 text-emerald-300' : t.status === 'Từ chối' ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'}">${escapeHtml(t.status)}</span>
    </div>
  `).join('');
}

function renderAccountProfile() {
  const s = getSession();
  if (!s || s.role !== 'customer') return;
  const u = getUserRecord(s.username) || {};
  const setVal = (id, v) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.value = v || ''; };
  setVal('acc-username', s.username);
  setVal('acc-email', u.email);
  setVal('acc-phone', u.phone);
}

async function handleUpdateProfile(e) {
  e.preventDefault();
  const s = getSession();
  if (!s || s.role !== 'customer') return;
  const email = document.getElementById('acc-email').value.trim();
  const phone = document.getElementById('acc-phone').value.trim();
  let u = getUserRecord(s.username);
  if (!u) { u = { username: s.username, password: '', role: 'customer', balance: 0, email: '', phone: '' }; usersList.push(u); }
  u.email = email; u.phone = phone;
  writeLocal(KEYS.users, usersList);
  if (cloudEnabled && currentAuthUser) await setDoc(publicDoc('users', s.username.toLowerCase()), { email, phone }, { merge: true });
  showToast('Đã lưu thông tin', '', 'success');
}

async function handleChangePassword(e) {
  e.preventDefault();
  const s = getSession();
  if (!s || s.role !== 'customer') return;
  const oldPass = document.getElementById('acc-old-pass').value;
  const newPass = document.getElementById('acc-new-pass').value;
  const confirmPass = document.getElementById('acc-confirm-pass').value;
  const u = getUserRecord(s.username);
  if (!u || u.password !== oldPass) { showToast('Sai mật khẩu hiện tại', '', 'error'); return; }
  if (newPass !== confirmPass) { showToast('Mật khẩu mới không khớp', '', 'error'); return; }
  u.password = newPass;
  writeLocal(KEYS.users, usersList);
  if (cloudEnabled && currentAuthUser) await setDoc(publicDoc('users', s.username.toLowerCase()), { password: newPass }, { merge: true });
  e.target.reset();
  showToast('Đã đổi mật khẩu', '', 'success');
}

function renderAccountHistory() {
  const s = getSession();
  const oWrap = document.getElementById('acc-orders-history');
  const tWrap = document.getElementById('acc-topups-history');
  if (!s || !oWrap || !tWrap) return;
  const myOrders = ordersList.filter((o) => o.customer === s.username);
  const myTopups = topupsList.filter((t) => t.username === s.username);
  oWrap.innerHTML = myOrders.length ? myOrders.map((o) => `<div class="bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs flex justify-between"><span>#${escapeHtml(o.id)} ${escapeHtml(o.productName)}</span><span class="text-emerald-400 font-bold">${fmtPrice(o.price)}</span></div>`).join('') : '<div class="text-xs text-slate-500">Chưa có đơn.</div>';
  tWrap.innerHTML = myTopups.length ? myTopups.map((t) => `<div class="bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs flex justify-between"><span>${escapeHtml(t.provider)} ${fmtPrice(t.amount)}</span><span class="text-amber-300 font-bold">${escapeHtml(t.status)}</span></div>`).join('') : '<div class="text-xs text-slate-500">Chưa có thẻ.</div>';
}

function renderAdminOrders() {
  const wrap = document.getElementById('admin-orders-list');
  if (!wrap) return;
  const total = ordersList.length;
  const pending = ordersList.filter((o) => o.status === 'Chờ xử lý').length;
  const revenue = ordersList.filter((o) => o.status === 'Hoàn tất').reduce((sum, o) => sum + Number(o.price || 0), 0);
  document.getElementById('stat-total').textContent = String(total);
  document.getElementById('stat-pending').textContent = String(pending);
  document.getElementById('stat-revenue').textContent = fmtPrice(revenue);

  if (!ordersList.length) { wrap.innerHTML = `<div class="text-center py-10 text-slate-400 bg-slate-900 border border-slate-800 rounded-2xl">Chưa có đơn hàng.</div>`; return; }
  wrap.innerHTML = ordersList.map((o) => `
    <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div class="font-bold text-sm">#${escapeHtml(o.id)} &bull; ${escapeHtml(o.customer)} &bull; ${escapeHtml(o.productName)} (x${o.qty})</div>
        <div class="text-xs text-slate-400 mt-0.5">ID Game: ${escapeHtml(o.gameId)} &bull; ${fmtPrice(o.price)}</div>
      </div>
      <div class="flex items-center gap-2">
        ${o.status === 'Chờ xử lý' ? `
          <button type="button" onclick="window.app.completeOrder('${escapeHtml(o.id)}')" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold">Hoàn tất</button>
          <button type="button" onclick="window.app.cancelOrder('${escapeHtml(o.id)}')" class="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-bold">Hủy &amp; hoàn</button>
        ` : `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-800 text-slate-300">${escapeHtml(o.status)}</span>`}
      </div>
    </div>
  `).join('');
}

function renderAdminTopups() {
  const wrap = document.getElementById('admin-topups-list');
  if (!wrap) return;
  if (!topupsList.length) { wrap.innerHTML = `<div class="text-center py-10 text-slate-400 bg-slate-900 border border-slate-800 rounded-2xl">Chưa có yêu cầu nạp thẻ.</div>`; return; }
  wrap.innerHTML = topupsList.map((t) => `
    <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div class="font-bold text-sm">#${escapeHtml(t.id)} &bull; ${escapeHtml(t.username)} &bull; ${escapeHtml(t.provider)} ${fmtPrice(t.amount)}</div>
        <div class="text-xs text-slate-400 mt-0.5">Seri: ${escapeHtml(t.serial)} &bull; PIN: ${escapeHtml(t.pin)}</div>
      </div>
      <div class="flex items-center gap-2">
        ${t.status === 'Chờ duyệt' ? `
          <button type="button" onclick="window.app.approveTopup('${escapeHtml(t.id)}')" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold">Duyệt (Done)</button>
          <button type="button" onclick="window.app.rejectTopup('${escapeHtml(t.id)}')" class="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-bold">Từ chối</button>
        ` : `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-800 text-slate-300">${escapeHtml(t.status)}</span>`}
      </div>
    </div>
  `).join('');
}

function renderAdminUsers() {
  const wrap = document.getElementById('admin-users-list');
  if (!wrap) return;
  const q = (document.getElementById('admin-user-search')?.value || '').trim().toLowerCase();

  const merged = new Map();
  for (const u of usersList) {
    const uname = String(u.username || u.id || '').trim();
    if (!uname) continue;
    merged.set(uname.toLowerCase(), {
      username: uname,
      role: u.role || 'customer',
      balance: Math.max(0, Number(u.balance || 0)),
      email: u.email || '',
      phone: u.phone || ''
    });
  }

  const list = [...merged.values()].filter((u) =>
    !q ||
    u.username.toLowerCase().includes(q) ||
    u.email.toLowerCase().includes(q) ||
    u.phone.toLowerCase().includes(q)
  );

  if (!list.length) {
    wrap.innerHTML = `<div class="col-span-full text-center py-8 text-slate-400 bg-slate-900 border border-slate-800 rounded-2xl">Chưa có tài khoản nào.</div>`;
    return;
  }

  wrap.innerHTML = list.map((u) => `
    <div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3">
      <div class="min-w-0">
        <div class="flex items-center gap-2">
          <span class="font-bold text-sm truncate">${escapeHtml(u.username)}</span>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${u.role === 'admin' ? 'bg-amber-500/20 text-amber-300' : 'bg-indigo-500/20 text-indigo-300'}">${escapeHtml(u.role)}</span>
        </div>
        <div class="text-xs text-slate-400 mt-0.5 truncate">${escapeHtml(u.email || 'Chưa có email')} &bull; ${escapeHtml(u.phone || 'Chưa có SĐT')}</div>
        <div class="text-sm font-extrabold text-emerald-400 mt-1">${fmtPrice(u.balance)}</div>
      </div>
      <button type="button" onclick="window.app.openBalanceModal('${escapeHtml(u.username)}')" class="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold shrink-0">Sửa số dư</button>
    </div>
  `).join('');
}

function openBalanceModal(username) {
  if (getSession()?.role !== 'admin') return;
  const u = getUserRecord(username);
  document.getElementById('bal-target-user').value = username;
  document.getElementById('bal-target-label').textContent = `${username} (hiện tại: ${fmtPrice(u?.balance || 0)})`;
  document.getElementById('bal-delta-input').value = '';
  openModal('balance-modal');
}

async function handleAdjustBalance(e) {
  e.preventDefault();
  if (getSession()?.role !== 'admin') return;
  const username = document.getElementById('bal-target-user').value.trim();
  const delta = Number(document.getElementById('bal-delta-input').value || 0);
  if (!username || !Number.isFinite(delta) || delta === 0) return;

  let nextBal = 0;
  if (cloudEnabled && currentAuthUser) {
    const uRef = publicDoc('users', username.toLowerCase());
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(uRef);
      const cur = snap.exists() ? Math.max(0, Number(snap.data().balance || 0)) : getUserBalance(username);
      nextBal = Math.max(0, cur + delta);
      tx.set(uRef, { username, role: snap.exists() ? (snap.data().role || 'customer') : 'customer', balance: nextBal }, { merge: true });
    });
  } else {
    let u = getUserRecord(username);
    if (!u) { u = { username, password: '', role: 'customer', balance: 0, email: '', phone: '' }; usersList.push(u); }
    nextBal = Math.max(0, Number(u.balance || 0) + delta);
    u.balance = nextBal;
    writeLocal(KEYS.users, usersList);
  }

  closeModal('balance-modal');
  renderAdminUsers();
  updateBalanceUI();
  showToast('Đã cập nhật số dư', `${username}: ${fmtPrice(nextBal)}`, 'success');
}

function saveFirebaseConfigOverride() {
  const raw = document.getElementById('firebase-config-input').value.trim();
  const parsed = JSON.parse(raw);
  if (!parsed.apiKey || !parsed.projectId) throw new Error('Thiếu apiKey hoặc projectId.');
  localStorage.setItem(DB_CONFIG_STORAGE_KEY, JSON.stringify(parsed));
  showToast('Đã lưu cấu hình Firebase', 'Đang kết nối lại...', 'success');
  initDatabase();
}

function clearFirebaseConfigOverride() {
  localStorage.removeItem(DB_CONFIG_STORAGE_KEY);
  showToast('Đã xóa ghi đè', '', 'info');
  initDatabase();
}

function migrateLegacyStorage() {
  for (const [k, legacyArr] of Object.entries(LEGACY_KEYS)) {
    const targetKey = KEYS[k];
    const current = readLocal(targetKey, []);
    if (current.length) continue;
    for (const oldKey of legacyArr) {
      const oldData = readLocal(oldKey, []);
      if (oldData.length) { writeLocal(targetKey, oldData); break; }
    }
  }
  initDatabase();
  showToast('Đã gom dữ liệu cũ', '', 'success');
}

function buildBackupPayload() {
  return JSON.stringify({
    app: 'PassGateShop',
    exportedAt: new Date().toISOString(),
    games: gamesList,
    products: productsList,
    orders: ordersList,
    topups: topupsList,
    users: usersList
  }, null, 2);
}

function exportBackupJson() {
  const blob = new Blob([buildBackupPayload()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `passgate-backup-${Date.now()}.json`;
  a.click();
  showToast('Đã xuất JSON', '', 'success');
}

async function copyBackupJson() {
  await navigator.clipboard?.writeText(buildBackupPayload());
  showToast('Đã sao chép JSON', '', 'success');
}

function openPasteJsonModal() {
  document.getElementById('paste-json-textarea').value = buildBackupPayload();
  openModal('paste-json-modal');
}

function copyPasteJsonTextarea() {
  navigator.clipboard?.writeText(document.getElementById('paste-json-textarea').value);
  showToast('Đã sao chép', '', 'info');
}

async function applyPastedJson() {
  try {
    const data = JSON.parse(document.getElementById('paste-json-textarea').value);
    if (Array.isArray(data.games)) { gamesList = normalizeGamesList(data.games); writeLocal(KEYS.games, gamesList); }
    if (Array.isArray(data.products)) { productsList = data.products; writeLocal(KEYS.products, productsList); }
    if (Array.isArray(data.orders)) { ordersList = data.orders; writeLocal(KEYS.orders, ordersList); }
    if (Array.isArray(data.topups)) { topupsList = data.topups; writeLocal(KEYS.topups, topupsList); }
    if (Array.isArray(data.users)) { usersList = data.users; writeLocal(KEYS.users, usersList); }

    if (cloudEnabled && currentAuthUser) {
      const batch = writeBatch(db);
      for (const g of gamesList) batch.set(publicDoc('games', getGameDocId(g)), { name: g }, { merge: true });
      for (const p of productsList) if (p.id) batch.set(publicDoc('products', p.id), p, { merge: true });
      for (const o of ordersList) if (o.id) batch.set(publicDoc('orders', o.id), o, { merge: true });
      for (const t of topupsList) if (t.id) batch.set(publicDoc('topups', t.id), t, { merge: true });
      for (const u of usersList) if (u.username) batch.set(publicDoc('users', String(u.username).toLowerCase()), u, { merge: true });
      await batch.commit();
    }
    closeModal('paste-json-modal');
    renderAll();
    showToast('Khôi phục thành công', '', 'success');
  } catch (err) {
    showToast('JSON không hợp lệ', err?.message || '', 'error');
  }
}

async function importBackupJson(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  document.getElementById('paste-json-textarea').value = await file.text();
  await applyPastedJson();
  e.target.value = '';
}

function renderAll() {
  updateHeader();
  updateBalanceUI();
  renderGameTabs();
  renderGameSelects();
  renderAdminGames();
  renderShop();
  renderAdminProducts();
  renderTopups();
  renderOrders();
  renderAccountProfile();
  renderAccountHistory();
  renderAdminOrders();
  renderAdminTopups();
  renderAdminUsers();
  updateBadges();
  updateDbCounts();
  updateSoundIcon();
  if (window.lucide) window.lucide.createIcons();
}

window.app = {
  switchView, switchAdminTab, openAuthModal, setAuthMode, handleAuth, logout,
  toggleSound, selectGame, handleAddGame, deleteGame, handleAddProduct, deleteProduct,
  seedDemoData, openBuyModal, updateOrderTotal, handlePlaceOrder, completeOrder,
  cancelOrder, clearFinishedOrders, handleSubmitTopup, approveTopup, rejectTopup,
  clearFinishedTopups, handleUpdateProfile, handleChangePassword, renderAdminUsers,
  openBalanceModal, handleAdjustBalance, closeModal, saveFirebaseConfigOverride,
  clearFirebaseConfigOverride, migrateLegacyStorage, exportBackupJson, copyBackupJson,
  openPasteJsonModal, copyPasteJsonTextarea, applyPastedJson, importBackupJson, renderShop
};

initDatabase();
