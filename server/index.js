'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const ExcelJS = require('exceljs');

const { db, save, saveSync, saveAndSync, uid, UPLOAD_DIR, DATA_DIR, DEFAULT_SETTINGS, ready, storageMode, markCloudReadyForRestore } = require('./store');
const Validators = require('../public/js/validators.js');
const parsers = require('./parsers');
const questionGenerator = require('./question-generator');

const PORT = +process.env.PORT || 3000;
const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);

/* ------------------------------------------------------------------ */
/* Tài khoản quản trị                                                   */
/* ------------------------------------------------------------------ */
function ensureAdmin() {
  if (db.admin) return;
  const username = process.env.ADMIN_USER || 'admin';
  const fromEnv = !!process.env.ADMIN_PASSWORD;
  const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  db.admin = { username, hash: bcrypt.hashSync(password, 10), mustChange: !fromEnv };
  saveSync();
  if (!fromEnv) {
    const note = `Tài khoản quản trị lần đầu\nTên đăng nhập: ${username}\nMật khẩu: ${password}\n(Hãy đăng nhập và đổi mật khẩu, rồi xoá file này)\n`;
    try { fs.writeFileSync(path.join(DATA_DIR, 'MAT_KHAU_ADMIN_LAN_DAU.txt'), note); } catch (_) {}
    console.log('\n==============================================');
    console.log(' TÀI KHOẢN QUẢN TRỊ (chỉ hiện một lần)');
    console.log('   Tên đăng nhập: ' + username);
    console.log('   Mật khẩu     : ' + password);
    console.log(' (cũng được lưu trong data/MAT_KHAU_ADMIN_LAN_DAU.txt)');
    console.log('==============================================\n');
  }
}
if (storageMode() === 'local') {
  ensureAdmin();
} else {
  ready.then(ensureAdmin).catch((e) => console.error('Lỗi khởi tạo admin:', e));
}

const COOKIE = 'vycsc_admin';
const sign = (payload) => {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', db.secret).update(body).digest('base64url');
  return body + '.' + mac;
};
function verify(token) {
  if (!token || token.indexOf('.') < 0) return null;
  const [body, mac] = token.split('.');
  const expect = crypto.createHmac('sha256', db.secret).update(body).digest('base64url');
  const a = Buffer.from(mac), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch (_) { return null; }
}
function readCookie(req, name) {
  const h = req.headers.cookie || '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
function requireAdmin(req, res, next) {
  const p = verify(readCookie(req, COOKIE));
  if (!p || !db.admin || p.u !== db.admin.username || p.v !== db.admin.hash.slice(-10)) {
    return res.status(401).json({ error: 'Vui lòng đăng nhập quản trị' });
  }
  next();
}

/* ------------------------------------------------------------------ */
/* Middleware chung                                                     */
/* ------------------------------------------------------------------ */
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
  );
  next();
});
app.use(express.json({ limit: '5mb' }));
app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

const memUpload = (maxMb) => multer({ storage: multer.memoryStorage(), limits: { fileSize: maxMb * 1024 * 1024, files: 1 } });
const docUpload = memUpload(25);
const imgUpload = memUpload(3);

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const fail = (res, msg, code = 400) => res.status(code).json({ error: msg });

app.get('/healthz', (req, res) => res.json({ ok: true, storage: storageMode() }));
app.use(wrap(async (req, res, next) => { await ready; ensureAdmin(); next(); }));

/* ------------------------------------------------------------------ */
/* API công khai                                                        */
/* ------------------------------------------------------------------ */
function publicSettings() {
  const s = db.settings;
  const { quiz, ...rest } = s;
  const n = Math.min(quiz.numQuestions, db.questions.length);
  return {
    ...rest,
    quiz: {
      enabled: quiz.enabled,
      numQuestions: n,
      durationMinutes: quiz.durationMinutes,
      passScore: Math.min(quiz.passScore, Math.max(n, 1)),
      available: db.questions.length > 0
    },
    lawCount: db.laws.length,
    minYear: Validators.MIN_YEAR,
    maxYear: Validators.MAX_YEAR
  };
}
app.get('/api/settings', (req, res) => res.json(publicSettings()));
app.get('/api/laws', (req, res) => res.json(db.laws));

const startLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { error: 'Quá nhiều yêu cầu, vui lòng thử lại sau ít phút' } });

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function sessionPayload(s) {
  const endsAt = s.startedAt + s.durationSec * 1000;
  return {
    sessionId: s.id,
    name: s.name,
    durationSec: s.durationSec,
    remainingSec: Math.max(0, Math.round((endsAt - Date.now()) / 1000)),
    questions: s.questions.map((q, i) => ({ no: i + 1, text: q.text, options: q.options }))
  };
}

