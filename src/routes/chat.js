const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// 取得我加入的所有群組（含最後一則訊息和未讀數）
router.get('/rooms', requireAuth, async (req, res) => {
  try {
    const { rows: rooms } = await db.query(`
      SELECT cr.id, cr.name, cr.is_company, cr.drive_url,
        u.name AS created_by_name,
        (SELECT text FROM chat_messages cm WHERE cm.room_id=cr.id ORDER BY cm.created_at DESC LIMIT 1) AS last_text,
        (SELECT created_at FROM chat_messages cm WHERE cm.room_id=cr.id ORDER BY cm.created_at DESC LIMIT 1) AS last_at,
        (SELECT COUNT(*) FROM chat_messages cm WHERE cm.room_id=cr.id AND cm.is_sys=false) AS total_msg,
        COALESCE((SELECT rr.msg_count FROM room_reads rr WHERE rr.room_id=cr.id AND rr.user_id=$1), 0) AS read_count
      FROM chat_rooms cr
      JOIN room_members rm ON rm.room_id=cr.id AND rm.user_id=$1
      LEFT JOIN users u ON u.id=cr.created_by
      ORDER BY last_at DESC NULLS LAST
    `, [req.user.id]);

    const data = await Promise.all(rooms.map(async r => {
      const { rows: members } = await db.query(`
        SELECT u.id, u.name FROM room_members rm
        JOIN users u ON u.id=rm.user_id WHERE rm.room_id=$1
      `, [r.id]);
      return {
        id: r.id, name: r.name, isCompany: r.is_company, driveUrl: r.drive_url || '',
        createdBy: r.created_by_name || '', members: members.map(m => m.name),
        lastText: r.last_text || '', lastAt: r.last_at,
        unread: Math.max(0, Number(r.total_msg) - Number(r.read_count)),
      };
    }));
    res.json({ data, error: null });
  } catch (err) {
    console.error('chat rooms GET error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// 建立新群組
router.post('/rooms', requireAuth, async (req, res) => {
  const { name, isCompany, memberNames, driveUrl } = req.body;
  if (!name) return res.status(400).json({ data: null, error: '請填寫群組名稱' });
  try {
    const { rows } = await db.query(
      'INSERT INTO chat_rooms (name, is_company, drive_url, created_by) VALUES ($1,$2,$3,$4) RETURNING id',
      [name, !!isCompany, driveUrl || null, req.user.id]
    );
    const roomId = rows[0].id;
    // 加入建立者
    await db.query('INSERT INTO room_members (room_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [roomId, req.user.id]);
    // 加入其他成員（依名字找 user_id）
    if (memberNames && memberNames.length) {
      const { rows: users } = await db.query('SELECT id FROM users WHERE name=ANY($1)', [memberNames]);
      for (const u of users) {
        await db.query('INSERT INTO room_members (room_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [roomId, u.id]);
      }
    }
    // 系統訊息
    await db.query(
      'INSERT INTO chat_messages (room_id, sender_id, is_sys, text) VALUES ($1,NULL,true,$2)',
      [roomId, req.user.name + ' 建立了群組']
    );
    res.status(201).json({ data: { id: roomId, name }, error: null });
  } catch (err) {
    console.error('chat rooms POST error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// 更新群組（driveUrl/名稱）
router.put('/rooms/:id', requireAuth, async (req, res) => {
  const { name, driveUrl } = req.body;
  try {
    await db.query(
      'UPDATE chat_rooms SET name=COALESCE($1,name), drive_url=COALESCE($2,drive_url) WHERE id=$3',
      [name || null, driveUrl !== undefined ? (driveUrl || null) : null, req.params.id]
    );
    res.json({ data: 'ok', error: null });
  } catch (err) {
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// 加入成員
router.post('/rooms/:id/members', requireAuth, async (req, res) => {
  const { userName } = req.body;
  try {
    const { rows } = await db.query('SELECT id FROM users WHERE name=$1', [userName]);
    if (!rows[0]) return res.status(404).json({ data: null, error: '找不到此使用者' });
    await db.query('INSERT INTO room_members (room_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [req.params.id, rows[0].id]);
    res.json({ data: 'ok', error: null });
  } catch (err) {
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// 移除成員（或自己退出）
router.delete('/rooms/:id/members/:userId', requireAuth, async (req, res) => {
  try {
    await db.query('DELETE FROM room_members WHERE room_id=$1 AND user_id=$2', [req.params.id, req.params.userId]);
    res.json({ data: 'ok', error: null });
  } catch (err) {
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// 刪除群組（主管）
router.delete('/rooms/:id', requireAuth, async (req, res) => {
  try {
    await db.query('DELETE FROM chat_rooms WHERE id=$1', [req.params.id]);
    res.json({ data: 'deleted', error: null });
  } catch (err) {
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// 取得訊息（分頁，before 是 ISO 時間）
router.get('/rooms/:id/messages', requireAuth, async (req, res) => {
  const limit = Math.min(100, parseInt(req.query.limit) || 50);
  const before = req.query.before;
  const after = req.query.after;
  try {
    // 確認成員資格
    const { rows: mem } = await db.query('SELECT 1 FROM room_members WHERE room_id=$1 AND user_id=$2', [req.params.id, req.user.id]);
    if (!mem.length) return res.status(403).json({ data: null, error: '你不在這個群組' });

    let q = `
      SELECT cm.id, cm.msg_type, cm.text, cm.img_data, cm.file_name, cm.file_url,
        cm.reply_to, cm.is_recalled, cm.is_sys, cm.created_at,
        u.name AS sender_name
      FROM chat_messages cm LEFT JOIN users u ON u.id=cm.sender_id
      WHERE cm.room_id=$1
    `;
    const params = [req.params.id];
    if (before) { params.push(before); q += ` AND cm.created_at < $${params.length}`; }
    if (after) { params.push(after); q += ` AND cm.created_at > $${params.length}`; }
    q += after
      ? ` ORDER BY cm.created_at ASC LIMIT $${params.length + 1}`
      : ` ORDER BY cm.created_at DESC LIMIT $${params.length + 1}`;
    params.push(limit);

    const { rows } = await db.query(q, params);
    const ordered = after ? rows : rows.reverse();
    res.json({
      data: ordered.map(m => ({
        id: m.id, type: m.msg_type, text: m.text || '',
        img: m.img_data || null, file: m.file_name ? { name: m.file_name, url: m.file_url } : null,
        replyTo: m.reply_to || null, recalled: !!m.is_recalled, sys: !!m.is_sys,
        who: m.sender_name || '', t: new Date(m.created_at).getTime(),
      })),
      error: null,
    });
  } catch (err) {
    console.error('chat messages GET error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// 送出訊息
router.post('/rooms/:id/messages', requireAuth, async (req, res) => {
  const { text, imgData, fileName, fileUrl, replyTo, isSys } = req.body;
  if (!text && !imgData && !fileName) return res.status(400).json({ data: null, error: '訊息不能空白' });
  try {
    const { rows: mem } = await db.query('SELECT 1 FROM room_members WHERE room_id=$1 AND user_id=$2', [req.params.id, req.user.id]);
    if (!mem.length) return res.status(403).json({ data: null, error: '你不在這個群組' });

    let msgType = 'text';
    if (imgData) msgType = 'image';
    else if (fileName) msgType = 'file';

    const { rows } = await db.query(
      `INSERT INTO chat_messages (room_id, sender_id, msg_type, text, img_data, file_name, file_url, reply_to, is_sys)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, created_at`,
      [req.params.id, isSys ? null : req.user.id, msgType,
       text || null, imgData || null, fileName || null, fileUrl || null,
       replyTo || null, !!isSys]
    );
    const msgId = rows[0].id;

    // 送 Web Push 給所有群組成員（排除發送者）
    if (!isSys) {
      try {
        const { sendPushToUsers } = require('./push');
        const { rows: roomInfo } = await db.query('SELECT name FROM chat_rooms WHERE id=$1', [req.params.id]);
        const roomName = roomInfo[0] ? roomInfo[0].name : '專案討論';
        const { rows: allMem } = await db.query(
          'SELECT user_id FROM room_members WHERE room_id=$1 AND user_id<>$2',
          [req.params.id, req.user.id]
        );
        const allUids = allMem.map(m => m.user_id);
        if (allUids.length) {
          const isImg = !!imgData, isFile = !!fileName;
          const body = text ? text.slice(0, 80) : (isImg ? '📷 傳送了圖片' : (isFile ? '📎 傳送了檔案' : ''));
          await sendPushToUsers(allUids, {
            title: req.user.name + '（' + roomName + '）',
            body,
            tag: 'chat-room-' + req.params.id,
          }).catch(() => {});
        }
      } catch (e) {}
    }

    res.status(201).json({ data: { id: msgId, t: new Date(rows[0].created_at).getTime() }, error: null });
  } catch (err) {
    console.error('chat messages POST error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// 編輯/收回訊息
router.put('/messages/:id', requireAuth, async (req, res) => {
  const { text, recall } = req.body;
  try {
    if (recall) {
      await db.query('UPDATE chat_messages SET is_recalled=true WHERE id=$1 AND sender_id=$2', [req.params.id, req.user.id]);
    } else if (text) {
      await db.query('UPDATE chat_messages SET text=$1 WHERE id=$2 AND sender_id=$3', [text, req.params.id, req.user.id]);
    }
    res.json({ data: 'ok', error: null });
  } catch (err) {
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// 標記已讀
router.post('/rooms/:id/read', requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query('SELECT COUNT(*) AS c FROM chat_messages WHERE room_id=$1 AND is_sys=false', [req.params.id]);
    await db.query(
      `INSERT INTO room_reads (room_id, user_id, msg_count, read_at) VALUES ($1,$2,$3,NOW())
       ON CONFLICT (room_id, user_id) DO UPDATE SET msg_count=$3, read_at=NOW()`,
      [req.params.id, req.user.id, Number(rows[0].c)]
    );
    res.json({ data: 'ok', error: null });
  } catch (err) {
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

module.exports = router;
