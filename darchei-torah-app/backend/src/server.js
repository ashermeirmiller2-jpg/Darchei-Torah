const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const { google } = require('googleapis');

const app = express();
const port = Number(process.env.PORT || 8080);
const folderId = process.env.RECORDINGS_FOLDER_ID || '1G-RZM80l31sM3vgjLsEzxiRF1AHm6na3';
const localCredentialPath = '/home/codespace/.config/darchei-torah/google-service-account.json';
const dataDirectory = process.env.DARCHEI_TORAH_DATA_DIR || path.join('/tmp', 'darchei-torah-data');
const coversDirectory = path.join(dataDirectory, 'covers');
const mappingPath = path.join(dataDirectory, 'covers.json');
const maxImageBytes = 5 * 1024 * 1024;
const allowedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const sessionDurationSeconds = 8 * 60 * 60;
const cookieName = 'darchei_torah_admin';
let driveClient;

function safeErrorCode(error) {
  const status =
    error?.response?.status ??
    error?.code ??
    error?.status ??
    null;

  if (status === 401) return 'drive_authentication';
  if (status === 403) return 'drive_authorization';
  if (status === 404) return 'drive_folder_not_found';
  if (status >= 400) return 'drive_api_error';

  if (error?.message?.includes('ENOENT')) return 'credential_file_missing';
  if (error?.message?.includes('JSON')) return 'credential_parse_error';
  if (error?.message?.toLowerCase().includes('credential')) return 'credential_error';

  return 'unknown_drive_error';
}


function getCredentials() {
  const configured = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  const raw = configured?.startsWith('{') ? configured : fs.readFileSync(configured || localCredentialPath, 'utf8');
  const parsed = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || typeof parsed.client_email !== 'string' || typeof parsed.private_key !== 'string' || typeof parsed.project_id !== 'string') {
    throw new Error('invalid credentials');
  }
  return { ...parsed, private_key: parsed.private_key.replace(/\\n/g, '\n') };
}

async function getDrive() {
  if (driveClient) return driveClient;
  const auth = new google.auth.GoogleAuth({ credentials: getCredentials(), scopes: ['https://www.googleapis.com/auth/drive.readonly'] });
  await auth.getAccessToken();
  driveClient = google.drive({ version: 'v3', auth });
  return driveClient;
}

async function listRecordings() {
  const drive = await getDrive();
  const files = [];
  let pageToken;
  do {
    const response = await drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType, size, createdTime, modifiedTime)',
      orderBy: 'createdTime desc', pageSize: 1000, pageToken, spaces: 'drive',
    });
    files.push(...(response.data.files || []));
    pageToken = response.data.nextPageToken || undefined;
  } while (pageToken);
  return files.filter((file) => file.id && file.name && file.mimeType?.startsWith('audio/'));
}

async function getRecording(id) {
  const drive = await getDrive();
  const response = await drive.files.get({ fileId: id, fields: 'id,name,mimeType,size', supportsAllDrives: false });
  const file = response.data;
  if (!file.id || !file.name || !file.mimeType?.startsWith('audio/')) throw new Error('not audio');
  return file;
}

function parseRange(value, size) {
  if (!value?.startsWith('bytes=') || !Number.isFinite(size) || size <= 0) return null;
  const [startValue, endValue] = value.slice(6).split('-', 2);
  const start = startValue ? Number(startValue) : size - Number(endValue);
  const end = endValue ? Number(endValue) : size - 1;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || start >= size) return null;
  return { start, end: Math.min(end, size - 1) };
}