app.post('/api/quiz/start', startLimiter, (req, res) => {
  const { name, birthYear } = req.body || {};
  const vn = Validators.validateName(name);
  const vy = Validators.validateYear(birthYear);
  const errors = {};
  if (!vn.ok) errors.name = vn.message;
  if (!vy.ok) errors.birthYear = vy.message;
  if (Object.keys(errors).length) return res.status(422).json({ error: 'Thông tin chưa hợp lệ', errors });

  const cfg = db.settings.quiz;
  if (!cfg.enabled) return fail(res, 'Bài kiểm tra hiện đang đóng. Vui lòng quay lại sau.', 403);
  if (!db.questions.length) return fail(res, 'Chưa có câu hỏi nào trong ngân hàng đề. Vui lòng liên hệ quản trị viên.', 409);

  const pool = shuffle(db.questions).slice(0, Math.min(cfg.numQuestions, db.questions.length));
  const questions = pool.map((q) => {
    const indices = Array.from({ length: q.options.length }, (_, i) => i);
    const order = shuffle(indices);
    return {
      qid: q.id,
      text: q.text,
      options: order.map((i) => q.options[i]),
      correct: order.indexOf(q.correct),
      explanation: q.explanation || '',
      reference: q.reference || ''
    };
  });
  const session = {
    id: uid(12),
    name: vn.value,
    birthYear: vy.value,
    startedAt: Date.now(),
    durationSec: Math.round(cfg.durationMinutes * 60),
    passScore: Math.min(cfg.passScore, questions.length),
    questions,
    resultId: null
  };
  // dọn phiên cũ (quá 1 ngày)
  for (const [k, v] of Object.entries(db.sessions)) if (Date.now() - v.startedAt > 24 * 3600 * 1000) delete db.sessions[k];
  db.sessions[session.id] = session;
  save();
  res.json(sessionPayload(session));
});

app.get('/api/quiz/resume/:id', (req, res) => {
  const s = db.sessions[req.params.id];
  if (!s || s.resultId) return fail(res, 'Phiên làm bài không còn hiệu lực', 404);
  res.json(sessionPayload(s));
});

app.post('/api/quiz/submit', wrap(async (req, res) => {
  const { sessionId, answers } = req.body || {};
  const s = db.sessions[sessionId];
  if (!s) return fail(res, 'Phiên làm bài không tồn tại hoặc đã hết hạn', 404);
  const existing = s.resultId && db.results.find((r) => r.id === s.resultId);
  const total = s.questions.length;
  const ans = Array.isArray(answers) ? answers : [];
  const review = s.questions.map((q, i) => {
    const chosen = Number.isInteger(ans[i]) && ans[i] >= 0 && ans[i] < q.options.length ? ans[i] : null;
    return {
      no: i + 1,
      text: q.text,
      options: q.options,
      chosen,
      correct: q.correct,
      isCorrect: chosen === q.correct,
      explanation: q.explanation,
      reference: q.reference
    };
  });
  let result = existing;
  if (!result) {
    const score = review.filter((r) => r.isCorrect).length;
    const elapsed = Math.min(s.durationSec + 30, Math.max(1, Math.round((Date.now() - s.startedAt) / 1000)));
    result = {
      id: uid(8),
      name: s.name,
      birthYear: s.birthYear,
      score,
      total,
      passScore: s.passScore,
      passed: score >= s.passScore,
      durationSec: Math.min(elapsed, s.durationSec),
      submittedAt: new Date().toISOString(),
      details: s.questions.map((q, i) => ({ qid: q.qid, text: q.text, correct: review[i].isCorrect, answered: review[i].chosen !== null }))
    };
    db.results.push(result);
    s.resultId = result.id;
    s.answers = ans;
    await saveAndSync();
  }
  res.json({
    score: result.score,
    total: result.total,
    passScore: result.passScore,
    passed: result.passed,
    durationSec: result.durationSec,
    name: result.name,
    review
  });
}));

