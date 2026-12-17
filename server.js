#!/usr/bin/env node
/*
 * 휴학·자퇴 상담 일정 관리 서버 (외부 패키지 없이 Node.js만으로 동작)
 *   실행:  ADMIN_PASSWORD=비밀번호 node server.js
 *   접속:  http://localhost:3000
 * 데이터는 data/db.json 에 저장됩니다.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Core = require('./public/core.js');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin1234';
const TOKEN_TTL = 1000 * 60 * 60 * 8; // 8시간

if (!process.env.ADMIN_PASSWORD) {
  console.warn('[주의] ADMIN_PASSWORD 환경변수가 없어 기본 비밀번호(admin1234)를 사용합니다. 실제 운영 전 꼭 바꾸세요.');
}

// ───────────── 저장소 ─────────────
function loadDb() {
  try {
    return Core.migrate(JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('db.json 읽기 실패, 새로 만듭니다:', e.message);
    return Core.emptyDb();
  }
}
let db = loadDb();
function saveDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
// 매일 첫 변경 시 백업 1개 보관
function backupDaily() {
  try {
    const f = path.join(DATA_DIR, 'backup-' + Core.today() + '.json');
    if (fs.existsSync(DB_FILE) && !fs.existsSync(f)) fs.copyFileSync(DB_FILE, f);
  } catch (e) { /* ignore */ }
}
// 변경 작업 실패 시 원상복구
function mutate(fn) {
  const snapshot = JSON.stringify(db);
  try {
    const r = fn(db);
    backupDaily();
    saveDb();
    return r;
  } catch (e) {
    db = JSON.parse(snapshot);
    throw e;
  }
}

// ───────────── 인증 ─────────────
const tokens = new Map();
function issueToken() {
  const t = crypto.randomBytes(24).toString('hex');
  tokens.set(t, Date.now() + TOKEN_TTL);
  return t;
}
function isAdmin(req) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : '';
  const exp = tokens.get(t);
  if (!exp) return false;
  if (exp < Date.now()) { tokens.delete(t); return false; }
  return true;
}
function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
const loginFails = new Map(); // ip -> {n, until}

// ───────────── HTTP ─────────────
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 5 * 1024 * 1024) { reject(new Core.UserError('요청이 너무 큽니다.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(new Core.UserError('잘못된 요청 형식입니다.')); }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};
function serveStatic(req, res) {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, p));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

async function handleApi(req, res, pathname) {
  const m = req.method;
  if (m === 'GET' && pathname === '/api/health') return send(res, 200, { ok: true, mode: 'server' });
  if (m === 'GET' && pathname === '/api/public') return send(res, 200, Core.publicInfo(db));

  if (m === 'POST' && pathname === '/api/applications') {
    const body = await readBody(req);
    return send(res, 200, mutate((d) => Core.createApplication(d, body)));
  }
  if (m === 'POST' && pathname === '/api/lookup') {
    const body = await readBody(req);
    return send(res, 200, Core.lookup(db, body.studentNo, body.name));
  }
  if (m === 'POST' && pathname === '/api/cancel') {
    const body = await readBody(req);
    return send(res, 200, mutate((d) => Core.studentCancel(d, body.id, body.studentNo, body.name)));
  }
  if (m === 'POST' && pathname === '/api/login') {
    const ip = req.socket.remoteAddress;
    const f = loginFails.get(ip);
    if (f && f.until > Date.now()) return send(res, 429, { error: '로그인 시도가 많습니다. 잠시 후 다시 시도하세요.' });
    const body = await readBody(req);
    if (!safeEqual(body.password || '', ADMIN_PASSWORD)) {
      const n = (f ? f.n : 0) + 1;
      loginFails.set(ip, { n, until: n >= 5 ? Date.now() + 60000 : 0 });
      return send(res, 401, { error: '비밀번호가 올바르지 않습니다.' });
    }
    loginFails.delete(ip);
    return send(res, 200, { token: issueToken() });
  }

  if (pathname.startsWith('/api/admin/')) {
    if (!isAdmin(req)) return send(res, 401, { error: '관리자 로그인이 필요합니다.' });
    if (m === 'GET' && pathname === '/api/admin/db') return send(res, 200, db);
    if (m === 'POST' && pathname === '/api/admin/action') {
      const body = await readBody(req);
      if (body.action === 'updateSettings' && body.args && body.args.settings) delete body.args.settings.localPassword;
      const result = mutate((d) => Core.runAdmin(d, body.action, body.args));
      return send(res, 200, { result, db });
    }
    if (m === 'POST' && pathname === '/api/admin/logout') {
      tokens.delete((req.headers.authorization || '').slice(7));
      return send(res, 200, { ok: true });
    }
  }
  send(res, 404, { error: '없는 API입니다.' });
}

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://x').pathname;
  try {
    if (pathname.startsWith('/api/')) return await handleApi(req, res, pathname);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    serveStatic(req, res);
  } catch (e) {
    if (e instanceof Core.UserError) return send(res, 400, { error: e.message });
    console.error(e);
    send(res, 500, { error: '서버 오류가 발생했습니다.' });
  }
});

server.listen(PORT, HOST, () => {
  console.log('휴학·자퇴 상담 일정 관리 서버 실행 중: http://localhost:' + PORT);
});
