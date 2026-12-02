require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const authRouter      = require('./routes/auth');
const punchRouter     = require('./routes/punch');
const cfgRouter       = require('./routes/cfg');
const approvalsRouter = require('./routes/approvals');
const logsRouter      = require('./routes/logs');
const drawsRouter     = require('./routes/draws');
const leaveRouter     = require('./routes/leave');
const usersRouter     = require('./routes/users');
const mtgRouter       = require('./routes/mtg');
const chatRouter      = require('./routes/chat');
const pushRouter      = require('./routes/push');

// Startup: create Phase 3 tables + Phase 4 chat/push tables + normalize user names (all idempotent)
(async () => {
  const db = require('./db');
  // Phase 3 tables
  await db.query(`CREATE TABLE IF NOT EXISTS projects (
    id SERIAL PRIMARY KEY, name VARCHAR(200) NOT NULL,
    owner VARCHAR(100), designer VARCHAR(100),
    status VARCHAR(20) NOT NULL DEFAULT '進行中' CHECK (status IN ('進行中','暫緩','結案')),
    plan TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`).catch(() => {});
  await db.query(`CREATE TABLE IF NOT EXISTS project_links (
    id SERIAL PRIMARY KEY, project_id INT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title VARCHAR(200), url TEXT NOT NULL
  )`).catch(() => {});
  await db.query(`CREATE TABLE IF NOT EXISTS meetings (
    id SERIAL PRIMARY KEY, date DATE NOT NULL UNIQUE,
    time VARCHAR(10) NOT NULL DEFAULT '09:30',
    place VARCHAR(100) NOT NULL DEFAULT '辦公室',
    topic TEXT, attendees JSONB NOT NULL DEFAULT '[]',
    held BOOLEAN, cancel_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`).catch(() => {});
  await db.query(`CREATE TABLE IF NOT EXISTS meeting_notes (
    meeting_id INT NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
    project_id INT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    content TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (meeting_id, project_id)
  )`).catch(() => {});
  await db.query(`CREATE TABLE IF NOT EXISTS todos (
    id SERIAL PRIMARY KEY, project_id INT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    assignee VARCHAR(100) NOT NULL DEFAULT '', text TEXT NOT NULL,
    since VARCHAR(20), done BOOLEAN NOT NULL DEFAULT false,
    done_in_meeting_id INT REFERENCES meetings(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`).catch(() => {});
  // Phase 4 tables: chat rooms + push subscriptions
  await db.query(`CREATE TABLE IF NOT EXISTS chat_rooms (
    id SERIAL PRIMARY KEY, name VARCHAR(200) NOT NULL,
    is_company BOOLEAN NOT NULL DEFAULT false, drive_url TEXT,
    created_by INT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`).catch(() => {});
  await db.query(`CREATE TABLE IF NOT EXISTS room_members (
    room_id INT NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (room_id, user_id)
  )`).catch(() => {});
  await db.query(`CREATE TABLE IF NOT EXISTS chat_messages (
    id SERIAL PRIMARY KEY, room_id INT NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
    sender_id INT REFERENCES users(id), msg_type VARCHAR(20) NOT NULL DEFAULT 'text',
    text TEXT, img_data TEXT, file_name TEXT, file_url TEXT,
    reply_to INT REFERENCES chat_messages(id), is_recalled BOOLEAN NOT NULL DEFAULT false,
    is_sys BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`).catch(() => {});
  await db.query(`CREATE TABLE IF NOT EXISTS room_reads (
    room_id INT NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    msg_count INT NOT NULL DEFAULT 0, read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (room_id, user_id)
  )`).catch(() => {});
  await db.query(`CREATE TABLE IF NOT EXISTS push_subscriptions (
    id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, endpoint)
  )`).catch(() => {});
  // Name fixes (full → short)
  const fixes = [
    ['wanru200708@gmail.com', '宛汝'],
    ['zj250173@gmail.com',    '麗潔'],
    ['mnkkm69@gmail.com',     '佳勲'],
  ];
  for (const [email, name] of fixes) {
    await db.query('UPDATE users SET name=$1 WHERE email=$2 AND name<>$1', [name, email]).catch(() => {});
  }
})();

const app = express();

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, '../public')));

app.use('/api/auth',      authRouter);
app.use('/api/punch',     punchRouter);
app.use('/api/cfg',       cfgRouter);
app.use('/api/approvals', approvalsRouter);
app.use('/api/logs',      logsRouter);
app.use('/api/draws',     drawsRouter);
app.use('/api/leave',     leaveRouter);
app.use('/api/users',     usersRouter);
app.use('/api/mtg',       mtgRouter);
app.use('/api/chat',      chatRouter);
app.use('/api/push',      pushRouter);

app.get('/api/health', (req, res) => {
  res.json({ data: 'ok', error: null, ts: new Date().toISOString() });
});


app.use('/api', (req, res) => {
  res.status(404).json({ data: null, error: `找不到路由 ${req.method} ${req.path}` });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// 本機開發時啟動 HTTP server；Vercel 環境直接 export app
if (process.env.VERCEL !== '1') {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`惠邦 API 啟動 — port ${PORT}`);
  });
}

module.exports = app;