function sign(value) { return crypto.createHmac('sha256', process.env.ADMIN_SESSION_SECRET || '').update(value).digest('base64url'); }
function makeSession(username) { const payload = Buffer.from(JSON.stringify({ username, expiresAt: Math.floor(Date.now() / 1000) + sessionDurationSeconds })).toString('base64url'); return `${payload}.${sign(payload)}`; }
function isAdmin(req) {
  const auth = req.get('authorization');
  const cookie = req.get('cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  const token = cookie || (auth?.startsWith('Bearer ') ? auth.slice(7) : null);
  if (!token || !process.env.ADMIN_SESSION_SECRET) return false;
  const [payload, signature] = token.split('.');
  if (!payload || signature !== sign(payload)) return false;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()).expiresAt > Math.floor(Date.now() / 1000); } catch { return false; }
}
function requireAdmin(req, res, next) { if (!isAdmin(req)) return res.status(401).json({ error: 'Admin authentication required' }); next(); }
function validId(id) { return /^[A-Za-z0-9_-]{10,200}$/.test(id); }
function extension(mime) { return mime === 'image/jpeg' ? 'jpg' : mime.slice(6); }
function validSignature(buffer, mime) { return mime === 'image/png' ? buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : mime === 'image/jpeg' ? buffer.subarray(0, 3).equals(Buffer.from([255,216,255])) : buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP'; }
async function readMapping() { try { return JSON.parse(await fsp.readFile(mappingPath, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return {}; throw error; } }
async function writeMapping(mapping) { await fsp.mkdir(dataDirectory, { recursive: true }); const temp = `${mappingPath}.tmp`; await fsp.writeFile(temp, `${JSON.stringify(mapping, null, 2)}\n`); await fsp.rename(temp, mappingPath); }

app.use(express.json({ limit: '32kb' }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxImageBytes } });
app.get('/health', (_req, res) => res.json({ ok: true }));
app.get('/api/recordings', async (_req, res) => { try { const files = await listRecordings(); res.json({ recordings: files.map((file) => ({ id: file.id, name: file.name, mimeType: file.mimeType, size: file.size ? Number(file.size) : null, createdTime: file.createdTime || null, modifiedTime: file.modifiedTime || null, streamUrl: `/api/recordings/${encodeURIComponent(file.id)}` })) }); } catch (error) { console.error('recordings failed', safeErrorCode(error)); res.status(500).json({ error: 'Unable to load recordings', code: safeErrorCode(error) }); } });
app.get('/api/recordings/:id', async (req, res) => { if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid recording ID' }); try { const file = await getRecording(req.params.id); const size = file.size ? Number(file.size) : null; const range = size ? parseRange(req.get('range'), size) : null; if (req.get('range') && size && !range) return res.status(416).set('Content-Range', `bytes */${size}`).end(); const drive = await getDrive(); const response = await drive.files.get({ fileId: req.params.id, alt: 'media', supportsAllDrives: false }, { responseType: 'stream', headers: range ? { Range: `bytes=${range.start}-${range.end}` } : undefined }); const headers = { 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=300', 'Content-Type': file.mimeType, 'Content-Disposition': `inline; filename="${encodeURIComponent(file.name)}"` }; const length = response.headers['content-length'] || (range ? range.end - range.start + 1 : size); if (length) headers['Content-Length'] = String(length); if (range) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`; res.status(range ? 206 : 200).set(headers); response.data.pipe(res); } catch (error) { console.error('recording stream failed', safeErrorCode(error)); res.status(404).json({ error: 'Unable to stream recording' }); } });
app.get('/api/covers', async (_req, res) => { try { res.json(await readMapping()); } catch { res.status(500).json({ error: 'Unable to load Shiur covers' }); } });
app.get('/api/covers/:id', async (req, res) => { if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid Shiur ID' }); try { const mapping = await readMapping(); const cover = mapping[req.params.id]; if (req.query.format === 'image') { if (!cover) return res.status(404).end(); const bytes = await fsp.readFile(path.join(coversDirectory, `${req.params.id}.${extension(cover.mimeType)}`)); return res.type(cover.mimeType).set('Cache-Control', 'private, max-age=300').send(bytes); } res.json({ cover: cover || null, fallback: !cover }); } catch { res.status(500).json({ error: 'Unable to load Shiur cover', fallback: true }); } });
app.post('/api/covers/:id', requireAdmin, upload.single('image'), async (req, res) => { if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid Shiur ID' }); const file = req.file; if (!file || !allowedMimeTypes.has(file.mimetype)) return res.status(400).json({ error: 'A valid image is required' }); if (!validSignature(file.buffer, file.mimetype)) return res.status(400).json({ error: 'The uploaded file is not a valid image' }); await fsp.mkdir(coversDirectory, { recursive: true }); const ext = extension(file.mimetype); const target = path.join(coversDirectory, `${req.params.id}.${ext}`); await fsp.writeFile(`${target}.tmp`, file.buffer); await fsp.rename(`${target}.tmp`, target); const mapping = await readMapping(); mapping[req.params.id] = { coverUrl: `/api/covers/${encodeURIComponent(req.params.id)}?format=image`, fileName: (file.originalname || `cover.${ext}`).slice(0, 160), mimeType: file.mimetype, updatedAt: new Date().toISOString() }; await writeMapping(mapping); res.json({ cover: mapping[req.params.id] }); });
app.delete('/api/covers/:id', requireAdmin, async (req, res) => { if (!validId(req.params.id)) return res.status(400).json({ error: 'Invalid Shiur ID' }); const mapping = await readMapping(); const previous = mapping[req.params.id]; if (previous) { delete mapping[req.params.id]; await writeMapping(mapping); await fsp.unlink(path.join(coversDirectory, `${req.params.id}.${extension(previous.mimeType)}`)).catch(() => {}); } res.json({ cover: null, fallback: true }); });
app.post('/api/admin/login', (req, res) => { if (typeof req.body?.username !== 'string' || typeof req.body?.password !== 'string') return res.status(400).json({ error: 'Username and password are required' }); if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD || !process.env.ADMIN_SESSION_SECRET) return res.status(503).json({ error: 'Admin authentication is not configured' }); if (req.body.username !== process.env.ADMIN_USERNAME || req.body.password !== process.env.ADMIN_PASSWORD) return res.status(401).json({ error: 'Invalid admin credentials' }); const token = makeSession(process.env.ADMIN_USERNAME); res.set('Set-Cookie', `${cookieName}=${token}; Path=/; Max-Age=${sessionDurationSeconds}; HttpOnly; SameSite=Lax${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`); res.json({ authenticated: true, sessionToken: token }); });
app.use((error, _req, res, _next) => { if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Image must be smaller than 5 MB' }); console.error('backend request failed'); res.status(500).json({ error: 'Server error' }); });
app.listen(port, () => console.log(`Darchei Torah backend listening on ${port}`));
