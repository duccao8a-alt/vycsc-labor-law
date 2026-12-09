'use strict';
/**
 * Kho dữ liệu dạng file JSON, tự động đồng bộ lên đám mây miễn phí (Upstash Redis hoặc GitHub Gist)
 * khi cấu hình biến môi trường, giúp cố định toàn bộ dữ liệu (kết quả, giao diện, logo, banner,
 * văn bản, câu hỏi, tài khoản) khi cập nhật code hoặc khởi động lại máy chủ.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');

try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); } catch (_) {}

const DEFAULT_SETTINGS = {
  siteName: 'Nội quy lao động',
  orgName: 'Trung tâm Hỗ trợ thanh thiếu nhi Việt Nam',
  heroKicker: 'TRUNG TÂM HỖ TRỢ THANH THIẾU NHI VIỆT NAM (VYCSC)',
  heroTitle: 'Nội quy lao động',
  heroSubtitle: 'Tra cứu nhanh các quy định về Luật Lao động và làm bài kiểm tra trực tuyến.',
  lookupTitle: 'TRA CỨU',
  lookupDesc: 'Tra cứu thông tin Luật Lao động',
  quizTitle: 'BÀI KIỂM TRA',
  footerText:
    'Nội dung tra cứu Luật Lao động và Nội quy lao động – Trung tâm Hỗ trợ thanh thiếu nhi Việt Nam (VYCSC). Căn cứ chính thức theo văn bản gốc.',
  logo: '',
  heroImage: '',
  primaryColor: '#1c3f73',
  accentColor: '#237a57',
  quiz: {
    enabled: true,
    numQuestions: 10,
    durationMinutes: 15,
    passScore: 7,
    shuffleQuestions: true,
    shuffleOptions: true
  }
};

function freshDb() {
  return {
    version: 1,
    secret: crypto.randomBytes(32).toString('hex'),
    admin: null, // { username, hash, mustChange }
    settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
    laws: [], // [{id,title,fileName,uploadedAt,sections:[{id,title,articles:[{id,title,content}]}]}]
    questions: [], // [{id,text,options:[...],correct:0..n-1,explanation,reference}]
    results: [],
    sessions: {},
    images: {} // { [filename]: { mime, data: base64 } }
  };
}

function storageMode() {
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) return 'upstash';
  if (process.env.GITHUB_GIST_TOKEN && process.env.GITHUB_GIST_ID) return 'gist';
  return 'local';
}

const db = freshDb();

function restoreUploadsToDisk() {
  if (!db.images || typeof db.images !== 'object') return;
  try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); } catch (_) {}
  for (const [name, img] of Object.entries(db.images)) {
    if (!img || !img.data) continue;
    const safeName = path.basename(name);
    const target = path.join(UPLOAD_DIR, safeName);
    try {
      if (!fs.existsSync(target)) {
        fs.writeFileSync(target, Buffer.from(img.data, 'base64'));
      }
    } catch (_) {}
  }
}

function mergeIntoDb(raw) {
  if (!raw || typeof raw !== 'object') return;
  const base = freshDb();
  for (const k of Object.keys(base)) {
    db[k] = raw[k] !== undefined ? raw[k] : base[k];
  }
  db.settings = Object.assign({}, base.settings, raw.settings || {});
  db.settings.quiz = Object.assign({}, base.settings.quiz, (raw.settings && raw.settings.quiz) || {});
  if (!Array.isArray(db.laws)) db.laws = [];
  if (!Array.isArray(db.questions)) db.questions = [];
  if (!Array.isArray(db.results)) db.results = [];
  if (!db.sessions || typeof db.sessions !== 'object') db.sessions = {};
  if (!db.images || typeof db.images !== 'object') db.images = {};
  restoreUploadsToDisk();
}

// Đọc dữ liệu cục bộ nếu có
try {
  const localRaw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  mergeIntoDb(localRaw);
} catch (e) {
  if (e.code !== 'ENOENT') {
    try { fs.copyFileSync(DB_FILE, DB_FILE + '.broken-' + Date.now()); } catch (_) {}
    console.error('Không đọc được db.json, tạo dữ liệu mới. Đã sao lưu file cũ.', e.message);
  }
}

/* ------------------------------------------------------------------ */
/* Đồng bộ đám mây miễn phí (Upstash Redis REST / GitHub Gist)        */
/* ------------------------------------------------------------------ */
const UPSTASH_KEY = process.env.UPSTASH_REDIS_KEY || 'vycsc_db_v1';
const UPSTASH_IMG_PREFIX = UPSTASH_KEY + ':img:';
const GIST_FILE = 'vycsc-db.json';

