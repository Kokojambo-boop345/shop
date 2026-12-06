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
  ['All', 'Detail', 'Form', 'Profile', 'Order', 'Orders', 'Chats', 'Chat', 'Seller'].forEach(n => $('view' + n).classList.toggle('hidden', n.toLowerCase() !== v));
  if (v === 'all') renderAll();
  if (v === 'profile') { fillProfile(); renderMine(); }
  if (v === 'orders') loadOrders();
  if (v === 'chats') loadChats();
  if (v !== 'chat') stopPoll();
  loadCounts();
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
  if (p.sold) d.appendChild(el('span', 'soldtag', 'Продано'));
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
    const sb2 = el('button', 'ghost', p.sold ? 'Повернути в продаж' : 'Позначити проданим');
    sb2.onclick = async ev => { ev.stopPropagation(); try { await api('/api/products/' + p.id + '/sold', 'PUT', { sold: !p.sold }); await loadProducts(); } catch (err) {} };
    acts.append(e, sb2, x); mid.append(acts);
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
  const pmin = parseFloat($('pmin').value), pmax = parseFloat($('pmax').value);
  const fc = $('fcity').value.trim().toLowerCase(), fd = $('fcond').value, so = $('sort').value;
  const list = products.filter(p => !p.sold && (!favOnly || fv.includes(p.id)) && (!c || p.cat === c) &&
    (!q || (p.name + ' ' + p.desc).toLowerCase().includes(q)) &&
    (isNaN(pmin) || p.price >= pmin) && (isNaN(pmax) || p.price <= pmax) &&
    (!fc || (p.city || '').toLowerCase().includes(fc)) && (!fd || p.cond === fd));
  if (so === 'cheap') list.sort((x, y) => x.price - y.price);
  else if (so === 'rich') list.sort((x, y) => y.price - x.price);
  else list.sort((x, y) => y.ts - x.ts);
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
  const left = el('div'); left.append(pic);
  if ((p.imgs || []).length > 1) {
    const big = pic.querySelector('img'), strip = el('div', 'thumbs');
    p.imgs.forEach(src => { const t = document.createElement('img'); t.src = src; t.className = 'gthumb'; t.onclick = () => { big.src = src; }; strip.appendChild(t); });
    left.append(strip);
  }
  const side = el('div', 'dside');
  const bw = el('div'); bw.appendChild(el('span', 'badge', p.cond || 'Нове'));
  side.append(el('div', 'small', (p.city ? p.city + ' - ' : '') + fmtDate(p.ts)), el('h2', '', p.name), bw, el('div', 'dprice', fmt(p.price)));
  const sb = el('div', 'sbox');
  const row = el('div', 'srow');
  const who = el('div'); who.append(el('strong', '', p.seller), el('div', 'small', 'Продавець'));
  row.append(el('div', 'avatar', (p.seller || '?').charAt(0).toUpperCase()), who);
  row.style.cursor = 'pointer'; row.onclick = () => openSeller(p.sellerId);
  const cb = el('button', '', 'Показати контакт');
  cb.onclick = () => cb.replaceWith(el('div', 'contact', p.contact || 'Контакт не вказано'));
  sb.append(row, cb);
  const hb = el('button', 'ghost', favs().includes(p.id) ? '♥ В обраному' : '♡ В обране');
  hb.onclick = () => { toggleFav(p.id); openDetail(id); };
  side.append(sb, hb);
  if (p.sold) side.append(el('div', 'badge', 'Товар продано'));
  else if (p.sellerId !== me.id) {
    const ob = el('button', '', '📦 Замовити з доставкою Новою поштою');
    ob.onclick = () => startOrder(p);
    side.append(ob);
    const mb = el('button', 'ghost', '💬 Написати продавцеві');
    mb.onclick = () => startChat(p.id, mb);
    side.append(mb);
  }
  wrap.append(left, side); box.append(wrap);
  if (p.desc) { const b = el('div', 'dblock'); b.append(el('strong', '', 'Опис'), el('div', '', p.desc)); box.append(b); }
  go('detail');
}

