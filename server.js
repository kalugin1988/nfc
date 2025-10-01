const express = require("express");
const { Pool, Client } = require("pg");
const path = require("path");
const bodyParser = require("body-parser");
const session = require("express-session");
const bcrypt = require("bcryptjs");
require('dotenv').config();
const app = express();
const port = process.env.PORT || 3000;
const adminPool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_ADMIN_DB || 'postgres',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'password',
});
let pool;
async function createDatabaseIfNotExists() {
  try {
    const client = await adminPool.connect();
    const checkDbQuery = `SELECT 1 FROM pg_database WHERE datname = $1`;
    const dbExists = await client.query(checkDbQuery, [process.env.DB_NAME || 'nfc']);
    if (dbExists.rows.length === 0) {
      console.log(`📁 Создаем базу данных: ${process.env.DB_NAME || 'nfc'}`);
      await client.query(`CREATE DATABASE ${process.env.DB_NAME || 'nfc'}`);
      console.log('✅ База данных создана');
    } else {
      console.log('✅ База данных уже существует');
    }
    client.release();
    return true;
  } catch (error) {
    console.error('❌ Ошибка создания базы данных:', error.message);
    return false;
  }
}
async function initializeTables() {
  let client;
  try {
    client = await pool.connect();
    console.log('🔧 Создаем таблицу users...');
    const createUsersTableQuery = `CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY, login VARCHAR(50) UNIQUE NOT NULL, password VARCHAR(255) NOT NULL, user_group VARCHAR(50) NOT NULL DEFAULT 'user', full_name VARCHAR(100), registration_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP, status VARCHAR(20) NOT NULL DEFAULT 'active', last_login TIMESTAMP, created_by INTEGER REFERENCES users(id), created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);`;
    await client.query(createUsersTableQuery);
    console.log('✅ Таблица users создана/проверена');
    console.log('🔧 Создаем таблицу perco...');
    const createPercoTableQuery = `CREATE TABLE IF NOT EXISTS perco (id SERIAL PRIMARY KEY, uid BIGINT NOT NULL, lastname VARCHAR(100), firstname VARCHAR(100), middlename VARCHAR(100), type VARCHAR(20) NOT NULL, position VARCHAR(100), class VARCHAR(10), operation VARCHAR(10) NOT NULL DEFAULT 'ADD', created_by INTEGER REFERENCES users(id), created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);`;
    await client.query(createPercoTableQuery);
    console.log('✅ Таблица perco создана/проверена');
    console.log('🔧 Создаем функции и триггеры...');
    const createFunctionsQuery = `CREATE OR REPLACE FUNCTION update_updated_at_column() RETURNS TRIGGER AS $$ BEGIN NEW.updated_at = CURRENT_TIMESTAMP; RETURN NEW; END; $$ language 'plpgsql'; DROP TRIGGER IF EXISTS update_perco_updated_at ON perco; CREATE TRIGGER update_perco_updated_at BEFORE UPDATE ON perco FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`;
    await client.query(createFunctionsQuery);
    console.log('✅ Функции и триггеры созданы');
    console.log('🔧 Создаем индексы...');
    await client.query(`CREATE INDEX IF NOT EXISTS idx_perco_uid ON perco(uid);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_perco_uid_operation ON perco(uid, operation, created_at DESC);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_perco_created_by ON perco(created_by);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_users_login ON users(login);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_users_created_by ON users(created_by);`);
    console.log('✅ Индексы созданы');
    console.log('🔧 Проверяем пользователей...');
    const adminCheck = await client.query('SELECT id FROM users WHERE login = $1', ['admin']);
    if (adminCheck.rows.length === 0) {
      const hashedPassword = await bcrypt.hash('admin', 10);
      await client.query('INSERT INTO users (login, password, user_group, full_name, status) VALUES ($1, $2, $3, $4, $5)', ['admin', hashedPassword, 'admin', 'Администратор системы', 'active']);
      console.log('✅ Пользователь admin создан (пароль: admin)');
    } else {
      console.log('✅ Пользователь admin уже существует');
    }
    const userCheck = await client.query('SELECT id FROM users WHERE login = $1', ['user']);
    if (userCheck.rows.length === 0) {
      const hashedPassword = await bcrypt.hash('user', 10);
      await client.query('INSERT INTO users (login, password, user_group, full_name, status) VALUES ($1, $2, $3, $4, $5)', ['user', hashedPassword, 'user', 'Обычный пользователь', 'active']);
      console.log('✅ Пользователь user создан (пароль: user)');
    } else {
      console.log('✅ Пользователь user уже существует');
    }
    console.log('✅ Все таблицы инициализированы');
    return true;
  } catch (error) {
    console.error('❌ Ошибка инициализации таблиц:', error.message);
    console.error('Подробности:', error);
    return false;
  } finally {
    if (client) {
      client.release();
    }
  }
}
async function initializeDatabase() {
  try {
    console.log('🔧 Инициализация базы данных...');
    const dbCreated = await createDatabaseIfNotExists();
    if (!dbCreated) {
      throw new Error('Не удалось создать базу данных');
    }
    pool = new Pool({
      host: process.env.DB_HOST || 'localhost',
      port: process.env.DB_PORT || 5432,
      database: process.env.DB_NAME || 'nfc',
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD || 'password',
    });
    const tablesInitialized = await initializeTables();
    if (!tablesInitialized) {
      throw new Error('Не удалось инициализировать таблицы');
    }
    console.log('✅ База данных полностью инициализирована');
    return true;
  } catch (error) {
    console.error('❌ Ошибка инициализации базы данных:', error.message);
    return false;
  }
}
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'skud-school-25-secret-key',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 }
}));
function requireAuth(req, res, next) {
  if (req.path.startsWith('/css/') || req.path.startsWith('/js/') || req.path.startsWith('/images/') || req.path === '/login' || req.path === '/api/login' || req.path === '/api/user' || (req.path === '/' && !req.session.user)) {
    return next();
  }
  if (req.session.user) {
    next();
  } else {
    if (req.path.startsWith('/api/')) {
      return res.status(401).json({ error: "Требуется авторизация" });
    } else {
      return res.redirect('/login');
    }
  }
}
function requireAdmin(req, res, next) {
  if (req.session.user && req.session.user.user_group === 'admin') {
    next();
  } else {
    if (req.path.startsWith('/api/')) {
      return res.status(403).json({ error: "Требуются права администратора" });
    } else {
      return res.status(403).send('Доступ запрещен. Требуются права администратора.');
    }
  }
}
app.use(requireAuth);
app.use(express.static("public"));
app.get("/login", (req, res) => {
  if (req.session.user) {
    return res.redirect('/');
  }
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});
app.post("/api/login", async (req, res) => {
  const { login, password } = req.body;
  if (!login || !password) {
    return res.status(400).json({ error: "Логин и пароль обязательны" });
  }
  try {
    const client = await pool.connect();
    const result = await client.query('SELECT * FROM users WHERE login = $1 AND status = $2', [login, 'active']);
    client.release();
    if (result.rows.length === 0) {
      return res.status(401).json({ error: "Неверный логин или пароль" });
    }
    const user = result.rows[0];
    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch) {
      return res.status(401).json({ error: "Неверный логин или пароль" });
    }
    const updateClient = await pool.connect();
    await updateClient.query('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1', [user.id]);
    updateClient.release();
    req.session.user = { id: user.id, login: user.login, user_group: user.user_group, full_name: user.full_name, status: user.status };
    res.json({ status: "ok", user: req.session.user });
  } catch (error) {
    console.error('Ошибка аутентификации:', error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});
app.post("/api/logout", (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: "Ошибка выхода" });
    }
    res.json({ status: "ok" });
  });
});
app.get("/api/user", (req, res) => {
  if (req.session.user) {
    res.json({ status: "ok", user: req.session.user });
  } else {
    res.json({ status: "ok", user: null });
  }
});
app.get("/", (req, res) => {
  if (!req.session.user) {
    return res.redirect('/login');
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.get("/active-cards", (req, res) => {
  if (!req.session.user) {
    return res.redirect('/login');
  }
  res.sendFile(path.join(__dirname, 'public', 'active-cards.html'));
});
app.get("/users", requireAdmin, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'users.html'));
});
app.get("/api/status", async (req, res) => {
  try {
    const client = await pool.connect();
    await client.query('SELECT 1');
    client.release();
    res.json({ status: 'connected' });
  } catch (error) {
    res.status(500).json({ status: 'error', error: error.message });
  }
});
app.post("/api/add", async (req, res) => {
  const { uid, lastname, firstname, middlename, type, position, grade, letter } = req.body;
  if (!uid) {
    return res.status(400).json({ error: "UID required" });
  }
  try {
    const client = await pool.connect();
    let classInfo = null;
    if (type === "student") {
      classInfo = `${grade}${letter}`;
    }
    const query = `INSERT INTO perco (uid, lastname, firstname, middlename, type, position, class, operation, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, 'ADD', $8) RETURNING id`;
    const values = [parseInt(uid), lastname || null, firstname || null, middlename || null, type, position || null, classInfo, req.session.user.id];
    const result = await client.query(query, values);
    client.release();
    console.log(`✅ Новая запись добавлена пользователем ${req.session.user.login}: UID ${uid}, ID: ${result.rows[0].id}`);
    res.json({ status: "ok", id: result.rows[0].id });
  } catch (error) {
    console.error('❌ Ошибка добавления карты:', error.message);
    res.status(500).json({ error: "Database error", details: error.message });
  }
});
app.post("/api/delete", async (req, res) => {
  const { uid, lastname, firstname, middlename, type, position, grade, letter } = req.body;
  if (!uid) {
    return res.status(400).json({ error: "UID required" });
  }
  try {
    const client = await pool.connect();
    let classInfo = null;
    if (type === "student") {
      classInfo = `${grade}${letter}`;
    }
    const query = `INSERT INTO perco (uid, lastname, firstname, middlename, type, position, class, operation, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, 'DEL', $8) RETURNING id`;
    const values = [parseInt(uid), lastname || null, firstname || null, middlename || null, type, position || null, classInfo, req.session.user.id];
    const result = await client.query(query, values);
    client.release();
    console.log(`✅ Запись об удалении добавлена пользователем ${req.session.user.login}: UID ${uid}, ID: ${result.rows[0].id}`);
    res.json({ status: "ok", id: result.rows[0].id, operation: 'DEL' });
  } catch (error) {
    console.error('❌ Ошибка добавления записи об удаления:', error.message);
    res.status(500).json({ error: "Database error", details: error.message });
  }
});
app.get("/api/cards", async (req, res) => {
  try {
    const client = await pool.connect();
    let query = `SELECT p.*, u.login as created_by_login FROM perco p LEFT JOIN users u ON p.created_by = u.id ORDER BY p.created_at DESC, p.id DESC LIMIT 100`;
    if (req.session.user.user_group !== 'admin') {
      query = `SELECT p.*, u.login as created_by_login FROM perco p LEFT JOIN users u ON p.created_by = u.id WHERE p.created_by = $1 ORDER BY p.created_at DESC, p.id DESC LIMIT 100`;
    }
    const result = await client.query(query, req.session.user.user_group !== 'admin' ? [req.session.user.id] : []);
    client.release();
    res.json({ status: "ok", cards: result.rows });
  } catch (error) {
    res.status(500).json({ error: "Database error", details: error.message });
  }
});
app.get("/api/card/:uid", async (req, res) => {
  try {
    const client = await pool.connect();
    let query = `SELECT p.*, u.login as created_by_login FROM perco p LEFT JOIN users u ON p.created_by = u.id WHERE p.uid = $1 ORDER BY p.created_at DESC, p.id DESC LIMIT 1`;
    if (req.session.user.user_group !== 'admin') {
      query = `SELECT p.*, u.login as created_by_login FROM perco p LEFT JOIN users u ON p.created_by = u.id WHERE p.uid = $1 AND p.created_by = $2 ORDER BY p.created_at DESC, p.id DESC LIMIT 1`;
    }
    const result = await client.query(query, req.session.user.user_group !== 'admin' ? [parseInt(req.params.uid), req.session.user.id] : [parseInt(req.params.uid)]);
    client.release();
    if (result.rows.length > 0) {
      res.json({ status: "ok", card: result.rows[0] });
    } else {
      res.json({ status: "ok", card: null });
    }
  } catch (error) {
    res.status(500).json({ error: "Database error", details: error.message });
  }
});
app.get("/api/card/:uid/history", async (req, res) => {
  try {
    const client = await pool.connect();
    let query = `SELECT p.*, u.login as created_by_login FROM perco p LEFT JOIN users u ON p.created_by = u.id WHERE p.uid = $1 ORDER BY p.created_at DESC, p.id DESC`;
    if (req.session.user.user_group !== 'admin') {
      query = `SELECT p.*, u.login as created_by_login FROM perco p LEFT JOIN users u ON p.created_by = u.id WHERE p.uid = $1 AND p.created_by = $2 ORDER BY p.created_at DESC, p.id DESC`;
    }
    const result = await client.query(query, req.session.user.user_group !== 'admin' ? [parseInt(req.params.uid), req.session.user.id] : [parseInt(req.params.uid)]);
    client.release();
    res.json({ status: "ok", history: result.rows });
  } catch (error) {
    res.status(500).json({ error: "Database error", details: error.message });
  }
});
app.get("/api/active-cards", async (req, res) => {
  try {
    const client = await pool.connect();
    let query = `WITH LatestOperations AS (SELECT DISTINCT ON (p.uid) p.*, u.login as created_by_login FROM perco p LEFT JOIN users u ON p.created_by = u.id ORDER BY p.uid, p.created_at DESC, p.id DESC) SELECT * FROM LatestOperations WHERE operation = 'ADD'`;
    if (req.session.user.user_group !== 'admin') {
      query = `WITH LatestOperations AS (SELECT DISTINCT ON (p.uid) p.*, u.login as created_by_login FROM perco p LEFT JOIN users u ON p.created_by = u.id WHERE p.created_by = $1 ORDER BY p.uid, p.created_at DESC, p.id DESC) SELECT * FROM LatestOperations WHERE operation = 'ADD'`;
    }
    const result = await client.query(query, req.session.user.user_group !== 'admin' ? [req.session.user.id] : []);
    client.release();
    res.json({ status: "ok", activeCards: result.rows });
  } catch (error) {
    console.error('❌ Ошибка получения активных карт:', error.message);
    res.status(500).json({ error: "Database error", details: error.message });
  }
});
app.get("/api/users", requireAdmin, async (req, res) => {
  try {
    const client = await pool.connect();
    const result = await client.query(`SELECT u.*, creator.login as created_by_login FROM users u LEFT JOIN users creator ON u.created_by = creator.id ORDER BY u.id`);
    client.release();
    res.json({ status: "ok", users: result.rows });
  } catch (error) {
    console.error('❌ Ошибка получения пользователей:', error.message);
    res.status(500).json({ error: "Database error", details: error.message });
  }
});
app.post("/api/users", requireAdmin, async (req, res) => {
  const { login, password, user_group, full_name, status } = req.body;
  if (!login || !password) {
    return res.status(400).json({ error: "Логин и пароль обязательны" });
  }
  try {
    const client = await pool.connect();
    const existingUser = await client.query('SELECT id FROM users WHERE login = $1', [login]);
    if (existingUser.rows.length > 0) {
      client.release();
      return res.status(400).json({ error: "Пользователь с таким логином уже существует" });
    }
    const hashedPassword = await bcrypt.hash(password, 10);
    const query = `INSERT INTO users (login, password, user_group, full_name, status, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`;
    const result = await client.query(query, [login, hashedPassword, user_group || 'user', full_name || null, status || 'active', req.session.user.id]);
    client.release();
    console.log(`✅ Пользователь ${login} создан администратором ${req.session.user.login}`);
    res.json({ status: "ok", id: result.rows[0].id });
  } catch (error) {
    console.error('❌ Ошибка создания пользователя:', error.message);
    res.status(500).json({ error: "Database error", details: error.message });
  }
});
app.put("/api/users/:id", requireAdmin, async (req, res) => {
  const { login, user_group, full_name, status } = req.body;
  const userId = parseInt(req.params.id);
  if (!login) {
    return res.status(400).json({ error: "Логин обязателен" });
  }
  try {
    const client = await pool.connect();
    const existingUser = await client.query('SELECT id FROM users WHERE id = $1', [userId]);
    if (existingUser.rows.length === 0) {
      client.release();
      return res.status(404).json({ error: "Пользователь не найден" });
    }
    const loginCheck = await client.query('SELECT id FROM users WHERE login = $1 AND id != $2', [login, userId]);
    if (loginCheck.rows.length > 0) {
      client.release();
      return res.status(400).json({ error: "Логин уже занят другим пользователем" });
    }
    const query = `UPDATE users SET login = $1, user_group = $2, full_name = $3, status = $4 WHERE id = $5 RETURNING id`;
    const result = await client.query(query, [login, user_group || 'user', full_name || null, status || 'active', userId]);
    client.release();
    console.log(`✅ Пользователь ${login} обновлен администратором ${req.session.user.login}`);
    res.json({ status: "ok", id: result.rows[0].id });
  } catch (error) {
    console.error('❌ Ошибка обновления пользователя:', error.message);
    res.status(500).json({ error: "Database error", details: error.message });
  }
});
app.delete("/api/users/:id", requireAdmin, async (req, res) => {
  const userId = parseInt(req.params.id);
  if (userId === req.session.user.id) {
    return res.status(400).json({ error: "Нельзя удалить самого себя" });
  }
  try {
    const client = await pool.connect();
    const existingUser = await client.query('SELECT id, login FROM users WHERE id = $1', [userId]);
    if (existingUser.rows.length === 0) {
      client.release();
      return res.status(404).json({ error: "Пользователь не найден" });
    }
    const result = await client.query('DELETE FROM users WHERE id = $1 RETURNING id', [userId]);
    client.release();
    console.log(`✅ Пользователь ${existingUser.rows[0].login} удален администратором ${req.session.user.login}`);
    res.json({ status: "ok", deleted: true });
  } catch (error) {
    console.error('❌ Ошибка удаления пользователя:', error.message);
    res.status(500).json({ error: "Database error", details: error.message });
  }
});
app.post("/api/users/:id/change-password", requireAdmin, async (req, res) => {
  const { password } = req.body;
  const userId = parseInt(req.params.id);
  if (!password) {
    return res.status(400).json({ error: "Пароль обязателен" });
  }
  try {
    const client = await pool.connect();
    const existingUser = await client.query('SELECT id FROM users WHERE id = $1', [userId]);
    if (existingUser.rows.length === 0) {
      client.release();
      return res.status(404).json({ error: "Пользователь не найден" });
    }
    const hashedPassword = await bcrypt.hash(password, 10);
    await client.query('UPDATE users SET password = $1 WHERE id = $2', [hashedPassword, userId]);
    client.release();
    console.log(`✅ Пароль пользователя ID ${userId} изменен администратором ${req.session.user.login}`);
    res.json({ status: "ok" });
  } catch (error) {
    console.error('❌ Ошибка смены пароля:', error.message);
    res.status(500).json({ error: "Database error", details: error.message });
  }
});
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: "API endpoint not found" });
});
app.use('*', (req, res) => {
  if (req.session.user) {
    res.status(404).send('Страница не найдена');
  } else {
    res.redirect('/login');
  }
});
initializeDatabase().then((success) => {
  if (success) {
    app.listen(port, () => {
      console.log(`🚀 Сервер запущен: http://localhost:${port}`);
      console.log(`🔐 Демо доступы: Логин: admin, Пароль: admin (Администратор) | Логин: user, Пароль: user (Пользователь)`);
      console.log(`📊 Страница активных карт: http://localhost:${port}/active-cards`);
      console.log(`👥 Управление пользователями: http://localhost:${port}/users`);
    });
  } else {
    console.log('❌ Не удалось инициализировать базу данных. Сервер не запущен.');
    process.exit(1);
  }
});