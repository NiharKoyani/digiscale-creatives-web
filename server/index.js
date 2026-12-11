import dotenv from 'dotenv';
import express from 'express';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
dotenv.config({ path: path.join(root, '.env') });
const uploadDir = path.join(here, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(path.join(here, 'tmp'), { recursive: true });
const db = new Database(path.join(here, 'digiscale.sqlite'));
db.pragma('journal_mode = WAL');
db.exec(`CREATE TABLE IF NOT EXISTS admins (email TEXT PRIMARY KEY, password_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS certificates (id TEXT PRIMARY KEY, type TEXT NOT NULL, initials TEXT NOT NULL, full_name TEXT NOT NULL, position TEXT NOT NULL, grade TEXT, start_date TEXT NOT NULL, end_date TEXT NOT NULL, issue_date TEXT NOT NULL, description TEXT, photo_path TEXT, pdf_path TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'valid', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
  const existing = db.prepare('SELECT email FROM admins WHERE email = ?').get(process.env.ADMIN_EMAIL);
  if (!existing) db.prepare('INSERT INTO admins(email,password_hash) VALUES(?,?)').run(process.env.ADMIN_EMAIL, bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12));
}
const app = express();
const jwtSecret = process.env.JWT_SECRET;
app.use(express.json());
app.use('/uploads', express.static(uploadDir, { fallthrough: false }));
const upload = multer({ dest: path.join(here, 'tmp'), limits: { fileSize: 12 * 1024 * 1024 }, fileFilter(_req, file, done) {
  const photo = file.fieldname === 'photo' && file.mimetype.startsWith('image/');
  const pdf = file.fieldname === 'certificate' && file.mimetype === 'application/pdf';
  done(photo || pdf ? null : new Error('Upload a valid image and a PDF certificate.'), photo || pdf);
} });
function auth(req, res, next) { try { if (!jwtSecret) return res.status(503).json({ error: 'Admin authentication is not configured.' }); const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, ''); req.admin = jwt.verify(token, jwtSecret); next(); } catch { res.status(401).json({ error: 'Please sign in again.' }); } }
function publicRecord(row) { return { id: row.id, type: row.type, fullName: row.full_name, position: row.position, grade: row.grade, startDate: row.start_date, endDate: row.end_date, issueDate: row.issue_date, description: row.description, status: row.status, photoUrl: row.photo_path ? `/uploads/${encodeURIComponent(path.basename(row.photo_path))}` : null, certificateUrl: row.pdf_path ? `/uploads/${encodeURIComponent(path.basename(row.pdf_path))}` : null }; }
app.post('/api/admin/login', (req, res) => { if (!jwtSecret) return res.status(503).json({ error: 'Set JWT_SECRET in .env before using admin.' }); const { email, password } = req.body || {}; const admin = db.prepare('SELECT * FROM admins WHERE email = ?').get(email); if (!admin || !bcrypt.compareSync(password || '', admin.password_hash)) return res.status(401).json({ error: 'Email or password is incorrect.' }); res.json({ token: jwt.sign({ email: admin.email }, jwtSecret, { expiresIn: '8h' }) }); });
app.get('/api/certificates/:id', (req, res) => { const row = db.prepare('SELECT * FROM certificates WHERE id = ?').get(req.params.id.toUpperCase()); if (!row) return res.status(404).json({ error: 'No certificate was found with this ID.' }); res.json(publicRecord(row)); });
app.get('/api/admin/certificates', auth, (_req, res) => { res.json(db.prepare('SELECT * FROM certificates ORDER BY created_at DESC').all().map(publicRecord)); });
app.post('/api/admin/certificates', auth, upload.fields([{ name: 'photo', maxCount: 1 }, { name: 'certificate', maxCount: 1 }]), (req, res) => {
  const body = req.body; const photo = req.files?.photo?.[0]; const pdf = req.files?.certificate?.[0];
  if (!['intern', 'employee'].includes(body.type) || !body.firstName?.trim() || !body.lastName?.trim() || !body.position?.trim() || !body.startDate || !body.endDate || !body.issueDate || !pdf) return res.status(400).json({ error: 'Complete required fields and attach a PDF certificate.' });
  const initials = `${body.firstName.trim()[0]}${body.lastName.trim()[0]}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/gi, '').toUpperCase();
  const ddmmyyyy = body.issueDate.split('-').reverse().join('');
  const prefix = `DS${body.type === 'intern' ? 'INT' : 'EMP'}-${initials}-${ddmmyyyy}-`;
  let id;
  const createRecord = db.transaction(() => { const rows = db.prepare('SELECT id FROM certificates WHERE id LIKE ?').all(`${prefix}%`); const serial = rows.reduce((max, row) => Math.max(max, Number(row.id.slice(prefix.length)) || 0), 0) + 1; id = `${prefix}${String(serial).padStart(4, '0')}`; const photoName = photo ? `${id}${path.extname(photo.originalname).toLowerCase()}` : null; const pdfName = `${id}.pdf`; if (photo) fs.renameSync(photo.path, path.join(uploadDir, photoName)); fs.renameSync(pdf.path, path.join(uploadDir, pdfName)); db.prepare(`INSERT INTO certificates(id,type,initials,full_name,position,grade,start_date,end_date,issue_date,description,photo_path,pdf_path) VALUES(@id,@type,@initials,@full_name,@position,@grade,@start_date,@end_date,@issue_date,@description,@photo_path,@pdf_path)`).run({ id, type: body.type, initials, full_name: `${body.firstName.trim()} ${body.lastName.trim()}`, position: body.position.trim(), grade: body.grade?.trim() || null, start_date: body.startDate, end_date: body.endDate, issue_date: body.issueDate, description: body.description?.trim() || null, photo_path: photoName, pdf_path: pdfName }); });
  try { createRecord(); res.status(201).json({ id }); } catch (error) { if (photo && fs.existsSync(photo.path)) fs.unlinkSync(photo.path); res.status(500).json({ error: error.message || 'Could not save the certificate.' }); }
});
app.patch('/api/admin/certificates/:id', auth, (req, res) => { const status = req.body?.status; if (!['valid', 'revoked'].includes(status)) return res.status(400).json({ error: 'Status must be valid or revoked.' }); const result = db.prepare('UPDATE certificates SET status=? WHERE id=?').run(status, req.params.id.toUpperCase()); if (!result.changes) return res.status(404).json({ error: 'Certificate not found.' }); res.json({ ok: true }); });
app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));
const dist = path.join(root, 'dist'); if (fs.existsSync(dist)) { app.use(express.static(dist)); app.use((_req, res) => res.sendFile(path.join(dist, 'index.html'))); }
app.use((error, _req, res, _next) => res.status(400).json({ error: error.message || 'Request failed.' }));
const port = Number(process.env.PORT) || 4173; app.listen(port, () => console.log(`DigiScale running on http://localhost:${port}`));
