const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'змініть-цей-секрет-на-свій';
const DB_FILE = path.join(__dirname, 'data.json');

app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- "База даних" у файлі data.json ----------
function load() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { return { users: [], products: [] }; }
}
function save(db) { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); }
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- Перевірка входу ----------
function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  try { req.userId = jwt.verify(token, SECRET).id; next(); }
  catch { res.status(401).json({ error: 'Потрібно увійти' }); }
}
const makeToken = u => jwt.sign({ id: u.id }, SECRET, { expiresIn: '7d' });
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, contact: u.contact });

// ---------- Реєстрація та вхід ----------
app.post('/api/register', (req, res) => {
  const { name, email, password, contact } = req.body;
  if (!name || name.trim().length < 2) return res.status(400).json({ error: 'Введіть ім’я' });
  if (!/^\S+@\S+\.\S+$/.test(email || '')) return res.status(400).json({ error: 'Некоректна пошта' });
  if (!password || password.length < 6) return res.status(400).json({ error: 'Пароль мінімум 6 символів' });
  const db = load();
  const mail = email.trim().toLowerCase();
  if (db.users.some(u => u.email === mail)) return res.status(400).json({ error: 'Така пошта вже зареєстрована' });
  const user = { id: newId(), name: name.trim(), email: mail, contact: (contact || '').trim(), pw: bcrypt.hashSync(password, 10) };
  db.users.push(user); save(db);
  res.json({ token: makeToken(user), user: publicUser(user) });
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  const user = load().users.find(u => u.email === (email || '').trim().toLowerCase());
  if (!user || !bcrypt.compareSync(password || '', user.pw))
    return res.status(400).json({ error: 'Невірна пошта або пароль' });
  res.json({ token: makeToken(user), user: publicUser(user) });
});

app.get('/api/me', auth, (req, res) => {
  const user = load().users.find(u => u.id === req.userId);
  if (!user) return res.status(401).json({ error: 'Користувача не знайдено' });
  res.json({ user: publicUser(user) });
});

app.put('/api/me', auth, (req, res) => {
  const { name, contact } = req.body;
  if (!name || name.trim().length < 2) return res.status(400).json({ error: 'Введіть ім’я' });
  const db = load();
  const user = db.users.find(u => u.id === req.userId);
  if (!user) return res.status(401).json({ error: 'Потрібно увійти' });
  user.name = name.trim().slice(0, 40); user.contact = (contact || '').trim().slice(0, 80);
  save(db); res.json({ user: publicUser(user) });
});

// ---------- Товари ----------
app.get('/api/products', auth, (req, res) => {
  const db = load();
  const list = db.products.map(p => {
    const s = db.users.find(u => u.id === p.sellerId) || {};
    return { ...p, seller: s.name || '—', contact: s.contact || s.email || '' };
  });
  res.json(list.sort((a, b) => b.ts - a.ts));
});

function checkProduct(b) {
  const name = (b.name || '').trim(), price = Number(b.price);
  if (name.length < 2) return 'Введіть назву товару';
  if (!(price >= 0) || b.price === '' || b.price == null) return 'Вкажіть коректну ціну';
  return null;
}
const fields = b => ({ name: b.name.trim().slice(0, 60), price: Number(b.price), cat: b.cat || 'Інше',
  emoji: (b.emoji || '📦').slice(0, 4), desc: (b.desc || '').slice(0, 300),
  img: (typeof b.img === 'string' && b.img.startsWith('data:image/') && b.img.length < 400000) ? b.img : '',
  city: (b.city || '').trim().slice(0, 40), cond: b.cond === 'Вживане' ? 'Вживане' : 'Нове' });

app.post('/api/products', auth, (req, res) => {
  const err = checkProduct(req.body);
  if (err) return res.status(400).json({ error: err });
  const db = load();
  const p = { id: newId(), sellerId: req.userId, ts: Date.now(), ...fields(req.body) };
  db.products.push(p); save(db); res.json(p);
});

app.put('/api/products/:id', auth, (req, res) => {
  const err = checkProduct(req.body);
  if (err) return res.status(400).json({ error: err });
  const db = load();
  const p = db.products.find(x => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Товар не знайдено' });
  if (p.sellerId !== req.userId) return res.status(403).json({ error: 'Це не ваш товар' });
  Object.assign(p, fields(req.body)); save(db); res.json(p);
});

app.delete('/api/products/:id', auth, (req, res) => {
  const db = load();
  const p = db.products.find(x => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Товар не знайдено' });
  if (p.sellerId !== req.userId) return res.status(403).json({ error: 'Це не ваш товар' });
  db.products = db.products.filter(x => x.id !== p.id); save(db); res.json({ ok: true });
});

app.listen(PORT, () => console.log('Магазин працює: http://localhost:' + PORT));