app.get('/api/leaderboard', (req, res) => {
  const bestByPerson = new Map();
  for (const r of db.results) {
    const key = parsers.norm(r.name) + '|' + (r.birthYear || '');
    const ratio = r.score / (r.total || 1);
    const cur = bestByPerson.get(key);
    if (!cur) {
      bestByPerson.set(key, r);
      continue;
    }
    const curRatio = cur.score / (cur.total || 1);
    const isBetter =
      ratio > curRatio ||
      (ratio === curRatio && r.score > cur.score) ||
      (ratio === curRatio && r.score === cur.score && r.durationSec < cur.durationSec) ||
      (ratio === curRatio && r.score === cur.score && r.durationSec === cur.durationSec && r.submittedAt < cur.submittedAt);
    if (isBetter) bestByPerson.set(key, r);
  }
  const ranked = [...bestByPerson.values()]
    .sort((a, b) => {
      const ra = a.score / (a.total || 1);
      const rb = b.score / (b.total || 1);
      return rb - ra || b.score - a.score || a.durationSec - b.durationSec || (a.submittedAt < b.submittedAt ? -1 : 1);
    })
    .slice(0, 50)
    .map((r, idx) => ({
      rank: idx + 1,
      name: r.name,
      score: r.score,
      total: r.total,
      passed: r.passed,
      durationSec: r.durationSec,
      submittedAt: r.submittedAt
    }));
  res.json(ranked);
});

/* ------------------------------------------------------------------ */
/* Quản trị: đăng nhập                                                  */
/* ------------------------------------------------------------------ */
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Đăng nhập sai quá nhiều lần, vui lòng thử lại sau 15 phút' } });

function setAdminCookie(req, res) {
  const token = sign({ u: db.admin.username, v: db.admin.hash.slice(-10), exp: Date.now() + 8 * 3600 * 1000 });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: 8 * 3600 * 1000, path: '/' });
}

app.post('/api/admin/login', loginLimiter, (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return fail(res, 'Vui lòng nhập tên đăng nhập và mật khẩu');
  const ok = String(username) === db.admin.username && bcrypt.compareSync(String(password), db.admin.hash);
  if (!ok) return fail(res, 'Sai tên đăng nhập hoặc mật khẩu', 401);
  setAdminCookie(req, res);
  res.json({
    ok: true,
    username: db.admin.username,
    mustChange: !!db.admin.mustChange,
    storageMode: storageMode(),
    isRender: !!process.env.RENDER
  });
});
app.post('/api/admin/logout', (req, res) => {
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});
app.get('/api/admin/me', requireAdmin, (req, res) => res.json({
  username: db.admin.username,
  mustChange: !!db.admin.mustChange,
  storageMode: storageMode(),
  isRender: !!process.env.RENDER
}));

app.put('/api/admin/password', requireAdmin, wrap(async (req, res) => {
  const { current, next, username } = req.body || {};
  if (!bcrypt.compareSync(String(current || ''), db.admin.hash)) return fail(res, 'Mật khẩu hiện tại không đúng');
  if (!next || String(next).length < 8) return fail(res, 'Mật khẩu mới cần tối thiểu 8 ký tự');
  db.admin.hash = bcrypt.hashSync(String(next), 10);
  db.admin.mustChange = false;
  if (username && /^[A-Za-z0-9_.-]{3,30}$/.test(username)) db.admin.username = username;
  await saveAndSync();
  setAdminCookie(req, res);
  res.json({ ok: true });
}));

/* ------------------------------------------------------------------ */
/* Quản trị: cài đặt giao diện                                          */
/* ------------------------------------------------------------------ */
const TEXT_FIELDS = {
  siteName: 80, orgName: 120, heroKicker: 160, heroTitle: 120, heroSubtitle: 300,
  lookupTitle: 30, lookupDesc: 80, quizTitle: 30, footerText: 400
};
app.get('/api/admin/settings', requireAdmin, (req, res) => res.json({ settings: db.settings, defaults: DEFAULT_SETTINGS, questionCount: db.questions.length }));