// ---------- Форма оголошення ----------
let imgList = [];
function setPreview() {
  const box = $('ithumbs'); box.innerHTML = '';
  imgList.forEach((src, i) => {
    const w = el('div', 'thumb'), im = document.createElement('img'); im.src = src;
    const x = el('button', 'thumbx', '×'); x.type = 'button';
    x.onclick = () => { imgList.splice(i, 1); setPreview(); };
    w.append(im, x); box.appendChild(w);
  });
}
function resetForm() {
  editingId = null; imgList = [];
  ['iname', 'iprice', 'idesc', 'icity'].forEach(i => $(i).value = '');
  $('iemoji').value = '📦'; $('icond').value = 'Нове'; $('ifile').value = ''; setPreview();
  $('formTitle').textContent = 'Нове оголошення'; $('isave').textContent = 'Опублікувати'; $('ierr').textContent = '';
}
function startEdit(p) {
  editingId = p.id; imgList = (p.imgs || []).slice();
  $('iname').value = p.name; $('iprice').value = p.price; $('icat').value = p.cat;
  $('icity').value = p.city || ''; $('icond').value = p.cond || 'Нове';
  $('iemoji').value = p.emoji; $('idesc').value = p.desc; setPreview();
  $('formTitle').textContent = 'Редагування оголошення'; $('isave').textContent = 'Зберегти';
  go('form');
}
async function saveItem() {
  const body = { name: $('iname').value, price: $('iprice').value, cat: $('icat').value, emoji: $('iemoji').value,
    desc: $('idesc').value, imgs: imgList, city: $('icity').value, cond: $('icond').value };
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

// ---------- Замовлення та доставка Новою поштою ----------
let orderProduct = null, npCity = null, cityTimer;
function startOrder(p) {
  orderProduct = p; npCity = null;
  $('osum').textContent = p.name + ' — ' + fmt(p.price);
  $('oname').value = me.name; $('ophone').value = ''; $('ocity').value = ''; $('ocities').innerHTML = '';
  $('owh').innerHTML = ''; $('owh').appendChild(new Option('Спочатку оберіть місто', ''));
  $('oerr').textContent = ''; go('order');
}
$('ocity').oninput = () => {
  npCity = null; clearTimeout(cityTimer);
  const q = $('ocity').value.trim();
  if (q.length < 2) { $('ocities').innerHTML = ''; return; }
  cityTimer = setTimeout(async () => {
    try {
      const list = await api('/api/np/cities?q=' + encodeURIComponent(q));
      const box = $('ocities'); box.innerHTML = '';
      list.forEach(c => { const b = el('button', 'ghost sug', c.name); b.type = 'button'; b.onclick = () => pickCity(c); box.appendChild(b); });
      $('oerr').textContent = '';
    } catch (e) { $('oerr').textContent = e.message; }
  }, 300);
};
async function pickCity(c) {
  npCity = c; $('ocity').value = c.name; $('ocities').innerHTML = '';
  const sel = $('owh'); sel.innerHTML = ''; sel.appendChild(new Option('Завантаження…', ''));
  try {
    const list = await api('/api/np/warehouses?city=' + encodeURIComponent(c.ref));
    sel.innerHTML = ''; sel.appendChild(new Option('Оберіть відділення', ''));
    list.forEach(w => sel.appendChild(new Option(w, w)));
  } catch (e) { $('oerr').textContent = e.message; }
}
$('osubmit').onclick = async () => {
  if (!npCity) return $('oerr').textContent = 'Оберіть місто зі списку.';
  if (!$('owh').value) return $('oerr').textContent = 'Оберіть відділення.';
  try {
    await api('/api/orders', 'POST', { productId: orderProduct.id, name: $('oname').value, phone: $('ophone').value, city: npCity.name, warehouse: $('owh').value });
    go('orders');
  } catch (e) { $('oerr').textContent = e.message; }
};
$('ocancel').onclick = () => go('all');
$('ordBtn').onclick = () => go('orders');

async function loadOrders() {
  try { const d = await api('/api/orders'); renderOrders('obought', d.bought, false); renderOrders('osold', d.sold, true); }
  catch (e) { /* ігноруємо */ }
}
function renderOrders(id, list, seller) {
  const box = $(id); box.innerHTML = '';
  if (!list.length) { box.appendChild(el('div', 'empty', seller ? 'Замовлень поки немає.' : 'Ви ще нічого не замовляли.')); return; }
  list.forEach(o => {
    const c = el('div', 'ord');
    c.append(el('strong', '', o.productName + ' — ' + fmt(o.price)),
      el('div', 'small', fmtDate(o.ts) + ' · Статус: ' + o.status),
      el('div', 'small', 'Нова пошта: ' + o.city + ', ' + o.warehouse),
      el('div', 'small', seller ? 'Покупець: ' + o.buyerName + ', ' + o.phone : 'Продавець: ' + o.sellerName));
    if (seller && o.status === 'Нове') {
      const acts = el('div', 'acts');
      const s = el('button', '', 'Відправлено'), x = el('button', 'danger', 'Скасувати');
      s.onclick = () => setStatus(o.id, 'Відправлено'); x.onclick = () => setStatus(o.id, 'Скасовано');
      acts.append(s, x); c.append(acts);
    }
    box.appendChild(c);
  });
}
async function setStatus(id, status) {
  try { await api('/api/orders/' + id, 'PUT', { status }); } catch (e) { /* ігноруємо */ }
  loadOrders();
}

// ---------- Чат ----------
let chatId = null, lastTs = 0, pollTimer = null, polling = false;
function stopPoll() { clearInterval(pollTimer); pollTimer = null; }
async function startChat(productId, btn) {
  try { const d = await api('/api/chats', 'POST', { productId }); openChat(d.id); }
  catch (e) { btn.textContent = e.message; }
}
async function loadChats() {
  const box = $('chatlist'); box.innerHTML = '';
  try {
    const list = await api('/api/chats');
    if (!list.length) { box.appendChild(el('div', 'empty', 'Розмов поки немає. Відкрийте оголошення й натисніть «Написати продавцеві».')); return; }
    list.forEach(c => {
      const d = el('div', 'ord'); d.style.cursor = 'pointer';
      d.append(el('strong', '', c.other + ' · ' + c.productName + (c.unread ? '  🔴 ' + c.unread : '')),
        el('div', 'small', (c.last || '(без повідомлень)').slice(0, 80)), el('div', 'small', fmtDate(c.ts)));
      d.onclick = () => openChat(c.id); box.appendChild(d);
    });
  } catch (e) { box.appendChild(el('div', 'empty', e.message)); }
}
async function openChat(id) {
  chatId = id; lastTs = 0; $('msgs').innerHTML = ''; $('cinput').value = '';
  go('chat');
  await pollChat(true); loadCounts();
  stopPoll(); pollTimer = setInterval(() => pollChat(false), 3000);
}
async function pollChat(first) {
  if (!chatId || polling) return;
  polling = true;
  try {
    const d = await api('/api/chats/' + chatId + '?after=' + lastTs);
    $('ctitle').textContent = d.other + ' · ' + d.productName;
    if (d.messages.length) {
      const box = $('msgs');
      const atBottom = first || box.scrollHeight - box.scrollTop - box.clientHeight < 60;
      d.messages.forEach(m => {
        const b = el('div', 'msg' + (m.mine ? ' mine' : ''));
        b.append(el('div', '', m.text), el('div', 'mt', new Date(m.ts).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })));
        box.appendChild(b); lastTs = m.ts;
      });
      if (atBottom) box.scrollTop = box.scrollHeight;
    }
  } catch (e) { /* ігноруємо */ }
  polling = false;
}
async function sendMsg() {
  const t = $('cinput').value.trim();
  if (!t || !chatId) return;
  $('cinput').value = '';
  try { await api('/api/chats/' + chatId, 'POST', { text: t }); await pollChat(false); }
  catch (e) { $('cinput').value = t; }
}
$('csend').onclick = sendMsg;
$('cinput').addEventListener('keydown', e => { if (e.key === 'Enter') sendMsg(); });
$('chatsBtn').onclick = () => go('chats');
$('cback').onclick = () => go('chats');

