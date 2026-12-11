const encoder = new TextEncoder();

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }
  });
}

function base64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function constantTimeEqual(left, right) {
  if (left.byteLength !== right.byteLength) return false;
  let difference = 0;
  for (let index = 0; index < left.byteLength; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

async function signToken(payload, secret) {
  const header = base64Url(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = base64Url(encoder.encode(JSON.stringify(payload)));
  const data = `${header}.${body}`;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
  return `${data}.${base64Url(new Uint8Array(signature))}`;
}

async function verifyToken(token, secret) {
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const data = `${parts[0]}.${parts[1]}`;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('HMAC', key, decodeBase64Url(parts[2]), encoder.encode(data));
  if (!valid) return false;
  const payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
  return payload.exp > Math.floor(Date.now() / 1000) ? payload : false;
}

async function requireAdmin(request, env) {
  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token || !env.JWT_SECRET) return false;
  try { return await verifyToken(token, env.JWT_SECRET); } catch { return false; }
}

function publicRecord(row) {
  return {
    id: row.id,
    type: row.type,
    fullName: row.full_name,
    position: row.position,
    grade: row.grade,
    startDate: row.start_date,
    endDate: row.end_date,
    issueDate: row.issue_date,
    description: row.description,
    status: row.status,
    photoUrl: row.photo_key ? `/api/files/${encodeURIComponent(row.photo_key)}` : null,
    certificateUrl: row.pdf_key ? `/api/files/${encodeURIComponent(row.pdf_key)}` : null
  };
}

function initials(firstName, lastName) {
  const first = [...firstName.normalize('NFD').replace(/[\u0300-\u036f]/g, '')].find((character) => /[a-z]/i.test(character)) || '';
  const last = [...lastName.normalize('NFD').replace(/[\u0300-\u036f]/g, '')].find((character) => /[a-z]/i.test(character)) || '';
  return `${first}${last}`.toUpperCase();
}

function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

async function login(request, env) {
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD || !env.JWT_SECRET) {
    return json({ error: 'Configure ADMIN_EMAIL, ADMIN_PASSWORD, and JWT_SECRET as Worker secrets.' }, 503);
  }
  const { email, password } = await request.json();
  const emailHash = await crypto.subtle.digest('SHA-256', encoder.encode(String(email || '').trim().toLowerCase()));
  const expectedEmailHash = await crypto.subtle.digest('SHA-256', encoder.encode(env.ADMIN_EMAIL.trim().toLowerCase()));
  const passwordHash = await crypto.subtle.digest('SHA-256', encoder.encode(String(password || '')));
  const expectedPasswordHash = await crypto.subtle.digest('SHA-256', encoder.encode(env.ADMIN_PASSWORD));
  if (!constantTimeEqual(new Uint8Array(emailHash), new Uint8Array(expectedEmailHash)) || !constantTimeEqual(new Uint8Array(passwordHash), new Uint8Array(expectedPasswordHash))) {
    return json({ error: 'Email or password is incorrect.' }, 401);
  }
  const now = Math.floor(Date.now() / 1000);
  const token = await signToken({ sub: env.ADMIN_EMAIL, iat: now, exp: now + 8 * 60 * 60 }, env.JWT_SECRET);
  return json({ token });
}

async function createCertificate(request, env) {
  const form = await request.formData();
  const type = String(form.get('type') || '');
  const firstName = String(form.get('firstName') || '').trim();
  const lastName = String(form.get('lastName') || '').trim();
  const position = String(form.get('position') || '').trim();
  const grade = String(form.get('grade') || '').trim();
  const startDate = String(form.get('startDate') || '');
  const endDate = String(form.get('endDate') || '');
  const issueDate = String(form.get('issueDate') || '');
  const description = String(form.get('description') || '').trim();
  const photo = form.get('photo');
  const pdf = form.get('certificate');
  if (!['intern', 'employee'].includes(type) || !firstName || !lastName || !position || !validDate(startDate) || !validDate(endDate) || !validDate(issueDate) || !(pdf instanceof File) || pdf.type !== 'application/pdf') {
    return json({ error: 'Complete the required fields and attach a valid PDF certificate.' }, 400);
  }
  if (pdf.size > 12 * 1024 * 1024 || (photo instanceof File && photo.size > 12 * 1024 * 1024)) {
    return json({ error: 'Each uploaded file must be 12 MB or smaller.' }, 400);
  }
  const allowedImages = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  if (photo instanceof File && !allowedImages[photo.type]) return json({ error: 'Profile photo must be JPG, PNG, or WebP.' }, 400);
  const nameInitials = initials(firstName, lastName);
  if (nameInitials.length !== 2) return json({ error: 'Could not create initials from those names.' }, 400);
  const ddmmyyyy = issueDate.slice(8, 10) + issueDate.slice(5, 7) + issueDate.slice(0, 4);
  const sequenceKey = `${type}|${nameInitials}|${issueDate}`;
  const sequence = await env.DB.prepare(`INSERT INTO certificate_sequences (sequence_key, last_serial) VALUES (?, 1)
    ON CONFLICT(sequence_key) DO UPDATE SET last_serial = last_serial + 1 RETURNING last_serial`).bind(sequenceKey).first();
  const prefix = `DS${type === 'intern' ? 'INT' : 'EMP'}-${nameInitials}-${ddmmyyyy}-`;
  const id = `${prefix}${String(sequence.last_serial).padStart(4, '0')}`;
  const pdfKey = `${id}.pdf`;
  const photoKey = photo instanceof File ? `${id}.${allowedImages[photo.type]}` : null;
  await env.FILES.put(pdfKey, pdf.stream(), { httpMetadata: { contentType: 'application/pdf' } });
  if (photoKey) await env.FILES.put(photoKey, photo.stream(), { httpMetadata: { contentType: photo.type } });
  await env.DB.prepare(`INSERT INTO certificates (id,type,initials,full_name,position,grade,start_date,end_date,issue_date,description,photo_key,pdf_key,status)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'valid')`).bind(id, type, nameInitials, `${firstName} ${lastName}`, position, grade || null, startDate, endDate, issueDate, description || null, photoKey, pdfKey).run();
  return json({ id }, 201);
}

async function api(request, env) {
  const url = new URL(request.url);
  const method = request.method;
  const pathname = url.pathname;

  if (pathname === '/api/admin/login' && method === 'POST') return login(request, env);

  if (pathname.startsWith('/api/admin/')) {
    const admin = await requireAdmin(request, env);
    if (!admin) return json({ error: 'Please sign in again.' }, 401);
    if (pathname === '/api/admin/certificates' && method === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM certificates ORDER BY created_at DESC').all();
      return json(results.map(publicRecord));
    }
    if (pathname === '/api/admin/certificates' && method === 'POST') return createCertificate(request, env);
    const match = pathname.match(/^\/api\/admin\/certificates\/([^/]+)$/);
    if (match && method === 'PATCH') {
      const id = decodeURIComponent(match[1]).toUpperCase();
      const { status } = await request.json();
      if (!['valid', 'revoked'].includes(status)) return json({ error: 'Status must be valid or revoked.' }, 400);
      const result = await env.DB.prepare('UPDATE certificates SET status=? WHERE id=?').bind(status, id).run();
      if (!result.meta.changes) return json({ error: 'Certificate not found.' }, 404);
      return json({ ok: true });
    }
    return json({ error: 'Admin API route not found.' }, 404);
  }

  if (pathname.startsWith('/api/files/') && method === 'GET') {
    const key = decodeURIComponent(pathname.slice('/api/files/'.length));
    if (!/^[A-Z0-9-]+\.(pdf|jpg|png|webp)$/i.test(key)) return json({ error: 'File not found.' }, 404);
    const object = await env.FILES.get(key);
    if (!object) return json({ error: 'File not found.' }, 404);
    const contentType = object.httpMetadata?.contentType || 'application/octet-stream';
    const headers = new Headers({ 'Content-Type': contentType, 'Cache-Control': 'public, max-age=3600' });
    if (contentType === 'application/pdf') headers.set('Content-Disposition', `attachment; filename="${key}"`);
    return new Response(object.body, { headers });
  }

  const publicMatch = pathname.match(/^\/api\/certificates\/([^/]+)$/);
  if (publicMatch && method === 'GET') {
    const id = decodeURIComponent(publicMatch[1]).toUpperCase();
    const row = await env.DB.prepare('SELECT * FROM certificates WHERE id=?').bind(id).first();
    if (!row) return json({ error: 'No certificate was found with this ID.' }, 404);
    return json(publicRecord(row));
  }

  return json({ error: 'API route not found.' }, 404);
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/api/')) {
      try { return await api(request, env); }
      catch (error) {
        console.error('API request failed', error);
        return json({ error: 'The request could not be completed. Check the Worker logs.' }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  }
};