app.put('/api/admin/settings', requireAdmin, wrap(async (req, res) => {
  const b = req.body || {};
  const s = db.settings;
  for (const [k, max] of Object.entries(TEXT_FIELDS)) {
    if (typeof b[k] === 'string') s[k] = b[k].trim().slice(0, max) || DEFAULT_SETTINGS[k];
  }
  for (const k of ['primaryColor', 'accentColor']) {
    if (typeof b[k] === 'string' && /^#[0-9a-fA-F]{6}$/.test(b[k])) s[k] = b[k];
  }
  if (b.quiz && typeof b.quiz === 'object') {
    const q = b.quiz;
    const int = (v, min, max, d) => (Number.isFinite(+v) ? Math.min(max, Math.max(min, Math.round(+v))) : d);
    s.quiz.enabled = q.enabled !== undefined ? !!q.enabled : s.quiz.enabled;
    s.quiz.numQuestions = int(q.numQuestions, 1, 200, s.quiz.numQuestions);
    s.quiz.durationMinutes = int(q.durationMinutes, 1, 300, s.quiz.durationMinutes);
    s.quiz.passScore = int(q.passScore, 1, s.quiz.numQuestions, s.quiz.passScore);
    if (s.quiz.passScore > s.quiz.numQuestions) s.quiz.passScore = s.quiz.numQuestions;
    s.quiz.shuffleQuestions = true;
    s.quiz.shuffleOptions = true;
  }
  await saveAndSync();
  res.json({ ok: true, settings: s });
}));

const IMG_TYPES = {
  png: (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  jpg: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  gif: (b) => b.length > 6 && b.slice(0, 3).toString() === 'GIF',
  webp: (b) => b.length > 12 && b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP'
};
const IMG_MIMES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
function removeUpload(url) {
  if (!url || !url.startsWith('/uploads/')) return;
  const base = path.basename(url);
  const f = path.join(UPLOAD_DIR, base);
  fs.unlink(f, () => {});
  if (db.images && db.images[base]) delete db.images[base];
}
app.post('/api/admin/image/:kind', requireAdmin, imgUpload.single('file'), wrap(async (req, res) => {
  const kind = req.params.kind;
  if (kind !== 'logo' && kind !== 'heroImage') return fail(res, 'Loại ảnh không hợp lệ');
  if (!req.file) return fail(res, 'Chưa chọn ảnh');
  const buf = req.file.buffer;
  const type = Object.keys(IMG_TYPES).find((t) => IMG_TYPES[t](buf));
  if (!type) return fail(res, 'Chỉ hỗ trợ ảnh PNG, JPG, GIF hoặc WEBP');
  const name = `${kind}-${Date.now()}.${type}`;
  try {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  } catch (_) {}
  if (!db.images || typeof db.images !== 'object') db.images = {};
  db.images[name] = { mime: IMG_MIMES[type] || 'application/octet-stream', data: buf.toString('base64') };
  removeUpload(db.settings[kind]);
  db.settings[kind] = '/uploads/' + name;
  await saveAndSync();
  res.json({ ok: true, url: db.settings[kind] });
}));
app.delete('/api/admin/image/:kind', requireAdmin, wrap(async (req, res) => {
  const kind = req.params.kind;
  if (kind !== 'logo' && kind !== 'heroImage') return fail(res, 'Loại ảnh không hợp lệ');
  removeUpload(db.settings[kind]);
  db.settings[kind] = '';
  await saveAndSync();
  res.json({ ok: true });
}));

/* ------------------------------------------------------------------ */
/* Quản trị: văn bản luật                                               */
/* ------------------------------------------------------------------ */
app.get('/api/admin/laws', requireAdmin, (req, res) => res.json(db.laws));

app.post('/api/admin/laws/upload', requireAdmin, docUpload.single('file'), wrap(async (req, res) => {
  if (!req.file) return fail(res, 'Chưa chọn file');
  req.file.originalname = parsers.decodeFileName(req.file.originalname);
  const title = String(req.body.title || '').trim().slice(0, 200);
  const parsed = await parsers.parseLawFile(req.file, title);
  const law = { id: uid(5), title: parsed.title, fileName: req.file.originalname, uploadedAt: new Date().toISOString(), sections: parsed.sections };
  db.laws.push(law);
  await saveAndSync();
  res.json({ ok: true, law, sections: law.sections.length, articles: law.sections.reduce((n, s) => n + s.articles.length, 0) });
}));

app.post('/api/admin/laws/text', requireAdmin, wrap(async (req, res) => {
  const { title, text } = req.body || {};
  if (!text || !String(text).trim()) return fail(res, 'Chưa có nội dung');
  const t = String(title || '').trim() || 'Văn bản mới';
  const law = { id: uid(5), title: t.slice(0, 200), fileName: '', uploadedAt: new Date().toISOString(), sections: parsers.parseLawText(String(text), t) };
  db.laws.push(law);
  await saveAndSync();
  res.json({ ok: true, law });
}));

app.put('/api/admin/laws/:id', requireAdmin, wrap(async (req, res) => {
  const law = db.laws.find((l) => l.id === req.params.id);
  if (!law) return fail(res, 'Không tìm thấy văn bản', 404);
  const b = req.body || {};
  if (typeof b.title === 'string' && b.title.trim()) law.title = b.title.trim().slice(0, 200);
  if (Array.isArray(b.sections)) {
    law.sections = b.sections
      .filter((s) => s && String(s.title || '').trim())
      .map((s) => ({
        id: s.id || uid(4),
        title: String(s.title).trim().slice(0, 300),
        articles: (Array.isArray(s.articles) ? s.articles : [])
          .filter((a) => a && String(a.title || '').trim())
          .map((a) => ({ id: a.id || uid(4), title: String(a.title).trim().slice(0, 400), content: String(a.content || '') }))
      }));
  }
  await saveAndSync();
  res.json({ ok: true, law });
}));

app.put('/api/admin/laws-order', requireAdmin, wrap(async (req, res) => {
  const ids = (req.body && req.body.ids) || [];
  if (!Array.isArray(ids)) return fail(res, 'Dữ liệu không hợp lệ');
  db.laws.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  await saveAndSync();
  res.json({ ok: true });
}));

app.delete('/api/admin/laws/:id', requireAdmin, wrap(async (req, res) => {
  const i = db.laws.findIndex((l) => l.id === req.params.id);
  if (i < 0) return fail(res, 'Không tìm thấy văn bản', 404);
  db.laws.splice(i, 1);
  await saveAndSync();
  res.json({ ok: true });
}));

/* ------------------------------------------------------------------ */
/* Quản trị: ngân hàng câu hỏi                                          */
/* ------------------------------------------------------------------ */
app.get('/api/admin/questions', requireAdmin, (req, res) => res.json(db.questions));

function cleanQuestionBody(b) {
  const options = Array.isArray(b.options) ? b.options : [];
  const res = parsers.makeQuestion({ text: b.text, options, correct: Number.isInteger(b.correct) ? b.correct : -1, explanation: b.explanation, reference: b.reference }, false);
  return res;
}
app.post('/api/admin/questions', requireAdmin, wrap(async (req, res) => {
  const r = cleanQuestionBody(req.body || {});
  if (r.error) return fail(res, r.error);
  db.questions.push(r.q);
  await saveAndSync();
  res.json({ ok: true, question: r.q });
}));
app.put('/api/admin/questions/:id', requireAdmin, wrap(async (req, res) => {
  const i = db.questions.findIndex((q) => q.id === req.params.id);
  if (i < 0) return fail(res, 'Không tìm thấy câu hỏi', 404);
  const r = cleanQuestionBody(req.body || {});
  if (r.error) return fail(res, r.error);
  r.q.id = req.params.id;
  db.questions[i] = r.q;
  await saveAndSync();
  res.json({ ok: true, question: r.q });
}));
app.delete('/api/admin/questions/:id', requireAdmin, wrap(async (req, res) => {
  const i = db.questions.findIndex((q) => q.id === req.params.id);
  if (i < 0) return fail(res, 'Không tìm thấy câu hỏi', 404);
  db.questions.splice(i, 1);
  await saveAndSync();
  res.json({ ok: true });
}));
app.post('/api/admin/questions/delete-all', requireAdmin, wrap(async (req, res) => {
  db.questions.length = 0;
  await saveAndSync();
  res.json({ ok: true });
}));

const qKey = (q) => parsers.norm(q.text);
async function importQuestions(parsed, mode) {
  let list = parsed.questions;
  let duplicates = 0;
  if (mode === 'replace') {
    db.questions.length = 0;
  }
  const seen = new Set(db.questions.map(qKey));
  const added = [];
  for (const q of list) {
    if (seen.has(qKey(q))) { duplicates++; continue; }
    seen.add(qKey(q));
    added.push(q);
  }
  db.questions.push(...added);
  await saveAndSync();
  return { added: added.length, duplicates, errors: parsed.errors, total: db.questions.length };
}

app.post('/api/admin/questions/upload', requireAdmin, docUpload.single('file'), wrap(async (req, res) => {
  if (!req.file) return fail(res, 'Chưa chọn file');
  req.file.originalname = parsers.decodeFileName(req.file.originalname);
  const trim = req.body.trim === 'true';
  const parsed = await parsers.parseQuestionFile(req.file, trim);
  if (!parsed.questions.length) return res.status(422).json({ error: 'Không đọc được câu hỏi hợp lệ nào từ file', errors: parsed.errors });
  const mode = req.body.mode === 'replace' ? 'replace' : 'append';
  res.json({ ok: true, ...(await importQuestions(parsed, mode)) });
}));

app.post('/api/admin/questions/paste', requireAdmin, wrap(async (req, res) => {
  const text = String((req.body && req.body.text) || '');
  const parsed = parsers.questionsFromText(text, !!(req.body && req.body.trim));
  if (!parsed.questions.length) return res.status(422).json({ error: 'Không đọc được câu hỏi hợp lệ nào', errors: parsed.errors });
  res.json({ ok: true, ...(await importQuestions(parsed, req.body.mode === 'replace' ? 'replace' : 'append')) });
}));

app.post('/api/admin/questions/generate', requireAdmin, docUpload.single('file'), wrap(async (req, res) => {
  const b = req.body || {};
  const count = Math.min(200, Math.max(1, parseInt(b.count || '50', 10) || 50));
  const optionCount = Math.min(5, Math.max(3, parseInt(b.optionCount || '4', 10) || 4));
  const existingTexts = db.questions.map((q) => parsers.norm(q.text));
  let out;
  let sourceTitle = '';

  if (req.file) {
    req.file.originalname = parsers.decodeFileName(req.file.originalname);
    const ext = path.extname(req.file.originalname).toLowerCase();
    sourceTitle = path.basename(req.file.originalname, ext);
    if (ext === '.xlsx' || ext === '.csv') {
      const parsedQ = await parsers.parseQuestionFile(req.file, false);
      const seen = new Set(existingTexts);
      const fresh = [];
      for (const q of parsedQ.questions) {
        const k = parsers.norm(q.text);
        if (seen.has(k)) continue;
        seen.add(k);
        fresh.push(q);
      }
      if (fresh.length) {
        out = {
          questions: fresh.slice(0, count),
          totalCandidates: fresh.length,
          optionCount: fresh[0].options.length
        };
      } else if (parsedQ.questions.length) {
        return fail(res, 'Tất cả ' + parsedQ.questions.length + ' câu hỏi trong file Excel này đã có sẵn trong ngân hàng đề.');
      } else {
        // Nếu file Excel là bảng nội dung văn bản (không phải bảng ngân hàng câu hỏi) -> chuyển thành văn bản để sinh câu hỏi
        const rows = await parsers.fileToRows(req.file);
        const asText = (rows || []).map((r) => r.map(parsers.clean).filter(Boolean).join(': ')).filter(Boolean).join('\n');
        out = questionGenerator.generateQuestionsFromText(asText, sourceTitle, { count, optionCount, existingTexts });
      }
    } else {
      const parsed = await parsers.parseLawFile(req.file);
      sourceTitle = parsed.title;
      out = questionGenerator.generateQuestionsFromSections(parsed.sections, { count, optionCount, existingTexts });
    }
  } else if (b.lawId) {
    const law = db.laws.find((l) => l.id === b.lawId);
    if (!law) return fail(res, 'Không tìm thấy văn bản đã chọn', 404);
    const sections = b.sectionId ? law.sections.filter((s) => s.id === b.sectionId) : law.sections;
    sourceTitle = law.title;
    out = questionGenerator.generateQuestionsFromSections(sections, { count, optionCount, existingTexts });
  } else if (b.text && String(b.text).trim()) {
    sourceTitle = String(b.title || '').trim() || 'Nội dung dán vào';
    out = questionGenerator.generateQuestionsFromText(String(b.text), sourceTitle, { count, optionCount, existingTexts });
  } else {
    return fail(res, 'Vui lòng chọn văn bản, tải file hoặc dán nội dung để tạo câu hỏi');
  }

  res.json({ ok: true, sourceTitle, questions: out.questions, totalCandidates: out.totalCandidates, optionCount: out.optionCount });
}));

app.post('/api/admin/questions/bulk-save', requireAdmin, wrap(async (req, res) => {
  const b = req.body || {};
  if (!Array.isArray(b.questions) || !b.questions.length) {
    return fail(res, 'Chưa có câu hỏi nào được chọn để lưu');
  }
  const valid = [];
  const errors = [];
  b.questions.forEach((item, i) => {
    const r = cleanQuestionBody(item || {});
    if (r.error) errors.push({ row: i + 1, message: r.error, preview: parsers.clean(item && item.text).slice(0, 60) });
    else valid.push(r.q);
  });
  if (!valid.length) return res.status(422).json({ error: 'Không có câu hỏi hợp lệ nào để lưu', errors });
  const mode = b.mode === 'replace' ? 'replace' : 'append';
  res.json({ ok: true, ...(await importQuestions({ questions: valid, errors }, mode)) });
}));

async function sendWorkbook(res, wb, filename) {
  const buf = await wb.xlsx.writeBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send(Buffer.from(buf));
}
const headerStyle = (ws) => {
  const r = ws.getRow(1);
  r.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1C3F73' } };
  r.alignment = { vertical: 'middle', wrapText: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
};
const QCOLS = [
  { header: 'Câu hỏi', key: 'text', width: 60 },
  { header: 'A', key: 'a', width: 36 },
  { header: 'B', key: 'b', width: 36 },
  { header: 'C', key: 'c', width: 36 },
  { header: 'D', key: 'd', width: 36 },
  { header: 'Đáp án đúng', key: 'correct', width: 14 },
  { header: 'Giải thích', key: 'explanation', width: 50 },
  { header: 'Căn cứ', key: 'reference', width: 24 }
];
app.get('/api/admin/questions/template', requireAdmin, wrap(async (req, res) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Cau hoi');
  ws.columns = QCOLS;
  headerStyle(ws);
  ws.addRow({ text: 'Một năm người lao động được nghỉ phép bao nhiêu ngày?', a: '10 ngày', b: '12 ngày', c: '15 ngày', d: '18 ngày', correct: 'B', explanation: 'Ví dụ giải thích đáp án đúng', reference: 'Điều 6' });
  ws.addRow({ text: 'Câu hỏi mẫu thứ hai (có thể để trống D nếu chỉ có 3 đáp án)?', a: 'Đáp án 1', b: 'Đáp án 2', c: 'Đáp án 3', d: 'Đáp án 4', correct: 'A', explanation: '', reference: '' });
  await sendWorkbook(res, wb, 'Mau-ngan-hang-cau-hoi.xlsx');
}));
app.get('/api/admin/questions/export', requireAdmin, wrap(async (req, res) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Cau hoi');
  const maxOpts = db.questions.reduce((m, q) => Math.max(m, (q.options || []).length), 4);
  const letters = 'ABCDEF';
  const cols = [{ header: 'Câu hỏi', key: 'text', width: 60 }];
  for (let i = 0; i < Math.min(6, Math.max(3, maxOpts)); i++) {
    cols.push({ header: letters[i], key: letters[i].toLowerCase(), width: 36 });
  }
  cols.push(
    { header: 'Đáp án đúng', key: 'correct', width: 14 },
    { header: 'Giải thích', key: 'explanation', width: 50 },
    { header: 'Căn cứ', key: 'reference', width: 24 }
  );
  ws.columns = cols;
  headerStyle(ws);
  for (const q of db.questions) {
    const row = { text: q.text, correct: letters[q.correct] || 'A', explanation: q.explanation, reference: q.reference };
    for (let i = 0; i < q.options.length; i++) row[letters[i].toLowerCase()] = q.options[i];
    ws.addRow(row);
  }
  ws.eachRow((r) => { r.alignment = { vertical: 'top', wrapText: true }; });
  await sendWorkbook(res, wb, 'Ngan-hang-cau-hoi.xlsx');
}));

/* ------------------------------------------------------------------ */
/* Quản trị: kết quả                                                    */
/* ------------------------------------------------------------------ */
const fmtDate = (iso) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
const fmtDur = (s) => `${Math.floor(s / 60)} phút ${String(s % 60).padStart(2, '0')} giây`;

app.get('/api/admin/results', requireAdmin, (req, res) => {
  const list = db.results.slice().reverse().map(({ details, ...r }) => r);
  res.json(list);
});
app.get('/api/admin/results/stats', requireAdmin, (req, res) => {
  const rs = db.results;
  const total = rs.length;
  const passed = rs.filter((r) => r.passed).length;
  const avg = total ? rs.reduce((n, r) => n + r.score / (r.total || 1), 0) / total : 0;
  const byQ = new Map();
  for (const r of rs) for (const d of r.details || []) {
    const e = byQ.get(d.qid) || { text: d.text, wrong: 0, total: 0 };
    e.total++;
    if (!d.correct) e.wrong++;
    byQ.set(d.qid, e);
  }
  const mostWrong = [...byQ.values()].filter((e) => e.wrong > 0).sort((a, b) => b.wrong / b.total - a.wrong / a.total || b.wrong - a.wrong).slice(0, 10);
  res.json({
    total,
    passed,
    passRate: total ? passed / total : 0,
    avgPercent: avg,
    mostWrong
  });
});
app.get('/api/admin/results/export', requireAdmin, wrap(async (req, res) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Ket qua');
  ws.columns = [
    { header: 'STT', key: 'i', width: 6 },
    { header: 'Họ và tên', key: 'name', width: 30 },
    { header: 'Năm sinh', key: 'birthYear', width: 12 },
    { header: 'Điểm', key: 'score', width: 8 },
    { header: 'Tổng số câu', key: 'total', width: 12 },
    { header: 'Kết quả', key: 'passed', width: 12 },
    { header: 'Thời gian làm bài', key: 'dur', width: 20 },
    { header: 'Thời điểm nộp', key: 'at', width: 22 }
  ];
  headerStyle(ws);
  db.results.forEach((r, i) => ws.addRow({ i: i + 1, name: r.name, birthYear: r.birthYear || '', score: r.score, total: r.total, passed: r.passed ? 'Đạt' : 'Chưa đạt', dur: fmtDur(r.durationSec), at: fmtDate(r.submittedAt) }));
  await sendWorkbook(res, wb, 'Ket-qua-bai-kiem-tra.xlsx');
}));
app.delete('/api/admin/results/:id', requireAdmin, wrap(async (req, res) => {
  const i = db.results.findIndex((r) => r.id === req.params.id);
  if (i < 0) return fail(res, 'Không tìm thấy kết quả', 404);
  db.results.splice(i, 1);
  await saveAndSync();
  res.json({ ok: true });
}));
app.post('/api/admin/results/delete-all', requireAdmin, wrap(async (req, res) => {
  db.results.length = 0;
  await saveAndSync();
  res.json({ ok: true });
}));

