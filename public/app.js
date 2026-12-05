const CATS = ['Електроніка', 'Одяг', 'Дім', 'Книги', 'Хобі', 'Інше'];
const $ = id => document.getElementById(id);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const fmt = n => Number(n).toLocaleString('uk-UA') + ' ₴';

let token = localStorage.getItem('token');
let me = null, products = [], mode = 'register', editingId = null, imgData = '', favOnly = false;

// ---------- Запити до сервера ----------
async function api(url, method = 'GET', body) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Помилка сервера');
  return data;
}

// ---------- Реєстрація / вхід ----------
function setMode(m) {
  mode = m; $('authErr').textContent = '';
  const reg = m === 'register';
  $('authTitle').textContent = reg ? 'Реєстрація' : 'Вхід';
  $('authBtn').textContent = reg ? 'Зареєструватися' : 'Увійти';
  $('regFields').classList.toggle('hidden', !reg);
  $('switch').textContent = reg ? 'Вже є акаунт? ' : 'Немає акаунта? ';
  const a = el('a', '', reg ? 'Увійти' : 'Зареєструватися');
  a.onclick = () => setMode(reg ? 'login' : 'register');
  $('switch').appendChild(a);
}
async function submitAuth() {
  try {
    const body = { email: $('email').value, password: $('pass').value };
    if (mode === 'register') { body.name = $('name').value; body.contact = $('contact').value; }
    const data = await api('/api/' + mode, 'POST', body);
    token = data.token; localStorage.setItem('token', token);
    me = data.user; enterShop();
  } catch (e) { $('authErr').textContent = e.message; }
}
async function enterShop() {
  $('auth').classList.add('hidden'); $('shop').classList.remove('hidden');
  $('profBtn').textContent = '👤 ' + me.name;
  await loadProducts(); go('all');
}
function logout() {
  localStorage.removeItem('token'); token = null; me = null;
  $('shop').classList.add('hidden'); $('auth').classList.remove('hidden');
  $('pass').value = ''; setMode('login');
}
async function loadProducts() {
  try { products = await api('/api/products'); }
  catch (e) { if (/увійти/i.test(e.message)) return logout(); }
  renderAll(); renderMine();
}

// ---------- Екрани ----------
function go(v) {
  ['All', 'Detail', 'Form', 'Profile'].forEach(n => $('view' + n).classList.toggle('hidden', n.toLowerCase() !== v));
  if (v === 'all') renderAll();
  if (v === 'profile') { fillProfile(); renderMine(); }
  window.scrollTo(0, 0);
}
const onFilter = () => { if ($('viewAll').classList.contains('hidden')) go('all'); else renderAll(); };

// ---------- Допоміжне ----------
function favs() { try { return JSON.parse(localStorage.getItem('shop_favs')) || []; } catch { return []; } }
function toggleFav(id) {
  let f = favs(); f = f.includes(id) ? f.filter(x => x !== id) : [...f, id];
  try { localStorage.setItem('shop_favs', JSON.stringify(f)); } catch {}
}
function fmtDate(ts) {
  const d = new Date(ts), n = new Date();
  const t = d.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === n.toDateString() ? 'Сьогодні о ' + t : d.toLocaleDateString('uk-UA') + ' о ' + t;
}
function makePic(p) {
  const d = el('div', 'pic');
  if (p.img) {
    d.classList.add('has');
    const i = document.createElement('img');
    i.src = p.img; i.alt = p.name; d.appendChild(i);
  } else d.textContent = p.emoji;
  return d;
}
function heart(p, after) {
  const on = favs().includes(p.id);
  const h = el('button', 'heart' + (on ? ' on' : ''), on ? '♥' : '♡');
  h.setAttribute('aria-label', 'В обране');
  h.onclick = e => { e.stopPropagation(); toggleFav(p.id); after(); };
  return h;
}

