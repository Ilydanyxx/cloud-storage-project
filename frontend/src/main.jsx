import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Check, Cloud, Download, File, FileArchive, FileImage, FileText, FolderOpen,
  HardDrive, Layers, LogOut, Plus, ShieldCheck, Trash2, UploadCloud, X,
} from 'lucide-react';
import { api, postJson } from './api.js';
import './styles.css';

const number = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium' });
const maxSize = 25 * 1024 * 1024;
const emptyFiles = { files: [], stats: { count: 0, bytes: 0 } };

function formatSize(bytes) {
  const units = ['Б', 'КіБ', 'МіБ', 'ГіБ', 'ТіБ'];
  let unit = 0;
  while (bytes >= 1024 && unit < units.length - 1) {
    bytes /= 1024;
    unit++;
  }
  return `${number.format(bytes)} ${units[unit]}`;
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand-icon"><Cloud size={23} strokeWidth={2.2} /></span>
      <span>Сховище<small>Хмарний диск</small></span>
    </div>
  );
}

function AuthScreen({ onLogin }) {
  const [register, setRegister] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      const { user } = await api(register ? '/auth/register' : '/auth/login', postJson(fields));
      onLogin(user);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-form-area">
        <Brand />
        <form className="auth-form" onSubmit={submit}>
          <div className="symbol"><ShieldCheck size={24} /></div>
          <h1>{register ? 'Створіть обліковий запис' : 'З поверненням!'}</h1>
          <p>{register ? 'Зареєструйтеся, щоб зберігати свої файли.' : 'Увійдіть, щоб отримати доступ до своїх файлів.'}</p>
          {register && <label>Ім’я<input name="name" autoComplete="name" minLength={2} maxLength={80} required placeholder="Ваше ім’я" /></label>}
          <label>Електронна пошта<input name="email" type="email" autoComplete="email" maxLength={254} required placeholder="name@example.com" /></label>
          <label>Пароль<input key={String(register)} name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={register ? 8 : 1} maxLength={128} required placeholder={register ? 'Щонайменше 8 символів' : 'Введіть пароль'} /></label>
          {error && <p className="notice error" role="alert">{error}</p>}
          <button className="button primary justify-center" disabled={busy}>
            {busy ? 'Зачекайте…' : register ? 'Зареєструватися' : 'Увійти'}
          </button>
          <div className="auth-switch">
            {register ? 'Уже маєте обліковий запис?' : 'Ще не маєте облікового запису?'}{' '}
            <button type="button" disabled={busy} onClick={() => { setRegister(!register); setError(''); }}>
              {register ? 'Увійти' : 'Зареєструватися'}
            </button>
          </div>
        </form>
      </section>
      <aside className="auth-visual">
        <div className="auth-art" aria-hidden="true">
          <div className="orbit inner" /><div className="orbit outer" />
          <span className="float-icon float-file"><FileText size={25} /></span>
          <span className="float-icon float-shield"><ShieldCheck size={25} /></span>
          <span className="art-cloud"><Cloud size={86} strokeWidth={1.4} /></span>
        </div>
        <h2>Ваші файли<br />в одному місці</h2>
        <p>Завантажуйте, зберігайте та керуйте документами у власному хмарному просторі.</p>
      </aside>
    </main>
  );
}

function FileBadge({ file }) {
  const extension = file.name.includes('.') ? file.name.split('.').at(-1).toLowerCase() : '';
  if (file.mime_type.startsWith('image/') || ['jpg', 'png', 'svg', 'webp'].includes(extension)) {
    return <span className="file-icon image-icon"><FileImage size={20} /></span>;
  }
  if (['zip', 'gz', '7z', 'rar'].includes(extension)) {
    return <span className="file-icon archive-icon"><FileArchive size={20} /></span>;
  }
  if (['pdf', 'doc', 'docx', 'txt', 'md'].includes(extension)) {
    return <span className="file-icon document-icon"><FileText size={20} /></span>;
  }
  return <span className="file-icon"><File size={20} /></span>;
}

