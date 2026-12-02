const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// GET /api/users — 傳回所有啟用使用者，供前端建立 name→id 映射、動態 ORDER/MAKERS
router.get('/', requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query(
      'SELECT id, name, email, role, sort_order, avatar_color FROM users WHERE active=true ORDER BY sort_order, id'
    );
    res.json({
      data: rows.map(r => ({
        id:          r.id,
        name:        r.name,
        email:       r.email,
        role:        r.role,
        sortOrder:   r.sort_order,
        avatarColor: r.avatar_color,
      })),
      error: null,
    });
  } catch (err) {
    console.error('users GET error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

module.exports = router;
