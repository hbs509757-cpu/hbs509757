const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// ===== PROJECTS =====

router.get('/projects', requireAuth, async (req, res) => {
  try {
    const { rows: projs } = await db.query('SELECT * FROM projects ORDER BY created_at DESC');
    const { rows: links } = await db.query('SELECT * FROM project_links ORDER BY id');
    const data = projs.map(p => ({
      id: p.id,
      name: p.name,
      owner: p.owner || '',
      designer: p.designer || '',
      status: p.status,
      plan: p.plan || '',
      links: links.filter(l => l.project_id === p.id).map(l => ({ id: l.id, title: l.title || l.url, url: l.url })),
    }));
    res.json({ data, error: null });
  } catch (err) {
    console.error('projects GET error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

router.post('/projects', requireAuth, async (req, res) => {
  const { name, owner, designer, status, plan } = req.body;
  if (!name) return res.status(400).json({ data: null, error: '請輸入專案名稱' });
  try {
    const { rows } = await db.query(
      `INSERT INTO projects (name, owner, designer, status, plan)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [name, owner || null, designer || null, status || '進行中', plan || null]
    );
    res.status(201).json({ data: { ...rows[0], links: [] }, error: null });
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ data: null, error: '已有同名的進行中專案' });
    console.error('projects POST error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

router.put('/projects/:id', requireAuth, async (req, res) => {
  const { name, owner, designer, status, plan } = req.body;
  try {
    await db.query(
      `UPDATE projects SET
       name=COALESCE($1,name), owner=COALESCE($2,owner), designer=COALESCE($3,designer),
       status=COALESCE($4,status), plan=COALESCE($5,plan)
       WHERE id=$6`,
      [name||null, owner||null, designer||null, status||null, plan||null, req.params.id]
    );
    const { rows } = await db.query('SELECT * FROM projects WHERE id=$1', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ data: null, error: '找不到此專案' });
    const { rows: links } = await db.query('SELECT * FROM project_links WHERE project_id=$1 ORDER BY id', [req.params.id]);
    res.json({
      data: { ...rows[0], links: links.map(l => ({ id: l.id, title: l.title || l.url, url: l.url })) },
      error: null,
    });
  } catch (err) {
    console.error('projects PUT error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

router.delete('/projects/:id', requireAuth, async (req, res) => {
  try {
    const { rowCount } = await db.query('DELETE FROM projects WHERE id=$1', [req.params.id]);
    if (!rowCount) return res.status(404).json({ data: null, error: '找不到此專案' });
    res.json({ data: 'deleted', error: null });
  } catch (err) {
    console.error('projects DELETE error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

router.post('/projects/:id/links', requireAuth, async (req, res) => {
  const { title, url } = req.body;
  if (!url) return res.status(400).json({ data: null, error: '請輸入網址' });
  try {
    const { rows } = await db.query(
      'INSERT INTO project_links (project_id, title, url) VALUES ($1, $2, $3) RETURNING *',
      [req.params.id, title || url, url]
    );
    res.status(201).json({ data: { id: rows[0].id, title: rows[0].title || rows[0].url, url: rows[0].url }, error: null });
  } catch (err) {
    console.error('links POST error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

router.delete('/links/:id', requireAuth, async (req, res) => {
  try {
    await db.query('DELETE FROM project_links WHERE id=$1', [req.params.id]);
    res.json({ data: 'deleted', error: null });
  } catch (err) {
    console.error('links DELETE error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// ===== MEETINGS =====

router.get('/meetings', requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM meetings ORDER BY date DESC');
    res.json({
      data: rows.map(m => ({ ...m, date: m.date.toISOString().slice(0, 10) })),
      error: null,
    });
  } catch (err) {
    console.error('meetings GET error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

router.post('/meetings', requireAuth, async (req, res) => {
  const { date, time, place, topic, attendees } = req.body;
  if (!date) return res.status(400).json({ data: null, error: '請輸入會議日期' });
  try {
    const { rows } = await db.query(
      `INSERT INTO meetings (date, time, place, topic, attendees)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [date, time||'09:30', place||'辦公室', topic||'各專案執行進度及規劃', JSON.stringify(attendees||[])]
    );
    res.status(201).json({ data: { ...rows[0], date: rows[0].date.toISOString().slice(0, 10) }, error: null });
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ data: null, error: '該日期的會議已存在' });
    console.error('meetings POST error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

router.put('/meetings/:id', requireAuth, async (req, res) => {
  const { time, place, topic, attendees, held, cancelReason } = req.body;
  try {
    await db.query(
      `UPDATE meetings SET
       time=COALESCE($1,time), place=COALESCE($2,place), topic=COALESCE($3,topic),
       attendees=COALESCE($4::jsonb,attendees),
       held=COALESCE($5,held),
       cancel_reason=COALESCE($6,cancel_reason)
       WHERE id=$7`,
      [
        time||null, place||null, topic||null,
        attendees != null ? JSON.stringify(attendees) : null,
        held != null ? held : null,
        cancelReason||null,
        req.params.id,
      ]
    );
    const { rows } = await db.query('SELECT * FROM meetings WHERE id=$1', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ data: null, error: '找不到此會議' });
    res.json({ data: { ...rows[0], date: rows[0].date.toISOString().slice(0, 10) }, error: null });
  } catch (err) {
    console.error('meetings PUT error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// GET /api/mtg/notes — 所有 meeting_notes (groupBy meetingId → projectId → content)
router.get('/notes', requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query('SELECT meeting_id, project_id, content FROM meeting_notes');
    const notes = {};
    rows.forEach(r => {
      if (!notes[r.meeting_id]) notes[r.meeting_id] = {};
      notes[r.meeting_id][r.project_id] = r.content;
    });
    res.json({ data: notes, error: null });
  } catch (err) {
    console.error('notes GET error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// PUT /api/mtg/meetings/:meetingId/notes/:projectId
router.put('/meetings/:meetingId/notes/:projectId', requireAuth, async (req, res) => {
  const { content } = req.body;
  if (content == null) return res.status(400).json({ data: null, error: '請提供 content' });
  try {
    await db.query(
      `INSERT INTO meeting_notes (meeting_id, project_id, content, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (meeting_id, project_id) DO UPDATE SET content=$3, updated_at=NOW()`,
      [req.params.meetingId, req.params.projectId, content]
    );
    res.json({ data: 'ok', error: null });
  } catch (err) {
    console.error('notes PUT error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

// ===== TODOS =====

router.get('/todos', requireAuth, async (req, res) => {
  try {
    let q = 'SELECT * FROM todos', params = [];
    if (req.query.projectId) { params.push(req.query.projectId); q += ' WHERE project_id=$1'; }
    q += ' ORDER BY created_at ASC';
    const { rows } = await db.query(q, params);
    res.json({ data: rows, error: null });
  } catch (err) {
    console.error('todos GET error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

router.post('/todos', requireAuth, async (req, res) => {
  const { projectId, assignee, text, since } = req.body;
  if (!projectId || !text) return res.status(400).json({ data: null, error: '請填寫待辦事項' });
  try {
    const { rows } = await db.query(
      'INSERT INTO todos (project_id, assignee, text, since) VALUES ($1, $2, $3, $4) RETURNING *',
      [projectId, assignee || '', text, since || null]
    );
    res.status(201).json({ data: rows[0], error: null });
  } catch (err) {
    console.error('todos POST error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

router.put('/todos/:id', requireAuth, async (req, res) => {
  const { assignee, text, done, doneInMeetingId } = req.body;
  try {
    await db.query(
      `UPDATE todos SET
       assignee=COALESCE($1,assignee), text=COALESCE($2,text),
       done=COALESCE($3,done),
       done_in_meeting_id=CASE WHEN $4::boolean IS NULL THEN done_in_meeting_id ELSE $5 END
       WHERE id=$6`,
      [
        assignee||null, text||null, done != null ? done : null,
        doneInMeetingId !== undefined ? true : null,
        doneInMeetingId||null,
        req.params.id,
      ]
    );
    const { rows } = await db.query('SELECT * FROM todos WHERE id=$1', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ data: null, error: '找不到此待辦' });
    res.json({ data: rows[0], error: null });
  } catch (err) {
    console.error('todos PUT error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

router.delete('/todos/:id', requireAuth, async (req, res) => {
  try {
    await db.query('DELETE FROM todos WHERE id=$1', [req.params.id]);
    res.json({ data: 'deleted', error: null });
  } catch (err) {
    console.error('todos DELETE error', err);
    res.status(500).json({ data: null, error: '伺服器錯誤' });
  }
});

module.exports = router;
