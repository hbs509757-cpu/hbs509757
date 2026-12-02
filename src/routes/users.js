const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// GET /api/users — 傳回所有使用者的 id 和名稱，供前端建立 name→id 映射
router.get('/', requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query('SELECT id, name FROM users ORDER BY id');
    res.json({ data: rows, error: null });
  } catch (err) {
    console.error('users GET error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

module.exports = router;