// ---------- Рядок в списку (стиль OLX) ----------
function card(p, mine) {
  const d = el('div', 'item');
  d.onclick = () => openDetail(p.id);
  const mid = el('div', 'mid');
  mid.append(el('h3', '', p.name));
  const bw = el('div'); bw.appendChild(el('span', 'badge', p.cond || 'Нове')); mid.append(bw);
  mid.append(el('div', 'small', (p.city ? p.city + ' - ' : '') + fmtDate(p.ts)));
  if (mine) {
    const acts = el('div', 'acts');
    const e = el('button', 'ghost', 'Змінити'), x = el('button', 'danger', 'Видалити');
    e.onclick = ev => { ev.stopPropagation(); startEdit(p); };
    let armed = false;
    x.onclick = async ev => {
      ev.stopPropagation();
      if (!armed) { armed = true; x.textContent = 'Точно?'; setTimeout(() => { armed = false; x.textContent = 'Видалити'; }, 3000); return; }
      try { await api('/api/products/' + p.id, 'DELETE'); await loadProducts(); }
      catch (err) { $('perr').textContent = err.message; }
    };
    acts.append(e, x); mid.append(acts);
  }
  const right = el('div', 'right');
  right.append(el('div', 'price', fmt(p.price)));
  if (!mine) right.append(heart(p, renderAll));
  d.append(makePic(p), mid, right);
  return d;
}
function renderAll() {
  const q = $('q').value.trim().toLowerCase(), c = $('cat').value, fv = favs();
  $('listTitle').textContent = favOnly ? 'Обране' : 'Усі оголошення';
  const g = $('grid'); g.innerHTML = '';
  const list = products.filter(p => (!favOnly || fv.includes(p.id)) && (!c || p.cat === c) &&
    (!q || (p.name + ' ' + p.desc).toLowerCase().includes(q)));
  if (!list.length) g.appendChild(el('div', 'empty', favOnly ? 'В обраному поки порожньо.' : 'Поки що оголошень немає. Додайте перше!'));
  list.forEach(p => g.appendChild(card(p, false)));
}
function renderMine() {
  const g = $('mygrid'); g.innerHTML = '';
  const mine = products.filter(p => p.sellerId === me.id);
  if (!mine.length) g.appendChild(el('div', 'empty', 'Ви ще нічого не виставили.'));
  mine.forEach(p => g.appendChild(card(p, true)));
}

// ---------- Картка оголошення ----------
function openDetail(id) {
  const p = products.find(x => x.id === id);
  if (!p) return;
  const box = $('detail'); box.innerHTML = '';
  const wrap = el('div', 'dwrap');
  const pic = makePic(p); pic.classList.add('big');
  const side = el('div', 'dside');
  const bw = el('div'); bw.appendChild(el('span', 'badge', p.cond || 'Нове'));
  side.append(el('div', 'small', (p.city ? p.city + ' - ' : '') + fmtDate(p.ts)), el('h2', '', p.name), bw, el('div', 'dprice', fmt(p.price)));
  const sb = el('div', 'sbox');
  const row = el('div', 'srow');
  const who = el('div'); who.append(el('strong', '', p.seller), el('div', 'small', 'Продавець'));
  row.append(el('div', 'avatar', (p.seller || '?').charAt(0).toUpperCase()), who);
  const cb = el('button', '', 'Показати контакт');
  cb.onclick = () => cb.replaceWith(el('div', 'contact', p.contact || 'Контакт не вказано'));
  sb.append(row, cb);
  const hb = el('button', 'ghost', favs().includes(p.id) ? '♥ В обраному' : '♡ В обране');
  hb.onclick = () => { toggleFav(p.id); openDetail(id); };
  side.append(sb, hb);
  wrap.append(pic, side); box.append(wrap);
  if (p.desc) { const b = el('div', 'dblock'); b.append(el('strong', '', 'Опис'), el('div', '', p.desc)); box.append(b); }
  go('detail');
}