// ---------- Лічильники нових повідомлень і замовлень ----------
async function loadCounts() {
  if (!me) return;
  try {
    const c = await api('/api/counts');
    $('chatsBtn').textContent = '💬 Повідомлення' + (c.chats ? ' (' + c.chats + ')' : '');
    $('ordBtn').textContent = '📦 Замовлення' + (c.orders ? ' (' + c.orders + ')' : '');
  } catch (e) { /* ігноруємо */ }
}
setInterval(loadCounts, 15000);

// ---------- Сторінка продавця та відгуки ----------
async function openSeller(id) {
  const box = $('sellerbox'); box.innerHTML = '';
  go('seller');
  try {
    const s = await api('/api/sellers/' + id);
    const head = el('div', 'sbox'), row = el('div', 'srow'), who = el('div');
    who.append(el('strong', '', s.name), el('div', 'small', s.reviews.length ? '★ ' + s.avg + ' · відгуків: ' + s.reviews.length : 'Ще немає відгуків'));
    row.append(el('div', 'avatar', s.name.charAt(0).toUpperCase()), who); head.append(row); box.append(head);
    box.append(el('h2', 'sec', 'Оголошення продавця'));
    const g = el('div', 'grid'), list = products.filter(p => p.sellerId === id && !p.sold);
    if (!list.length) g.appendChild(el('div', 'empty', 'Активних оголошень немає.'));
    list.forEach(p => g.appendChild(card(p, false)));
    box.append(g, el('h2', 'sec', 'Відгуки'));
    if (id !== me.id) {
      const f = el('div', 'form'), sel = document.createElement('select'), ta = document.createElement('textarea');
      [5, 4, 3, 2, 1].forEach(n => sel.appendChild(new Option('★'.repeat(n) + ' (' + n + ')', n)));
      ta.maxLength = 300; ta.placeholder = 'Ваш відгук (необов’язково)'; ta.style.marginTop = '8px';
      const msg = el('div', 'err'), btn = el('button', '', 'Залишити відгук');
      btn.onclick = async () => {
        try { await api('/api/sellers/' + id + '/reviews', 'POST', { rating: sel.value, text: ta.value }); openSeller(id); }
        catch (e) { msg.textContent = e.message; }
      };
      f.append(el('strong', '', 'Ваша оцінка'), sel, ta, msg, btn); box.append(f);
    }
    s.reviews.forEach(r => {
      const c = el('div', 'ord');
      c.append(el('strong', '', r.author + ' · ' + '★'.repeat(r.rating)), el('div', '', r.text || ''), el('div', 'small', fmtDate(r.ts)));
      box.append(c);
    });
  } catch (e) { box.append(el('div', 'empty', e.message)); }
}
$('sback').onclick = () => go('all');
['pmin', 'pmax', 'fcity'].forEach(i => { $(i).oninput = onFilter; });
['fcond', 'sort'].forEach(i => { $(i).onchange = onFilter; });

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
  const files = [...$('ifile').files];
  try {
    for (const f of files) { if (imgList.length >= 5) break; imgList.push(await resizeImage(f)); }
    $('ierr').textContent = '';
  } catch (e) { $('ierr').textContent = e.message; }
  $('ifile').value = ''; setPreview();
};

setMode('register');
if (token) {
  api('/api/me').then(d => { me = d.user; enterShop(); }).catch(() => { token = null; localStorage.removeItem('token'); });
}