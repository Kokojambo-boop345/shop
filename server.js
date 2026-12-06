try { process.loadEnvFile(); } catch {}   // читає файл .env, якщо він є (локально)

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'змініть-цей-секрет-на-свій';

if (!process.env.DATABASE_URL) {
  console.error('Не задано DATABASE_URL (адресу бази даних). Див. інструкцію.');
  process.exit(1);
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

app.use(express.json({ limit: '6mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
// обгортка, щоб помилки бази не валили сервер
const wrap = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(500).json({ error: 'Помилка сервера' }); });

// ---------- Таблиці створюються самі ----------
async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
      contact TEXT DEFAULT '', pw TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY, seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ts BIGINT NOT NULL, name TEXT NOT NULL, price NUMERIC NOT NULL, cat TEXT, emoji TEXT,
      descr TEXT DEFAULT '', img TEXT DEFAULT '', city TEXT DEFAULT '', cond TEXT DEFAULT 'Нове'
    );
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, product_id TEXT, product_name TEXT, price NUMERIC,
      seller_id TEXT, seller_name TEXT, buyer_id TEXT, buyer_name TEXT,
      phone TEXT, city TEXT, warehouse TEXT, status TEXT DEFAULT 'Нове', ts BIGINT
    );
    CREATE TABLE IF NOT EXISTS chats (
      id TEXT PRIMARY KEY, product_id TEXT, product_name TEXT, seller_id TEXT, buyer_id TEXT, ts BIGINT,
      UNIQUE (product_id, buyer_id)
    );
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY, chat_id TEXT, sender_id TEXT, text TEXT, ts BIGINT
    );
    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY, seller_id TEXT, author_id TEXT, author_name TEXT, rating INT, text TEXT, ts BIGINT,
      UNIQUE (seller_id, author_id)
    );
    ALTER TABLE products ADD COLUMN IF NOT EXISTS imgs TEXT DEFAULT '[]';
    ALTER TABLE products ADD COLUMN IF NOT EXISTS sold BOOLEAN DEFAULT false;
    ALTER TABLE chats ADD COLUMN IF NOT EXISTS buyer_read BIGINT DEFAULT 0;
    ALTER TABLE chats ADD COLUMN IF NOT EXISTS seller_read BIGINT DEFAULT 0;`);
}

// ---------- Перевірка входу ----------
function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  try { req.userId = jwt.verify(token, SECRET).id; next(); }
  catch { res.status(401).json({ error: 'Потрібно увійти' }); }
}
const makeToken = u => jwt.sign({ id: u.id }, SECRET, { expiresIn: '7d' });
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, contact: u.contact });

// ---------- Реєстрація та вхід ----------
app.post('/api/register', wrap(async (req, res) => {
  const { name, email, password, contact } = req.body;
  if (!name || name.trim().length < 2) return res.status(400).json({ error: 'Введіть ім’я' });
  if (!/^\S+@\S+\.\S+$/.test(email || '')) return res.status(400).json({ error: 'Некоректна пошта' });
  if (!password || password.length < 6) return res.status(400).json({ error: 'Пароль мінімум 6 символів' });
  const mail = email.trim().toLowerCase();
  const exists = await pool.query('SELECT 1 FROM users WHERE email = $1', [mail]);
  if (exists.rowCount) return res.status(400).json({ error: 'Така пошта вже зареєстрована' });
  const user = { id: newId(), name: name.trim().slice(0, 40), email: mail, contact: (contact || '').trim().slice(0, 80) };
  await pool.query('INSERT INTO users (id, name, email, contact, pw) VALUES ($1,$2,$3,$4,$5)',
    [user.id, user.name, user.email, user.contact, bcrypt.hashSync(password, 10)]);
  res.json({ token: makeToken(user), user: publicUser(user) });
}));

app.post('/api/login', wrap(async (req, res) => {
  const { email, password } = req.body;
  const r = await pool.query('SELECT * FROM users WHERE email = $1', [(email || '').trim().toLowerCase()]);
  const user = r.rows[0];
  if (!user || !bcrypt.compareSync(password || '', user.pw))
    return res.status(400).json({ error: 'Невірна пошта або пароль' });
  res.json({ token: makeToken(user), user: publicUser(user) });
}));

app.get('/api/me', auth, wrap(async (req, res) => {
  const r = await pool.query('SELECT * FROM users WHERE id = $1', [req.userId]);
  if (!r.rowCount) return res.status(401).json({ error: 'Користувача не знайдено' });
  res.json({ user: publicUser(r.rows[0]) });
}));

app.put('/api/me', auth, wrap(async (req, res) => {
  const { name, contact } = req.body;
  if (!name || name.trim().length < 2) return res.status(400).json({ error: 'Введіть ім’я' });
  const r = await pool.query('UPDATE users SET name = $1, contact = $2 WHERE id = $3 RETURNING *',
    [name.trim().slice(0, 40), (contact || '').trim().slice(0, 80), req.userId]);
  if (!r.rowCount) return res.status(401).json({ error: 'Потрібно увійти' });
  res.json({ user: publicUser(r.rows[0]) });
}));

// ---------- Товари ----------
const toProduct = r => ({
  id: r.id, sellerId: r.seller_id, ts: Number(r.ts), name: r.name, price: Number(r.price), cat: r.cat,
  emoji: r.emoji, desc: r.descr, img: r.img, imgs: (() => { try { const a = JSON.parse(r.imgs || '[]'); return a.length ? a : (r.img ? [r.img] : []); } catch { return r.img ? [r.img] : []; } })(), sold: !!r.sold, city: r.city, cond: r.cond,
  seller: r.seller_name || '—', contact: r.seller_contact || r.seller_email || ''
});

app.get('/api/products', auth, wrap(async (req, res) => {
  const r = await pool.query(`
    SELECT p.*, u.name AS seller_name, u.contact AS seller_contact, u.email AS seller_email
    FROM products p LEFT JOIN users u ON u.id = p.seller_id ORDER BY p.ts DESC`);
  res.json(r.rows.map(toProduct));
}));

function checkProduct(b) {
  const name = (b.name || '').trim(), price = Number(b.price);
  if (name.length < 2) return 'Введіть назву товару';
  if (!(price >= 0) || b.price === '' || b.price == null) return 'Вкажіть коректну ціну';
  return null;
}
const cleanImgs = b => (Array.isArray(b.imgs) ? b.imgs : []).filter(x => typeof x === 'string' && x.startsWith('data:image/') && x.length < 400000).slice(0, 5);
const fields = b => ({
  name: b.name.trim().slice(0, 60), price: Number(b.price), cat: b.cat || 'Інше',
  emoji: (b.emoji || '📦').slice(0, 4), descr: (b.desc || '').slice(0, 300),
  img: cleanImgs(b)[0] || '', imgs: JSON.stringify(cleanImgs(b)),
  city: (b.city || '').trim().slice(0, 40), cond: b.cond === 'Вживане' ? 'Вживане' : 'Нове'
});

app.post('/api/products', auth, wrap(async (req, res) => {
  const err = checkProduct(req.body);
  if (err) return res.status(400).json({ error: err });
  const f = fields(req.body), id = newId();
  await pool.query(
    `INSERT INTO products (id, seller_id, ts, name, price, cat, emoji, descr, img, city, cond, imgs)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [id, req.userId, Date.now(), f.name, f.price, f.cat, f.emoji, f.descr, f.img, f.city, f.cond, f.imgs]);
  res.json({ id });
}));

