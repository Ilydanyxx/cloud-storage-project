import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import multer from 'multer';
import { auth } from './auth.js';
import { files } from './files.js';
import { db, initializeStorage, storage } from './storage.js';

const app = express();
const frontend = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.use(cookieParser());
app.use('/api', (req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  next();
});

app.get('/api/health', async (req, res) => {
  try {
    await Promise.all([db.query('SELECT 1'), storage.check()]);
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});
app.use('/api/auth', auth);
app.use('/api/files', files);
app.use('/api', (req, res) => res.status(404).json({ error: 'Маршрут не знайдено.' }));
app.use(express.static(frontend));

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof multer.MulterError) {
    const tooLarge = error.code === 'LIMIT_FILE_SIZE';
    return res.status(tooLarge ? 413 : 400).json({
      error: tooLarge ? 'Файл перевищує 25 МіБ.' : 'Надішліть один файл.',
    });
  }
  if (error.status === 400 || error.status === 413) {
    return res.status(error.status).json({ error: 'Некоректний запит.' });
  }
  console.error(error);
  res.status(500).json({ error: 'Сталася помилка сервера. Спробуйте ще раз.' });
});

await initializeStorage();
const port = Number(process.env.PORT || 8080);
app.listen(port, '0.0.0.0', () => console.log(`Сховище працює на порту ${port}`));
