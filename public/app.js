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
let me = null, products = [], mode = 'register', editingId = null;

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

// ---------- Вхід у магазин ----------
async function enterShop() {
  $('auth').classList.add('hidden'); $('shop').classList.remove('hidden');
  $('who').textContent = me.name;
  await loadProducts(); tab('all');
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

// ---------- Каталог ----------
function renderAll() {
  const q = $('q').value.trim().toLowerCase(), c = $('cat').value;
  const g = $('grid'); g.innerHTML = '';
  const list = products.filter(p => (!c || p.cat === c) && (!q || (p.name + ' ' + p.desc).toLowerCase().includes(q)));
  if (!list.length) g.appendChild(el('div', 'empty', 'Поки що товарів немає. Станьте першим продавцем!'));
  list.forEach(p => {
    const d = el('div', 'item');
    d.append(el('div', 'pic', p.emoji), el('div', 'small', p.cat), el('h3', '', p.name));
    if (p.desc) d.append(el('div', 'small', p.desc));
    d.append(el('div', 'small', 'Продавець: ' + p.seller), el('div', 'price', fmt(p.price)));
    const b = el('button', '', 'Показати контакт');
    b.onclick = () => b.replaceWith(el('div', 'contact', p.contact || 'Контакт не вказано'));
    d.append(b); g.appendChild(d);
  });
}

// ---------- Мої товари ----------
function renderMine() {
  const g = $('mygrid'); g.innerHTML = '';
  const mine = products.filter(p => p.sellerId === me.id);
  if (!mine.length) g.appendChild(el('div', 'empty', 'Ви ще нічого не виставили.'));
  mine.forEach(p => {
    const d = el('div', 'item');
    d.append(el('div', 'pic', p.emoji), el('h3', '', p.name), el('div', 'price', fmt(p.price)));
    const r = el('div', 'mine');
    const e = el('button', 'ghost', 'Змінити'), x = el('button', 'danger', 'Видалити');
    e.onclick = () => startEdit(p);
    let armed = false;
    x.onclick = async () => {
      if (!armed) { armed = true; x.textContent = 'Точно?'; setTimeout(() => { armed = false; x.textContent = 'Видалити'; }, 3000); return; }
      try { await api('/api/products/' + p.id, 'DELETE'); await loadProducts(); }
      catch (err) { $('ierr').textContent = err.message; }
    };
    r.append(e, x); d.append(r); g.appendChild(d);
  });
}
function startEdit(p) {
  editingId = p.id;
  $('iname').value = p.name; $('iprice').value = p.price; $('icat').value = p.cat;
  $('iemoji').value = p.emoji; $('idesc').value = p.desc;
  $('formTitle').textContent = 'Редагування товару'; $('isave').textContent = 'Зберегти';
  $('icancel').classList.remove('hidden'); window.scrollTo(0, 0);
}
function resetForm() {
  editingId = null;
  ['iname', 'iprice', 'idesc'].forEach(i => $(i).value = ''); $('iemoji').value = '📦';
  $('formTitle').textContent = 'Новий товар'; $('isave').textContent = 'Виставити на продаж';
  $('icancel').classList.add('hidden'); $('ierr').textContent = '';
}
async function saveItem() {
  const body = { name: $('iname').value, price: $('iprice').value, cat: $('icat').value, emoji: $('iemoji').value, desc: $('idesc').value };
  try {
    if (editingId) await api('/api/products/' + editingId, 'PUT', body);
    else await api('/api/products', 'POST', body);
    resetForm(); await loadProducts();
  } catch (e) { $('ierr').textContent = e.message; }
}

function tab(t) {
  $('viewAll').classList.toggle('hidden', t !== 'all');
  $('viewMine').classList.toggle('hidden', t !== 'mine');
}

// ---------- Старт ----------
$('cat').appendChild(new Option('Усі категорії', ''));
CATS.forEach(c => { $('cat').appendChild(new Option(c, c)); $('icat').appendChild(new Option(c, c)); });
$('authBtn').onclick = submitAuth;
['name', 'contact', 'email', 'pass'].forEach(i => $(i).addEventListener('keydown', e => { if (e.key === 'Enter') submitAuth(); }));
$('logout').onclick = logout;
$('tabAll').onclick = () => { tab('all'); loadProducts(); };
$('tabMine').onclick = () => tab('mine');
$('q').oninput = renderAll; $('cat').onchange = renderAll;
$('isave').onclick = saveItem; $('icancel').onclick = resetForm;

setMode('register');
if (token) {
  api('/api/me').then(d => { me = d.user; enterShop(); }).catch(() => { token = null; localStorage.removeItem('token'); });
}