import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import multer from 'multer';
import { requireUser } from './auth.js';
import { db, storage } from './storage.js';

const maxSize = 25 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: 'utf8',
  limits: { fileSize: maxSize + 1, files: 1, parts: 2 },
});

export const files = Router();
files.use(requireUser);

files.param('id', (req, res, next, id) => {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) {
    return res.status(404).json({ error: 'Файл не знайдено.' });
  }
  next();
});

files.get('/', async (req, res) => {
  const { rows } = await db.query(
    'SELECT id, name, mime_type, size, created_at FROM files WHERE user_id = $1 ORDER BY created_at DESC, id',
    [req.user.id],
  );
  res.json({
    files: rows,
    stats: { count: rows.length, bytes: rows.reduce((total, file) => total + file.size, 0) },
  });
});

files.post('/', upload.single('file'), async (req, res) => {
  const file = req.file;
  if (file?.size > maxSize) return res.status(413).json({ error: 'Файл перевищує 25 МіБ.' });
  if (!file || !file.originalname.trim() || file.originalname.length > 255 || /[\x00-\x1f\x7f]/.test(file.originalname)) {
    return res.status(400).json({ error: 'Виберіть файл з коректною назвою (до 255 символів).' });
  }

  const id = randomUUID();
  const object = { user_id: req.user.id, id };
  await storage.put(object, file.buffer);
  try {
    const { rows } = await db.query(
      `INSERT INTO files (id, user_id, name, mime_type, size) VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, mime_type, size, created_at`,
      [id, req.user.id, file.originalname, file.mimetype, file.size],
    );
    res.status(201).json({ file: rows[0] });
  } catch (error) {
    await storage.remove(object).catch((cleanupError) => {
      console.error('Не вдалося прибрати об’єкт після помилки запису:', cleanupError.message);
    });
    throw error;
  }
});

files.get('/:id/download', async (req, res) => {
  const { rows } = await db.query('SELECT * FROM files WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
  const file = rows[0];
  if (!file) return res.status(404).json({ error: 'Файл не знайдено.' });

  const content = await storage.get(file);
  res.attachment(file.name);
  res.set({ 'Content-Type': 'application/octet-stream', 'Content-Length': String(file.size) });
  await pipeline(content, res);
});

files.delete('/:id', async (req, res) => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'SELECT id, user_id FROM files WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [req.params.id, req.user.id],
    );
    if (!rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Файл не знайдено.' });
    }

    await storage.remove(rows[0]);
    await client.query('DELETE FROM files WHERE id = $1', [rows[0].id]);
    await client.query('COMMIT');
    res.status(204).end();
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
});