app.put('/api/products/:id', auth, wrap(async (req, res) => {
  const err = checkProduct(req.body);
  if (err) return res.status(400).json({ error: err });
  const cur = await pool.query('SELECT seller_id FROM products WHERE id = $1', [req.params.id]);
  if (!cur.rowCount) return res.status(404).json({ error: 'Товар не знайдено' });
  if (cur.rows[0].seller_id !== req.userId) return res.status(403).json({ error: 'Це не ваш товар' });
  const f = fields(req.body);
  await pool.query(
    `UPDATE products SET name=$1, price=$2, cat=$3, emoji=$4, descr=$5, img=$6, city=$7, cond=$8, imgs=$10 WHERE id=$9`,
    [f.name, f.price, f.cat, f.emoji, f.descr, f.img, f.city, f.cond, req.params.id, f.imgs]);
  res.json({ ok: true });
}));

app.delete('/api/products/:id', auth, wrap(async (req, res) => {
  const cur = await pool.query('SELECT seller_id FROM products WHERE id = $1', [req.params.id]);
  if (!cur.rowCount) return res.status(404).json({ error: 'Товар не знайдено' });
  if (cur.rows[0].seller_id !== req.userId) return res.status(403).json({ error: 'Це не ваш товар' });
  await pool.query('DELETE FROM products WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// ---------- Нова пошта (ключ API лишається на сервері) ----------
async function np(model, method, props) {
  if (!process.env.NP_API_KEY) throw new Error('На сервері не задано NP_API_KEY');
  const r = await fetch('https://api.novaposhta.ua/v2.0/json/', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey: process.env.NP_API_KEY, modelName: model, calledMethod: method, methodProperties: props })
  });
  const d = await r.json();
  if (!d.success) throw new Error((d.errors && d.errors[0]) || 'Помилка Нової пошти');
  return d.data;
}
app.get('/api/np/cities', auth, async (req, res) => {
  try {
    const data = await np('Address', 'getCities', { FindByString: String(req.query.q || '').slice(0, 40), Limit: '15' });
    res.json(data.map(c => ({ ref: c.Ref, name: c.Description + (c.AreaDescription ? ' (' + c.AreaDescription + ' обл.)' : '') })));
  } catch (e) { res.status(502).json({ error: e.message }); }
});
app.get('/api/np/warehouses', auth, async (req, res) => {
  try {
    const data = await np('Address', 'getWarehouses', { CityRef: String(req.query.city || ''), Limit: '500' });
    res.json(data.map(w => w.Description));
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// ---------- Замовлення ----------
const toOrder = r => ({ id: r.id, productName: r.product_name, price: Number(r.price), sellerName: r.seller_name,
  buyerName: r.buyer_name, phone: r.phone, city: r.city, warehouse: r.warehouse, status: r.status, ts: Number(r.ts) });

app.post('/api/orders', auth, wrap(async (req, res) => {
  const { productId, name, phone, city, warehouse } = req.body;
  if (!name || name.trim().length < 2) return res.status(400).json({ error: 'Введіть ім’я отримувача' });
  if (!/^[+\d][\d\s()-]{8,}$/.test(phone || '')) return res.status(400).json({ error: 'Введіть коректний телефон' });
  if (!city || !warehouse) return res.status(400).json({ error: 'Оберіть місто та відділення' });
  const r = await pool.query(`SELECT p.*, u.name AS seller_name FROM products p LEFT JOIN users u ON u.id = p.seller_id WHERE p.id = $1`, [productId]);
  const p = r.rows[0];
  if (!p) return res.status(404).json({ error: 'Товар не знайдено' });
  if (p.seller_id === req.userId) return res.status(400).json({ error: 'Не можна замовити власний товар' });
  await pool.query(
    `INSERT INTO orders (id, product_id, product_name, price, seller_id, seller_name, buyer_id, buyer_name, phone, city, warehouse, status, ts)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'Нове',$12)`,
    [newId(), p.id, p.name, p.price, p.seller_id, p.seller_name || '', req.userId, name.trim().slice(0, 60),
     phone.trim().slice(0, 25), String(city).slice(0, 100), String(warehouse).slice(0, 200), Date.now()]);
  res.json({ ok: true });
}));

app.get('/api/orders', auth, wrap(async (req, res) => {
  const bought = await pool.query('SELECT * FROM orders WHERE buyer_id = $1 ORDER BY ts DESC', [req.userId]);
  const sold = await pool.query('SELECT * FROM orders WHERE seller_id = $1 ORDER BY ts DESC', [req.userId]);
  res.json({ bought: bought.rows.map(toOrder), sold: sold.rows.map(toOrder) });
}));

app.put('/api/orders/:id', auth, wrap(async (req, res) => {
  const status = req.body.status;
  if (!['Відправлено', 'Скасовано'].includes(status)) return res.status(400).json({ error: 'Невірний статус' });
  const r = await pool.query('UPDATE orders SET status = $1 WHERE id = $2 AND seller_id = $3', [status, req.params.id, req.userId]);
  if (!r.rowCount) return res.status(404).json({ error: 'Замовлення не знайдено' });
  res.json({ ok: true });
}));

// ---------- Чат між покупцем і продавцем ----------
async function myChat(id, userId) {
  const r = await pool.query(`
    SELECT c.*, s.name AS seller_name, b.name AS buyer_name FROM chats c
    LEFT JOIN users s ON s.id = c.seller_id LEFT JOIN users b ON b.id = c.buyer_id
    WHERE c.id = $1 AND (c.seller_id = $2 OR c.buyer_id = $2)`, [id, userId]);
  return r.rows[0];
}

app.post('/api/chats', auth, wrap(async (req, res) => {
  const r = await pool.query('SELECT id, name, seller_id FROM products WHERE id = $1', [req.body.productId]);
  const p = r.rows[0];
  if (!p) return res.status(404).json({ error: 'Товар не знайдено' });
  if (p.seller_id === req.userId) return res.status(400).json({ error: 'Це ваше оголошення' });
  const ex = await pool.query('SELECT id FROM chats WHERE product_id = $1 AND buyer_id = $2', [p.id, req.userId]);
  if (ex.rowCount) return res.json({ id: ex.rows[0].id });
  const id = newId();
  await pool.query('INSERT INTO chats (id, product_id, product_name, seller_id, buyer_id, ts) VALUES ($1,$2,$3,$4,$5,$6)',
    [id, p.id, p.name, p.seller_id, req.userId, Date.now()]);
  res.json({ id });
}));

app.get('/api/chats', auth, wrap(async (req, res) => {
  const r = await pool.query(`
    SELECT c.*, s.name AS seller_name, b.name AS buyer_name,
      (SELECT text FROM messages m WHERE m.chat_id = c.id ORDER BY m.ts DESC LIMIT 1) AS last_text,
      (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id AND m.sender_id <> $1 AND m.ts > CASE WHEN c.seller_id = $1 THEN c.seller_read ELSE c.buyer_read END) AS unread
    FROM chats c LEFT JOIN users s ON s.id = c.seller_id LEFT JOIN users b ON b.id = c.buyer_id
    WHERE c.seller_id = $1 OR c.buyer_id = $1 ORDER BY c.ts DESC`, [req.userId]);
  res.json(r.rows.map(c => ({ id: c.id, productName: c.product_name,
    other: c.seller_id === req.userId ? c.buyer_name : c.seller_name, last: c.last_text || '', ts: Number(c.ts), unread: Number(c.unread) })));
}));

app.get('/api/chats/:id', auth, wrap(async (req, res) => {
  const c = await myChat(req.params.id, req.userId);
  if (!c) return res.status(404).json({ error: 'Розмову не знайдено' });
  const m = await pool.query('SELECT * FROM messages WHERE chat_id = $1 AND ts > $2 ORDER BY ts ASC LIMIT 200',
    [c.id, Number(req.query.after) || 0]);
  await pool.query(c.seller_id === req.userId ? 'UPDATE chats SET seller_read = $1 WHERE id = $2' : 'UPDATE chats SET buyer_read = $1 WHERE id = $2', [Date.now(), c.id]);
  res.json({ productName: c.product_name, other: c.seller_id === req.userId ? c.buyer_name : c.seller_name,
    messages: m.rows.map(x => ({ id: x.id, mine: x.sender_id === req.userId, text: x.text, ts: Number(x.ts) })) });
}));

app.post('/api/chats/:id', auth, wrap(async (req, res) => {
  const c = await myChat(req.params.id, req.userId);
  if (!c) return res.status(404).json({ error: 'Розмову не знайдено' });
  const text = String(req.body.text || '').trim().slice(0, 1000);
  if (!text) return res.status(400).json({ error: 'Порожнє повідомлення' });
  const ts = Date.now();
  await pool.query('INSERT INTO messages (id, chat_id, sender_id, text, ts) VALUES ($1,$2,$3,$4,$5)', [newId(), c.id, req.userId, text, ts]);
  await pool.query('UPDATE chats SET ts = $1 WHERE id = $2', [ts, c.id]);
  res.json({ ok: true });
}));

// ---------- Лічильники, «Продано», сторінка продавця, відгуки ----------
app.get('/api/counts', auth, wrap(async (req, res) => {
  const m = await pool.query(`SELECT COUNT(*) FROM messages m JOIN chats c ON c.id = m.chat_id
    WHERE m.sender_id <> $1 AND (c.seller_id = $1 OR c.buyer_id = $1)
    AND m.ts > CASE WHEN c.seller_id = $1 THEN c.seller_read ELSE c.buyer_read END`, [req.userId]);
  const o = await pool.query(`SELECT COUNT(*) FROM orders WHERE seller_id = $1 AND status = 'Нове'`, [req.userId]);
  res.json({ chats: Number(m.rows[0].count), orders: Number(o.rows[0].count) });
}));

app.put('/api/products/:id/sold', auth, wrap(async (req, res) => {
  const r = await pool.query('UPDATE products SET sold = $1 WHERE id = $2 AND seller_id = $3', [!!req.body.sold, req.params.id, req.userId]);
  if (!r.rowCount) return res.status(404).json({ error: 'Товар не знайдено' });
  res.json({ ok: true });
}));

app.get('/api/sellers/:id', auth, wrap(async (req, res) => {
  const u = (await pool.query('SELECT id, name FROM users WHERE id = $1', [req.params.id])).rows[0];
  if (!u) return res.status(404).json({ error: 'Продавця не знайдено' });
  const rv = (await pool.query('SELECT * FROM reviews WHERE seller_id = $1 ORDER BY ts DESC LIMIT 50', [u.id])).rows;
  const avg = rv.length ? rv.reduce((a, x) => a + x.rating, 0) / rv.length : 0;
  res.json({ id: u.id, name: u.name, avg: Math.round(avg * 10) / 10,
    reviews: rv.map(x => ({ author: x.author_name, rating: x.rating, text: x.text, ts: Number(x.ts) })) });
}));

app.post('/api/sellers/:id/reviews', auth, wrap(async (req, res) => {
  if (req.params.id === req.userId) return res.status(400).json({ error: 'Не можна оцінити себе' });
  const rating = Math.round(Number(req.body.rating));
  if (!(rating >= 1 && rating <= 5)) return res.status(400).json({ error: 'Оберіть оцінку від 1 до 5' });
  const seller = await pool.query('SELECT 1 FROM users WHERE id = $1', [req.params.id]);
  if (!seller.rowCount) return res.status(404).json({ error: 'Продавця не знайдено' });
  const me = (await pool.query('SELECT name FROM users WHERE id = $1', [req.userId])).rows[0];
  await pool.query(`INSERT INTO reviews (id, seller_id, author_id, author_name, rating, text, ts) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (seller_id, author_id) DO UPDATE SET rating = EXCLUDED.rating, text = EXCLUDED.text, ts = EXCLUDED.ts, author_name = EXCLUDED.author_name`,
    [newId(), req.params.id, req.userId, me ? me.name : '—', rating, String(req.body.text || '').trim().slice(0, 300), Date.now()]);
  res.json({ ok: true });
}));

initDb()
  .then(() => app.listen(PORT, () => console.log('Магазин працює: http://localhost:' + PORT)))
  .catch(e => { console.error('Не вдалося підключитися до бази даних:', e.message); process.exit(1); });