// Bảo vệ chống ghi đè dữ liệu trống lên đám mây nếu lần tải ban đầu bị lỗi mạng
let cloudLoaded = storageMode() === 'local';

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function upstashCmd(cmd) {
  const url = process.env.UPSTASH_REDIS_REST_URL.replace(/\/+$/, '');
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + process.env.UPSTASH_REDIS_REST_TOKEN,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(cmd)
  });
  if (!res.ok) throw new Error('Upstash HTTP ' + res.status);
  return res.json();
}

async function loadFromCloudOnce() {
  const mode = storageMode();
  if (mode === 'local') return true;
  if (mode === 'upstash') {
    const data = await upstashCmd(['GET', UPSTASH_KEY]);
    if (data && typeof data.result === 'string' && data.result.trim()) {
      const parsed = JSON.parse(data.result);
      // Tải các ảnh được tách riêng (để tránh vượt giới hạn kích thước lệnh của Upstash Free)
      if (parsed && parsed._splitImages && Array.isArray(parsed._splitImages)) {
        const imgs = Object.assign({}, parsed.images || {});
        for (const name of parsed._splitImages) {
          try {
            const ir = await upstashCmd(['GET', UPSTASH_IMG_PREFIX + name]);
            if (ir && typeof ir.result === 'string' && ir.result.trim()) {
              imgs[name] = JSON.parse(ir.result);
            }
          } catch (e) {
            console.error('Không tải được ảnh từ Upstash:', name, e.message);
          }
        }
        parsed.images = imgs;
        delete parsed._splitImages;
      }
      mergeIntoDb(parsed);
      try { writeNowLocal(); } catch (_) {}
      console.log('Đã tải dữ liệu từ Upstash Redis.');
    }
    return true;
  }
  if (mode === 'gist') {
    const id = encodeURIComponent(process.env.GITHUB_GIST_ID.trim());
    const headers = {
      Authorization: 'Bearer ' + process.env.GITHUB_GIST_TOKEN,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'vycsc-web'
    };
    const res = await fetch('https://api.github.com/gists/' + id, { headers });
    if (!res.ok) throw new Error('GitHub Gist HTTP ' + res.status);
    const gist = await res.json();
    const file = gist && gist.files && gist.files[GIST_FILE];
    if (file) {
      let content = typeof file.content === 'string' ? file.content : '';
      // Nếu file > 1MB, GitHub API sẽ cắt ngắn content và đặt truncated = true -> tải bản đầy đủ qua raw_url
      if (file.truncated && file.raw_url) {
        const rawRes = await fetch(file.raw_url, { headers: { Authorization: headers.Authorization, 'User-Agent': 'vycsc-web' } });
        if (!rawRes.ok) throw new Error('GitHub Gist raw HTTP ' + rawRes.status);
        content = await rawRes.text();
      }
      if (content.trim() && content.trim() !== '{}') {
        mergeIntoDb(JSON.parse(content));
        try { writeNowLocal(); } catch (_) {}
        console.log('Đã tải dữ liệu từ GitHub Gist.');
      }
    }
    return true;
  }
  return true;
}

async function loadFromCloud() {
  const mode = storageMode();
  if (mode === 'local') { cloudLoaded = true; return; }
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await loadFromCloudOnce();
      cloudLoaded = true;
      return;
    } catch (e) {
      console.error(`Không tải được dữ liệu từ đám mây (lần ${attempt}/3):`, e.message);
      if (attempt < 3) await wait(attempt * 1200);
    }
  }
  console.error('Cảnh báo: Không kết nối được đám mây khi khởi động; tạm khoá ghi đè đám mây để bảo vệ dữ liệu cũ.');
}

let cloudInFlight = null;
let cloudDirty = false;