// ---------- Форма оголошення ----------
function setPreview(src) {
  $('ipreview').src = src || '';
  $('ipreview').classList.toggle('hidden', !src);
  $('irm').classList.toggle('hidden', !src);
}
function resetForm() {
  editingId = null; imgData = '';
  ['iname', 'iprice', 'idesc', 'icity'].forEach(i => $(i).value = '');
  $('iemoji').value = '📦'; $('icond').value = 'Нове'; $('ifile').value = ''; setPreview('');
  $('formTitle').textContent = 'Нове оголошення'; $('isave').textContent = 'Опублікувати'; $('ierr').textContent = '';
}
function startEdit(p) {
  editingId = p.id; imgData = p.img || '';
  $('iname').value = p.name; $('iprice').value = p.price; $('icat').value = p.cat;
  $('icity').value = p.city || ''; $('icond').value = p.cond || 'Нове';
  $('iemoji').value = p.emoji; $('idesc').value = p.desc; setPreview(imgData);
  $('formTitle').textContent = 'Редагування оголошення'; $('isave').textContent = 'Зберегти';
  go('form');
}
async function saveItem() {
  const body = { name: $('iname').value, price: $('iprice').value, cat: $('icat').value, emoji: $('iemoji').value,
    desc: $('idesc').value, img: imgData, city: $('icity').value, cond: $('icond').value };
  try {
    if (editingId) await api('/api/products/' + editingId, 'PUT', body);
    else await api('/api/products', 'POST', body);
    resetForm(); await loadProducts(); go('profile');
  } catch (e) { $('ierr').textContent = e.message; }
}
function resizeImage(file, max = 700) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.75));
    };
    img.onerror = () => reject(new Error('Не вдалося прочитати фото'));
    img.src = url;
  });
}

// ---------- Профіль ----------
function fillProfile() {
  $('pname').value = me.name; $('pcontact').value = me.contact || '';
  $('pemail').textContent = me.email; $('perr').textContent = '';
}
async function saveProfile() {
  try {
    const d = await api('/api/me', 'PUT', { name: $('pname').value, contact: $('pcontact').value });
    me = d.user; $('profBtn').textContent = '👤 ' + me.name;
    await loadProducts(); $('perr').style.color = 'var(--accent)'; $('perr').textContent = '✓ Збережено';
  } catch (e) { $('perr').style.color = ''; $('perr').textContent = e.message; }
}

// ---------- Старт ----------
$('cat').appendChild(new Option('Усі категорії', ''));
CATS.forEach(c => { $('cat').appendChild(new Option(c, c)); $('icat').appendChild(new Option(c, c)); });
$('authBtn').onclick = submitAuth;
['name', 'contact', 'email', 'pass'].forEach(i => $(i).addEventListener('keydown', e => { if (e.key === 'Enter') submitAuth(); }));
$('logout').onclick = logout;
$('logo').onclick = () => { favOnly = false; $('q').value = ''; $('cat').value = ''; go('all'); };
$('favBtn').onclick = () => { favOnly = true; go('all'); };
$('profBtn').onclick = () => go('profile');
$('addBtn').onclick = () => { resetForm(); go('form'); };
$('back').onclick = () => go('all');
$('q').oninput = onFilter; $('cat').onchange = onFilter;
$('isave').onclick = saveItem; $('icancel').onclick = () => { resetForm(); go('all'); };
$('psave').onclick = saveProfile;
$('ifile').onchange = async () => {
  const f = $('ifile').files[0]; if (!f) return;
  try { imgData = await resizeImage(f); setPreview(imgData); $('ierr').textContent = ''; }
  catch (e) { $('ierr').textContent = e.message; }
};
$('irm').onclick = () => { imgData = ''; $('ifile').value = ''; setPreview(''); };

setMode('register');
if (token) {
  api('/api/me').then(d => { me = d.user; enterShop(); }).catch(() => { token = null; localStorage.removeItem('token'); });
}