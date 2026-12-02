const express = require('express');
const webPush = require('web-push');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// 設定 VAPID（只在有 key 的環境才設）
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  webPush.setVapidDetails(
    'mailto:hbs509757@gmail.com',
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
}

// 傳送 push 給指定 user_id 陣列（內部使用）
async function sendPushToUsers(userIds, payload) {
  if (!process.env.VAPID_PUBLIC_KEY) return;
  const { rows } = await db.query(
    'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id=ANY($1)', [userIds]
  );
  const promises = rows.map(sub =>
    webPush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload)
    ).catch(() => {}) // 忽略個別失敗（訂閱可能已過期）
  );
  await Promise.all(promises);
}

// GET /api/push/vapid-public-key
router.get('/vapid-public-key', (req, res) => {
  res.json({ data: process.env.VAPID_PUBLIC_KEY || null, error: null });
});

// POST /api/push/subscribe
router.post('/subscribe', requireAuth, async (req, res) => {
  const { endpoint, keys } = req.body;
  if (!endpoint || !keys) return res.status(400).json({ data: null, error: '格式錯誤' });
  try {
    await db.query(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id, endpoint) DO UPDATE SET p256dh=$3, auth=$4`,
      [req.user.id, endpoint, keys.p256dh, keys.auth]
    );
    res.json({ data: 'ok', error: null });
  } catch (err) {
    console.error('push subscribe error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// DELETE /api/push/unsubscribe
router.delete('/unsubscribe', requireAuth, async (req, res) => {
  const { endpoint } = req.body;
  try {
    await db.query('DELETE FROM push_subscriptions WHERE user_id=$1 AND endpoint=$2', [req.user.id, endpoint]);
    res.json({ data: 'ok', error: null });
  } catch (err) {
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

module.exports = router;
module.exports.sendPushToUsers = sendPushToUsers;