async function pushCloudNow() {
  const mode = storageMode();
  if (mode === 'local') return;
  if (!cloudLoaded) {
    // Thử tải lại một lần trước khi cho phép ghi để tuyệt đối không ghi đè mất dữ liệu cũ
    try {
      await loadFromCloudOnce();
      cloudLoaded = true;
    } catch (e) {
      console.error('Bỏ qua ghi đám mây vì chưa đồng bộ được dữ liệu gốc:', e.message);
      return;
    }
  }
  if (mode === 'upstash') {
    const imgNames = Object.keys(db.images || {});
    for (const name of imgNames) {
      const img = db.images[name];
      if (!img || !img.data) continue;
      await upstashCmd(['SET', UPSTASH_IMG_PREFIX + name, JSON.stringify(img)]);
    }
    const slim = Object.assign({}, db, { images: {}, _splitImages: imgNames });
    await upstashCmd(['SET', UPSTASH_KEY, JSON.stringify(slim)]);
  } else if (mode === 'gist') {
    const id = encodeURIComponent(process.env.GITHUB_GIST_ID.trim());
    const payload = JSON.stringify(db);
    const res = await fetch('https://api.github.com/gists/' + id, {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer ' + process.env.GITHUB_GIST_TOKEN,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'vycsc-web'
      },
      body: JSON.stringify({ files: { [GIST_FILE]: { content: payload } } })
    });
    if (!res.ok) throw new Error('GitHub Gist PATCH HTTP ' + res.status);
  }
}

function flushCloud() {
  if (storageMode() === 'local') return Promise.resolve();
  if (cloudInFlight) {
    cloudDirty = true;
    return cloudInFlight;
  }
  cloudDirty = false;
  cloudInFlight = (async () => {
    try {
      do {
        cloudDirty = false;
        await pushCloudNow();
      } while (cloudDirty);
    } catch (e) {
      console.error('Lỗi đồng bộ dữ liệu lên đám mây:', e.message);
    } finally {
      cloudInFlight = null;
    }
  })();
  return cloudInFlight;
}

let cloudTimer = null;
function scheduleCloudSave() {
  if (storageMode() === 'local') return;
  if (cloudTimer) return;
  cloudTimer = setTimeout(() => {
    cloudTimer = null;
    flushCloud();
  }, 300);
}

const ready = storageMode() === 'local' ? Promise.resolve() : loadFromCloud();

/* ------------------------------------------------------------------ */
/* Ghi file cục bộ an toàn                                             */
/* ------------------------------------------------------------------ */
let saveTimer = null;
function writeNowLocal() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}
function writeNow() {
  writeNowLocal();
}
function save() {
  scheduleCloudSave();
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try { writeNow(); } catch (e) { console.error('Lỗi ghi dữ liệu:', e); }
  }, 150);
}
function saveSync() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try { writeNow(); } catch (e) { console.error('Lỗi ghi dữ liệu:', e); }
  if (cloudTimer) { clearTimeout(cloudTimer); cloudTimer = null; }
  return flushCloud();
}
async function saveAndSync() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try { writeNow(); } catch (e) { console.error('Lỗi ghi dữ liệu:', e); }
  if (cloudTimer) { clearTimeout(cloudTimer); cloudTimer = null; }
  await flushCloud();
}

function markCloudReadyForRestore() {
  cloudLoaded = true;
}

process.on('exit', () => { try { if (saveTimer) writeNow(); } catch (_) {} });
let shuttingDown = false;
async function gracefulShutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    writeNow();
  } catch (_) {}
  try {
    if (cloudTimer) { clearTimeout(cloudTimer); cloudTimer = null; }
    if (storageMode() !== 'local' && cloudLoaded) {
      await Promise.race([flushCloud(), wait(4500)]);
    }
  } catch (_) {}
  process.exit(0);
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, gracefulShutdown);

const uid = (n = 8) => crypto.randomBytes(n).toString('hex');

module.exports = {
  db,
  save,
  saveSync,
  saveAndSync,
  uid,
  DATA_DIR,
  UPLOAD_DIR,
  DEFAULT_SETTINGS,
  ready,
  storageMode,
  mergeIntoDb,
  flushCloud,
  markCloudReadyForRestore
};
