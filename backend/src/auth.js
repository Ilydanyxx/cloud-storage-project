import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Router } from 'express';
import { db } from './storage.js';

const deriveKey = promisify(scrypt);
const sessionDays = 7;
const cookieName = 'cloud_session';
const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.COOKIE_SECURE === 'true',
  path: '/',
};

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function credentials(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  return { email, password };
}

async function startSession(req, res, user) {
  const token = randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + sessionDays * 86400_000);
  await db.query('DELETE FROM sessions WHERE expires_at <= now() OR token_hash = $1', [
    req.cookies[cookieName] ? tokenHash(req.cookies[cookieName]) : null,
  ]);
  await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
    tokenHash(token), user.id, expires,
  ]);
  res.cookie(cookieName, token, { ...cookieOptions, expires });
}

export async function requireUser(req, res, next) {
  const token = req.cookies[cookieName];
  if (token) {
    const { rows } = await db.query(
      `SELECT users.id, users.name, users.email
       FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = $1 AND sessions.expires_at > now()`,
      [tokenHash(token)],
    );
    if (rows[0]) {
      req.user = rows[0];
      return next();
    }
  }
  res.status(401).json({ error: 'Увійдіть до свого облікового запису.' });
}

export const auth = Router();

auth.post('/register', async (req, res) => {
  const { email, password } = credentials(req.body);
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (name.length < 2 || name.length > 80 || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Перевірте ім’я, пошту та пароль (від 8 до 128 символів).' });
  }

  const salt = randomBytes(16).toString('hex');
  const key = await deriveKey(password, salt, 64);
  const { rows } = await db.query(
    `INSERT INTO users (id, name, email, password_hash) VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO NOTHING RETURNING id, name, email`,
    [randomUUID(), name, email, `${salt}:${key.toString('hex')}`],
  );
  const user = rows[0];
  if (!user) return res.status(409).json({ error: 'Ця електронна пошта вже зареєстрована.' });

  await startSession(req, res, user);
  res.status(201).json({ user });
});

auth.post('/login', async (req, res) => {
  const { email, password } = credentials(req.body);
  if (!email || email.length > 254 || !password || password.length > 128) {
    return res.status(401).json({ error: 'Невірна електронна пошта або пароль.' });
  }
  const { rows } = await db.query('SELECT id, name, email, password_hash FROM users WHERE email = $1', [email]);
  const account = rows[0];
  const [salt, expected] = account?.password_hash.split(':') ?? ['0'.repeat(32), '0'.repeat(128)];
  const key = await deriveKey(password, salt, 64);
  if (!timingSafeEqual(key, Buffer.from(expected, 'hex')) || !account) {
    return res.status(401).json({ error: 'Невірна електронна пошта або пароль.' });
  }

  const { id, name, email: address } = account;
  const user = { id, name, email: address };
  await startSession(req, res, user);
  res.json({ user });
});

auth.get('/me', requireUser, (req, res) => res.json({ user: req.user }));

auth.post('/logout', async (req, res) => {
  const token = req.cookies[cookieName];
  if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(token)]);
  res.clearCookie(cookieName, cookieOptions).status(204).end();
});