/* ------------------------------------------------------------------ */
/* Quản trị: sao lưu & khôi phục dữ liệu                              */
/* ------------------------------------------------------------------ */
app.get('/api/admin/backup', requireAdmin, (req, res) => {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: db.settings,
    laws: db.laws,
    questions: db.questions,
    results: db.results,
    images: db.images || {}
  };
  const dateStr = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="vycsc-backup-${dateStr}.json"`);
  res.send(JSON.stringify(payload, null, 2));
});

app.post('/api/admin/restore', requireAdmin, docUpload.single('file'), wrap(async (req, res) => {
  let rawObj = null;
  if (req.file) {
    rawObj = JSON.parse(req.file.buffer.toString('utf8').replace(/^\uFEFF/, ''));
  } else if (req.body && typeof req.body === 'object' && Object.keys(req.body).length) {
    rawObj = req.body;
  } else {
    return fail(res, 'Vui lòng chọn file sao lưu (.json)');
  }
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) {
    return fail(res, 'File sao lưu không đúng định dạng', 422);
  }
  const hasAny = ['settings', 'laws', 'questions', 'results', 'images'].some((k) => rawObj[k] !== undefined);
  if (!hasAny) {
    return fail(res, 'File sao lưu không chứa dữ liệu hợp lệ của hệ thống', 422);
  }
  if (rawObj.settings && typeof rawObj.settings === 'object') {
    db.settings = Object.assign({}, JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), rawObj.settings);
    db.settings.quiz = Object.assign({}, DEFAULT_SETTINGS.quiz, rawObj.settings.quiz || {});
  }
  if (Array.isArray(rawObj.laws)) db.laws = rawObj.laws;
  if (Array.isArray(rawObj.questions)) db.questions = rawObj.questions;
  if (Array.isArray(rawObj.results)) db.results = rawObj.results;
  if (rawObj.images && typeof rawObj.images === 'object') db.images = rawObj.images;
  db.sessions = {};
  markCloudReadyForRestore();
  await saveAndSync();
  res.json({ ok: true, laws: db.laws.length, questions: db.questions.length, results: db.results.length });
}));

/* ------------------------------------------------------------------ */
/* File tĩnh + xử lý lỗi                                                */
/* ------------------------------------------------------------------ */
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', index: false }));
app.get('/uploads/:name', (req, res, next) => {
  const img = db.images && db.images[path.basename(req.params.name)];
  if (!img || !img.data) return next();
  res.setHeader('Content-Type', img.mime || 'application/octet-stream');
  res.setHeader('Cache-Control', 'public, max-age=604800');
  res.send(Buffer.from(img.data, 'base64'));
});
app.get('/admin', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, '..', 'public', 'admin.html'));
});
app.use(express.static(path.join(__dirname, '..', 'public'), {
  maxAge: 0,
  etag: true,
  extensions: ['html'],
  setHeaders: (res, filePath) => {
    if (/\.(html|js|css)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    }
  }
}));
app.use('/api', (req, res) => fail(res, 'Không tìm thấy', 404));
app.use((req, res) => res.status(404).sendFile(path.join(__dirname, '..', 'public', 'index.html')));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return fail(res, err.code === 'LIMIT_FILE_SIZE' ? 'File quá lớn' : 'Lỗi tải file: ' + err.message);
  }
  if (err.type === 'entity.parse.failed') return fail(res, 'Dữ liệu gửi lên không hợp lệ');
  if (err.type === 'entity.too.large') return fail(res, 'Dữ liệu quá lớn');
  if (err.isUser) return fail(res, err.message, 422);
  if (err instanceof SyntaxError) return fail(res, 'File JSON không hợp lệ: ' + err.message);
  console.error(err);
  fail(res, 'Có lỗi xảy ra trên máy chủ', 500);
});

module.exports = app;

if (require.main === module) {
  ready.then(() => {
    ensureAdmin();
    app.listen(PORT, () => console.log(`VYCSC chạy tại http://localhost:${PORT}  (quản trị: http://localhost:${PORT}/admin)`));
  });
}