function DeleteDialog({ file, deleting, onCancel, onDelete }) {
  const dialog = useRef(null);
  useEffect(() => {
    if (file && !dialog.current.open) dialog.current.showModal();
    if (!file && dialog.current.open) dialog.current.close();
  }, [file]);

  return (
    <dialog ref={dialog} onCancel={(event) => { event.preventDefault(); if (!deleting) onCancel(); }}>
      <div className="symbol danger-symbol"><Trash2 size={22} /></div>
      <h2>Видалити файл?</h2>
      <p>Файл «{file?.name}» буде видалено зі сховища. Відновити його буде неможливо.</p>
      <div className="flex flex-wrap justify-end gap-3">
        <button className="button neutral" onClick={onCancel} disabled={deleting} autoFocus>Скасувати</button>
        <button className="button danger" onClick={onDelete} disabled={deleting}>
          {deleting ? 'Видаляємо…' : 'Видалити'}
        </button>
      </div>
    </dialog>
  );
}

function Dashboard({ user, onLogout }) {
  const [data, setData] = useState(emptyFiles);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState(null);
  const uploadInput = useRef(null);
  const listSection = useRef(null);

  async function refresh() {
    setListError('');
    setLoading(true);
    try {
      setData(await api('/files'));
    } catch (error) {
      if (error.status === 401) onLogout();
      else setListError(error.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  async function uploadFile(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > maxSize) {
      setMessage('');
      setError('Файл перевищує 25 МіБ.');
      return;
    }
    const form = new FormData();
    form.append('file', file);
    await mutate('upload', () => api('/files', { method: 'POST', body: form }), 'Файл додано до сховища.');
  }

  async function mutate(action, request, success) {
    setBusy(action);
    setError('');
    setMessage('');
    try {
      await request();
      if (action === 'logout') return onLogout();
      if (action === 'delete') setSelected(null);
      setMessage(success);
      await refresh();
    } catch (error) {
      if (action === 'delete') setSelected(null);
      if (error.status === 401) onLogout();
      else setError(error.message);
    } finally {
      setBusy('');
    }
  }

  const sharedDisabled = Boolean(busy) || loading;
  const initials = user.name.split(/\s+/).slice(0, 2).map((part) => [...part][0]).join('').toLocaleUpperCase('uk');

  return (
    <div className="workspace">
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Робочий простір">
          <span className="nav-heading">Робочий простір</span>
          <button className="nav-item" aria-current="page" onClick={() => listSection.current?.scrollIntoView({ behavior: 'smooth' })}>
            <FolderOpen size={19} /> Мої файли
          </button>
        </nav>
        <div className="account">
          <div className="account-main">
            <span className="avatar">{initials}</span>
            <div className="account-text"><strong>{user.name}</strong><small>{user.email}</small></div>
          </div>
          <button className="logout" disabled={Boolean(busy)} onClick={() => mutate('logout', () => api('/auth/logout', { method: 'POST' }))}>
            <LogOut size={17} /> Вийти
          </button>
        </div>
      </aside>

      <main className="content">
        <header className="hero">
          <div className="hero-information">
            <div className="hero-label"><Cloud size={16} /> Особисте сховище</div>
            <h1>Мої файли</h1>
            <p>Завантажуйте документи та керуйте своїм хмарним простором.</p>
          </div>
          <div className="hero-art" aria-hidden="true">
            <span className="hero-orbit" /><span className="hero-orbit second" />
            <span className="hero-cloud"><Cloud size={55} strokeWidth={1.5} /></span>
            <span className="hero-mini"><Layers size={22} /></span>
          </div>
          <input type="file" ref={uploadInput} onChange={uploadFile} hidden />
          <button className="button primary hero-button" disabled={sharedDisabled} onClick={() => uploadInput.current.click()}>
            <Plus size={19} /> {busy === 'upload' ? 'Завантажуємо…' : 'Завантажити файл'}
          </button>
        </header>

        <div className="stats" aria-label="Статистика сховища">
          <article className="stat">
            <span className="symbol"><HardDrive size={23} /></span>
            <div><p>Зайнято місця</p><strong>{loading && !data.stats.count ? '…' : listError && !data.stats.count ? '—' : formatSize(data.stats.bytes)}</strong></div>
          </article>
          <article className="stat">
            <span className="symbol green"><Layers size={23} /></span>
            <div><p>Файлів у сховищі</p><strong>{loading && !data.stats.count ? '…' : listError && !data.stats.count ? '—' : number.format(data.stats.count)}</strong></div>
          </article>
        </div>

        <section className="files" ref={listSection} aria-labelledby="file-heading">
          <header className="file-heading">
            <div><h2 id="file-heading">Усі файли</h2><p>До 25 МіБ на один файл</p></div>
          </header>
          {listError && <div className="notice error" role="alert">{listError}<button onClick={refresh}>Повторити</button></div>}
          {error && <div className="notice error" role="alert">{error}<button onClick={() => setError('')} aria-label="Закрити повідомлення"><X size={17} /></button></div>}
          {message && <div className="notice success" role="status"><Check size={17} />{message}<button onClick={() => setMessage('')} aria-label="Закрити повідомлення"><X size={17} /></button></div>}
          {data.files.length > 0 ? (
            <table>
              <thead><tr><th scope="col">Назва</th><th scope="col">Розмір</th><th scope="col">Додано</th><th scope="col">Дії</th></tr></thead>
              <tbody>
                {data.files.map((file) => (
                  <tr key={file.id}>
                    <th scope="row"><div className="file-name"><FileBadge file={file} /><span title={file.name}>{file.name}</span></div></th>
                    <td>{formatSize(file.size)}</td>
                    <td>{date.format(new Date(file.created_at))}</td>
                    <td>
                      <div className="file-actions">
                        <a className="icon-button" href={`/api/files/${file.id}/download`} download title="Скачати" aria-label={`Скачати ${file.name}`}><Download size={18} /></a>
                        <button className="icon-button remove" title="Видалити" aria-label={`Видалити ${file.name}`} disabled={sharedDisabled} onClick={() => setSelected(file)}><Trash2 size={17} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="empty">
              <span className="symbol"><UploadCloud size={26} /></span>
              <h3>{loading ? 'Завантажуємо список…' : listError ? 'Не вдалося отримати файли' : 'У сховищі поки немає файлів'}</h3>
              {!loading && !listError && <p>Додайте перший файл за допомогою кнопки «Завантажити файл».</p>}
            </div>
          )}
        </section>
      </main>

      <DeleteDialog file={selected} deleting={busy === 'delete'} onCancel={() => setSelected(null)}
        onDelete={() => mutate('delete', () => api(`/files/${selected.id}`, { method: 'DELETE' }), 'Файл видалено зі сховища.')} />
    </div>
  );
}

function App() {
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState('');

  async function restoreSession() {
    setError('');
    try {
      setUser((await api('/auth/me')).user);
    } catch (error) {
      if (error.status === 401) setUser(null);
      else setError('Не вдалося з’єднатися із сервером.');
    }
  }

  useEffect(() => { restoreSession(); }, []);

  if (user === undefined) {
    return <main className="startup"><Brand />{error
      ? <><p role="alert">{error}</p><button className="button primary" onClick={restoreSession}>Спробувати ще раз</button></>
      : <p role="status">Завантажуємо сховище…</p>}</main>;
  }
  return user ? <Dashboard user={user} onLogout={() => setUser(null)} /> : <AuthScreen onLogin={setUser} />;
}

createRoot(document.getElementById('root')).render(<App />);
