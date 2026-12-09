'use strict';
/**
 * Đọc nội dung từ file tải lên: Word (.docx), PDF, Excel (.xlsx), CSV, TXT, JSON.
 * - parseLawFile: file văn bản luật -> các mục (chương/phần) và điều.
 * - parseQuestionFile: file câu hỏi -> danh sách câu trắc nghiệm A/B/C.
 */
const path = require('path');
const mammoth = require('mammoth');
const pdfParse = require('pdf-parse/lib/pdf-parse.js');
const ExcelJS = require('exceljs');
const { uid } = require('./store');

class UserError extends Error {}
UserError.prototype.isUser = true;
const friendly = (ext) => (e) => {
  if (e && e.isUser) throw e;
  if (e instanceof SyntaxError) throw new UserError('File JSON không hợp lệ: ' + e.message);
  throw new UserError('Không đọc được file. File có thể bị hỏng hoặc sai định dạng (' + (ext || 'không rõ') + ').');
};

const norm = (s) =>
  String(s == null ? '' : s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const clean = (s) => String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim();
const stripBom = (s) => s.replace(/^\uFEFF/, '');

/* ------------------------------------------------------------------ */
/* Đọc file thành văn bản / bảng                                        */
/* ------------------------------------------------------------------ */

function extOf(name) {
  return path.extname(String(name || '')).toLowerCase();
}

function decodeFileName(name) {
  // multer đọc tên file theo latin1, đổi lại sang UTF-8 để giữ dấu tiếng Việt
  try { return Buffer.from(name, 'latin1').toString('utf8'); } catch (_) { return name; }
}

async function fileToText(file) {
  const ext = extOf(file.originalname);
  if (ext === '.docx') {
    const r = await mammoth.extractRawText({ buffer: file.buffer });
    return r.value;
  }
  if (ext === '.pdf') {
    const r = await pdfParse(file.buffer);
    return joinPdfLines(r.text);
  }
  if (ext === '.txt' || ext === '.md') {
    return stripBom(file.buffer.toString('utf8'));
  }
  if (ext === '.doc') {
    throw new UserError('Chưa đọc được file .doc cũ. Vui lòng mở bằng Word, chọn "Lưu thành" và lưu lại dạng .docx rồi tải lên.');
  }
  throw new UserError('Định dạng file không được hỗ trợ: ' + (ext || '(không có đuôi)'));
}

const STRUCT_LINE = /^(Điều|ĐIỀU|Chương|CHƯƠNG|Mục|MỤC|Phần|PHẦN|Câu|CÂU)\s+[\dIVXLC]+|^(\d+|[a-zđ])[.)]\s|^[-•–]\s/;
const STANDALONE_PAGE_RE = /^(?:(?:Trang|TRANG|Page)\s*\d{1,4}(?:\s*\/\s*\d{1,4})?|\d{1,4}|[-–—]\s*\d{1,4}\s*[-–—]|\(\s*\d{1,4}\s*\))$/;
const TOC_HEADING_RE = /^MỤC\s+LỤC(?:\s*\(tiếp(?:\s+theo)?\))?\s*:?$/i;
const CITATION_PAREN_RE = /^\(\s*Điều\s+\d+[^)]*\)\s*\.?$/i;
const TRAILING_CITATION_RE = /\s*\(\s*Điều\s+\d+[^)]*\)\s*\.?$/i;
const LABEL_LINE_RE = /^\p{Lu}[^:.!?]{1,42}:\s+\S/u;

// PDF thường ngắt dòng giữa câu và xen số trang: bỏ số trang đứng riêng và nối các dòng cùng đoạn.
function joinPdfLines(text) {
  const lines = text
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !STANDALONE_PAGE_RE.test(l));
  const out = [];
  for (const line of lines) {
    const prev = out[out.length - 1];
    const shouldJoin =
      prev &&
      !/[.:;!?…]$/.test(prev) &&
      !STRUCT_LINE.test(prev) &&
      !STRUCT_LINE.test(line) &&
      !TOC_HEADING_RE.test(prev) &&
      !TOC_HEADING_RE.test(line) &&
      !CITATION_PAREN_RE.test(line) &&
      !LABEL_LINE_RE.test(line) &&
      !line.startsWith('|') &&
      !prev.startsWith('|') &&
      prev.length >= 20;
    if (shouldJoin) {
      out[out.length - 1] = prev + ' ' + line;
    } else {
      out.push(line);
    }
  }
  return out.join('\n');
}

function parseCsv(text) {
  text = stripBom(text);
  const first = text.split(/\r?\n/, 1)[0] || '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  for (const ch of first) if (counts[ch] !== undefined) counts[ch]++;
  const delim = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  const rows = [];
  let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') inQ = false;
      else cell += c;
    } else if (c === '"') inQ = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

function cellToText(cell) {
  if (!cell || cell.value == null) return '';
  const v = cell.value;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text || '').join('');
    if (v.result !== undefined && v.result !== null) return String(v.result);
    if (typeof v.text === 'string') return v.text;
  }
  try { return cell.text || ''; } catch (_) { return ''; }
}

function sheetToRows(ws) {
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (r) => {
    const arr = [];
    for (let i = 1; i <= r.cellCount; i++) arr.push(cellToText(r.getCell(i)));
    rows.push(arr);
  });
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

async function fileToRows(file) {
  const ext = extOf(file.originalname);
  if (ext === '.csv') return parseCsv(file.buffer.toString('utf8'));
  if (ext === '.xlsx') {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer);
    let bestStructured = null;
    let bestLargest = null;
    wb.eachSheet((ws) => {
      const rows = sheetToRows(ws);
      if (!rows.length) return;
      const layout = detectRowLayout(rows);
      if (layout.headerRow >= 0 && (!bestStructured || rows.length > bestStructured.length)) {
        bestStructured = rows;
      }
      if (!bestLargest || rows.length > bestLargest.length) {
        bestLargest = rows;
      }
    });
    return bestStructured || bestLargest || [];
  }
  if (ext === '.xls') {
    throw new UserError('Chưa đọc được file .xls cũ. Vui lòng mở bằng Excel, chọn "Lưu thành" và lưu dạng .xlsx rồi tải lên.');
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* VĂN BẢN LUẬT                                                         */
/* ------------------------------------------------------------------ */

const CHAPTER_RE = /^(CHƯƠNG|Chương|PHẦN|Phần|MỤC|Mục)\s+([IVXLCDM]+|\d+)\b\s*[.:\-–]?\s*(.*)$/;
const ARTICLE_STRICT = /^(Điều|ĐIỀU)\s+(\d+[a-z]?)\s*[.:\-–]\s*(.*)$/;
const ARTICLE_LOOSE = /^(Điều|ĐIỀU)\s+(\d+[a-z]?)\s+(\p{Lu}.{0,150})$/u;
const QNA_QUESTION_RE = /^(Câu\s+)?(\d{1,3})\s*[.)]\s+(.+\?)$/i;
const QNA_START_RE = /^(Câu\s+)?(\d{1,3})\s*[.)]\s+(.{8,160})$/i;
const KEEP_NUM_AFTER_RE = /\b(?:năm|tháng|ngày|giờ|phút|tuần|lần|tuổi|số|mục|phần|chương|điều|khoản|điểm|loại|bước|nhóm|cấp|mức|bậc|tầng|hạng|câu|phụ lục)\s+\d{1,3}$/i;
const DOC_CODE_TAIL_RE = /(?:NĐ|QĐ|TT|CV|KH|BC|TB|HD|HĐ|NQ|CT|KL|PL|VB)\d{1,3}$/i;

function isMostlyUpper(s) {
  const letters = s.replace(/[^\p{L}]/gu, '');
  return letters.length > 2 && letters === letters.toUpperCase();
}

function stripTrailingPageNum(line) {
  let s = String(line || '').trim();
  let hadPage = false;
  // 1. Dấu chấm dẫn mục lục: "Phần 1. Giờ làm việc ........ 8"
  const r1 = s.replace(/\s*(?:\.{2,}|…+)\s*\d{1,4}$/, '').trim();
  if (r1 !== s) { s = r1; hadPage = true; }
  // 2. Dấu ? kèm số trang (dính liền hoặc cách khoảng trắng): "nghỉ phép bao nhiêu ngày?13" / "...? 13"
  const r2 = s.replace(/\?\s*\d{1,3}$/, '?').trim();
  if (r2 !== s) { s = r2; hadPage = true; }
  // 3. Số trang dính liền ngay sau chữ cái hoặc dấu đóng ngoặc (không có dấu cách): "Giờ làm việc8", "việc riêng13"
  if (!DOC_CODE_TAIL_RE.test(s) && /(?:\p{L}{2,}|[)!»"”’])\d{1,3}$/u.test(s)) {
    const r3 = s.replace(/(\p{L}{2,}|[)!»"”’])\d{1,3}$/u, '$1').trim();
    if (r3 !== s) { s = r3; hadPage = true; }
  }
  // 4. Tiêu đề Chương/Phần có dấu cách rồi đến số trang ở cuối: "Phần 1. Giờ làm việc 8"
  const cm = CHAPTER_RE.exec(s);
  if (cm && cm[3] && !KEEP_NUM_AFTER_RE.test(s) && /\p{L}\s+\d{1,3}$/u.test(s)) {
    const r4 = s.replace(/\s+\d{1,3}$/, '').trim();
    if (r4 !== s) { s = r4; hadPage = true; }
  }
  return { text: s, hadPage };
}

function isLikelyTocLine(rawLine) {
  if (TOC_HEADING_RE.test(rawLine) || STANDALONE_PAGE_RE.test(rawLine)) return true;
  const info = stripTrailingPageNum(rawLine);
  if (info.hadPage) return true;
  if (QNA_QUESTION_RE.test(info.text) && info.text.length < 160) return true;
  return false;
}

function stripTocBlocks(rawLines) {
  const out = [];
  let inToc = false;
  let tocCount = 0;
  const tocChapterKeys = new Set();

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    if (STANDALONE_PAGE_RE.test(raw)) continue;

    if (TOC_HEADING_RE.test(raw)) {
      inToc = true;
      continue;
    }

    if (inToc) {
      const info = stripTrailingPageNum(raw);
      const isChap = CHAPTER_RE.test(info.text) && info.text.length < 200;
      const isArt = ARTICLE_STRICT.test(info.text);

      // Kết thúc mục lục khi gặp Chương/Phần không có số trang và (đã thấy trong mục lục hoặc dòng sau là nội dung thật)
      if ((isChap || isArt) && !info.hadPage) {
        const key = norm(info.text);
        const nextRaw = rawLines[i + 1] || '';
        const nextInfo = stripTrailingPageNum(nextRaw);
        const nextIsToc = nextInfo.hadPage || TOC_HEADING_RE.test(nextRaw);
        if (tocChapterKeys.has(key) || !nextIsToc) {
          inToc = false;
          out.push(raw);
          continue;
        }
      }

      // Kết thúc mục lục nếu gặp đoạn văn giải thích dài không giống dòng mục lục
      if (tocCount >= 3 && !info.hadPage && raw.length > 110 && !QNA_QUESTION_RE.test(info.text) && !QNA_START_RE.test(raw)) {
        inToc = false;
        out.push(raw);
        continue;
      }

      if (isChap) tocChapterKeys.add(norm(info.text));
      tocCount++;
      continue;
    }

    out.push(raw);
  }

  // An toàn: nếu bỏ mục lục mà không còn gì (file chỉ có mục lục), giữ lại bản đã bỏ số trang
  return out.length ? out : rawLines.filter((l) => !STANDALONE_PAGE_RE.test(l) && !TOC_HEADING_RE.test(l));
}

function parseLawText(text, fallbackTitle) {
  const rawLines = text
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const lines = stripTocBlocks(rawLines);

  const sections = [];
  let curSec = null;
  let curArt = null;

  const newSection = (title, hadPage) => {
    curSec = { id: uid(4), title, articles: [], _hadPage: !!hadPage };
    sections.push(curSec);
    curArt = null;
    return curSec;
  };
  const newArticle = (title) => {
    if (!curSec) newSection('Nội dung chính', false);
    curArt = { id: uid(4), title, content: '' };
    curSec.articles.push(curArt);
  };
  const addText = (line) => {
    if (!curArt) newArticle('Phần mở đầu');
    let cleanedLine = String(line || '').replace(/^(?:Trả lời|TRẢ LỜI)\s*[.:\-–]\s*/i, '').trim();
    if (!cleanedLine || CITATION_PAREN_RE.test(cleanedLine)) return;
    cleanedLine = cleanedLine.replace(TRAILING_CITATION_RE, '').trim();
    if (!cleanedLine) return;
    curArt.content += (curArt.content ? '\n' : '') + cleanedLine;
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    if (STANDALONE_PAGE_RE.test(rawLine) || TOC_HEADING_RE.test(rawLine)) continue;
    const stripped = stripTrailingPageNum(rawLine);
    const line = stripped.text;
    if (!line) continue;

    let m = CHAPTER_RE.exec(line);
    if (m && line.length < 200) {
      let title = line;
      let hadPage = stripped.hadPage;
      if (!m[3] && lines[i + 1]) {
        const nextSt = stripTrailingPageNum(lines[i + 1]);
        if (nextSt.text && isMostlyUpper(nextSt.text) && !ARTICLE_STRICT.test(nextSt.text) && nextSt.text.length < 150) {
          title = line + '. ' + nextSt.text;
          hadPage = hadPage || nextSt.hadPage;
          i++;
        }
      }
      // Bỏ qua tiêu đề lặp lại do header mỗi trang PDF (ví dụ "Phần 1. Giờ làm việc" lặp lại ở đầu trang tiếp theo)
      if (curSec && !hadPage && norm(curSec.title) === norm(title)) {
        continue;
      }
      newSection(title, hadPage);
      continue;
    }

    m = ARTICLE_STRICT.exec(line) || ARTICLE_LOOSE.exec(line);
    if (m) {
      newArticle('Điều ' + m[2] + (m[3] ? '. ' + m[3] : ''));
      continue;
    }

    // Trong sổ tay hỏi đáp (không chia theo Điều), tách từng câu hỏi đánh số ("1. ...?", "Câu 1. ...?") thành mục riêng và bỏ tiền tố "Câu X."
    const insideLegalArticle = curArt && /^Điều\s+\d+/i.test(curArt.title);
    if (!insideLegalArticle && line.length <= 220) {
      const qm = QNA_QUESTION_RE.exec(line);
      if (qm) {
        newArticle(qm[3]);
        continue;
      }
      // Câu hỏi PDF bị ngắt làm 2 dòng (dòng 1: "14. Năm nay chưa nghỉ...", dòng 2: "...được không?")
      const qs = QNA_START_RE.exec(line);
      if (qs && !/[.:;!?]$/.test(line) && lines[i + 1]) {
        const nextSt = stripTrailingPageNum(lines[i + 1]);
        if (nextSt.text && nextSt.text.length <= 120 && /\?$/.test(nextSt.text) && !CHAPTER_RE.test(nextSt.text) && !QNA_START_RE.test(nextSt.text)) {
          newArticle(qs[3] + ' ' + nextSt.text);
          i++;
          continue;
        }
      }
    }

    addText(line);
  }

  // Bỏ các mục trùng lặp sót lại từ Mục lục (ví dụ "Phần 1. Giờ làm việc8" đã có bản thật "Phần 1. Giờ làm việc" phía sau)
  const cleanTitleCounts = new Map();
  for (const s of sections) {
    const k = norm(s.title);
    if (!s._hadPage) cleanTitleCounts.set(k, (cleanTitleCounts.get(k) || 0) + 1);
  }
  const filteredSections = sections.filter((s) => {
    if (s._hadPage && cleanTitleCounts.has(norm(s.title))) return false;
    return true;
  });
  const activeSections = filteredSections.length ? filteredSections : sections;

  // Bỏ phần bìa / mở đầu ("Nội dung chính" -> "Phần mở đầu") nếu sau đó đã có các phần/điều thật
  const hasArticles = activeSections.some((s) => s.articles.some((a) => /^Điều |\?$/i.test(a.title)));
  if (hasArticles) {
    const first = activeSections[0];
    if (first && first.articles.length && first.articles[0].title === 'Phần mở đầu') {
      const pre = first.articles[0];
      const isCoverSection = norm(first.title) === 'noi dung chinh' && first.articles.length === 1 && activeSections.length > 1;
      if (isCoverSection || (pre.content.length < 400 && !/^Điều /.test(pre.title))) {
        first.articles.shift();
        if (!first.articles.length) activeSections.shift();
      } else {
        pre.title = 'Phần mở đầu';
      }
    }
  }

  // Không tìm thấy "Điều" hoặc câu hỏi sổ tay: thử tách theo tiêu đề đánh số (1., 2., I., II....)
  if (!hasArticles && activeSections.length <= 1) {
    const headingRe = /^((?:[IVX]+|\d+)[.)])\s+(\S.{0,120})$/;
    const only = [];
    let art = null;
    for (const rawLine of lines) {
      if (STANDALONE_PAGE_RE.test(rawLine) || TOC_HEADING_RE.test(rawLine)) continue;
      const line = stripTrailingPageNum(rawLine).text;
      if (!line) continue;
      const hm = headingRe.exec(line);
      if (hm && (isMostlyUpper(hm[2]) || !/[.;,:]$/.test(hm[2]))) {
        art = { id: uid(4), title: line, content: '' };
        only.push(art);
      } else {
        if (!art) { art = { id: uid(4), title: 'Phần mở đầu', content: '' }; only.push(art); }
        art.content += (art.content ? '\n' : '') + line;
      }
    }
    if (only.length > 1) {
      return [{ id: uid(4), title: fallbackTitle || 'Nội dung chính', articles: only }];
    }
  }

  const result = activeSections
    .filter((s) => s.articles.length)
    .map(({ _hadPage, ...s }) => s);
  if (!result.length) throw new UserError('File không có nội dung văn bản để đọc.');
  return result;
}

/* ---- JSON (định dạng nội dung đã soạn sẵn) ---- */

const pick = (o, keys) => {
  for (const k of keys) if (o && o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k];
  return undefined;
};

function valueToLines(v) {
  if (v == null || v === '') return [];
  if (Array.isArray(v)) {
    if (v.length && typeof v[0] === 'object' && !Array.isArray(v[0])) {
      const keys = Object.keys(v[0]);
      const out = ['| ' + keys.join(' | ') + ' |'];
      for (const r of v) out.push('| ' + keys.map((k) => clean(typeof r[k] === 'object' ? JSON.stringify(r[k]) : r[k])).join(' | ') + ' |');
      return out;
    }
    if (v.length && Array.isArray(v[0])) return v.map((r) => '| ' + r.map(clean).join(' | ') + ' |');
    return v.map((x) => '- ' + clean(x));
  }
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `- ${k}: ${typeof x === 'object' ? JSON.stringify(x) : clean(x)}`);
  return String(v).split('\n').map((s) => s.trim()).filter(Boolean);
}

function jsonItemToArticle(it, idx) {
  if (typeof it === 'string') return { id: uid(4), title: 'Mục ' + (idx + 1), content: it };
  const q = pick(it, ['cau_hoi', 'hoi', 'tieu_de', 'ten', 'title', 'question']);
  const rawTitle = q || pick(it, ['ten']) || 'Mục ' + (idx + 1);
  const title = clean(rawTitle).replace(/^Câu\s+\d+\s*[.:)\-–]?\s*/i, '');
  const lines = [];
  lines.push(...valueToLines(pick(it, ['tra_loi', 'noi_dung', 'content', 'answer', 'mo_ta'])));
  const bang = pick(it, ['bang', 'table']);
  if (bang) lines.push(...valueToLines(bang));
  const ct = pick(it, ['chi_tiet', 'details']);
  if (ct) lines.push(...valueToLines(Array.isArray(ct) ? ct : [ct]));
  if (it.chi_nguoi_lao_dong === true) lines.push('(Dành cho người lao động ký hợp đồng lao động)');
  const cc = pick(it, ['can_cu', 'căn_cứ']);
  if (cc) lines.push('Căn cứ: ' + cc);
  return { id: uid(4), title: clean(title), content: lines.join('\n') };
}

function parseLawJson(obj, fallbackTitle) {
  // Định dạng xuất của chính trang web này
  if (obj && Array.isArray(obj.sections)) {
    return obj.sections.map((s) => ({
      id: uid(4),
      title: clean(s.title || 'Mục'),
      articles: (s.articles || []).map((a) => ({ id: uid(4), title: clean(a.title || 'Điều'), content: String(a.content || '') }))
    }));
  }
  const sections = [];
  const parts = Array.isArray(obj) ? obj : pick(obj, ['phan', 'phần', 'parts', 'chapters', 'chuong']) || [];
  for (const p of parts) {
    const title = clean(pick(p, ['tieu_de', 'ten', 'title', 'ten_phan']) || 'Phần ' + (sections.length + 1));
    const items = pick(p, ['cau_hoi', 'cac_cau', 'cau', 'items', 'questions', 'muc', 'dieu', 'articles']) || [];
    const arts = (Array.isArray(items) ? items : []).map(jsonItemToArticle);
    const gn = pick(p, ['ghi_nho', 'note']);
    if (gn) arts.push({ id: uid(4), title: 'Ghi nhớ', content: valueToLines(gn).join('\n') });
    if (arts.length) sections.push({ id: uid(4), title, articles: arts });
  }
  if (!Array.isArray(obj) && obj) {
    const extras = [
      [['cau_hay_hoi'], 'Những câu hay hỏi nhất'],
      [['tra_nhanh'], 'Tra nhanh'],
      [['muc_ky_luat'], 'Các mức kỷ luật']
    ];
    for (const [keys, title] of extras) {
      const v = pick(obj, keys);
      if (v) sections.push({ id: uid(4), title, articles: [{ id: uid(4), title, content: valueToLines(v).join('\n') }] });
    }
  }
  if (!sections.length) throw new UserError('File JSON không đúng cấu trúc nội dung (không tìm thấy các phần/câu).');
  return sections;
}

async function parseLawFile(file, title) {
  const ext = extOf(file.originalname);
  try {
    return await parseLawFileInner(file, title, ext);
  } catch (e) { friendly(ext)(e); }
}

async function parseLawFileInner(file, title, ext) {
  const baseTitle = title || path.basename(file.originalname, ext);
  if (ext === '.json') {
    const obj = JSON.parse(stripBom(file.buffer.toString('utf8')));
    return { title: baseTitle, sections: parseLawJson(obj, baseTitle) };
  }
  const text = await fileToText(file);
  if (!text.trim()) throw new UserError('Không đọc được chữ trong file này (nếu là PDF dạng ảnh scan thì cần chuyển sang file có chữ).');
  return { title: baseTitle, sections: parseLawText(text, baseTitle) };
}

/* ------------------------------------------------------------------ */
/* NGÂN HÀNG CÂU HỎI                                                    */
/* ------------------------------------------------------------------ */

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const MIN_OPTIONS = 3;
const MAX_OPTIONS = 6;

function correctFromToken(tok, options) {
  const t = clean(tok);
  if (!t) return -1;
  const maxL = Math.min(MAX_OPTIONS, options.length || MAX_OPTIONS);
  const mm = /^([A-Fa-f])\b/.exec(t);
  if (mm && (t.length === 1 || /^[A-Fa-f][\s.):\-]/.test(t))) {
    const idx = LETTERS.indexOf(mm[1].toUpperCase());
    if (idx >= 0 && idx < maxL) return idx;
  }
  if (/^[1-6]$/.test(t)) {
    const idx = +t - 1;
    if (idx >= 0 && idx < maxL) return idx;
  }
  const idx = options.findIndex((o) => norm(o) === norm(t));
  return idx;
}

function makeQuestion({ text, options, correctToken, correct, explanation, reference }, trim) {
  text = clean(text);
  options = (options || []).map(clean).filter((o) => o !== '');
  if (!text) return { error: 'Thiếu nội dung câu hỏi' };
  let ci = correct !== undefined ? correct : correctFromToken(correctToken, options);
  if (options.length < MIN_OPTIONS) return { error: 'Cần ít nhất 3 đáp án (A, B, C...)' };
  if (options.length > MAX_OPTIONS) {
    if (ci < 0 || ci >= options.length) return { error: 'Không xác định được đáp án đúng' };
    const wrong = options.filter((_, i) => i !== ci).slice(0, MAX_OPTIONS - 1);
    const rightText = options[ci];
    options = [rightText, ...wrong];
    ci = 0;
  }
  if (trim && options.length > 3) {
    if (ci < 0 || ci >= options.length) return { error: 'Không xác định được đáp án đúng' };
    const wrong = options.filter((_, i) => i !== ci).slice(0, 2);
    const rightText = options[ci];
    options = [rightText, ...wrong];
    ci = 0;
  }
  if (ci < 0 || ci >= options.length) {
    const allowed = LETTERS.slice(0, options.length).join(', ');
    return { error: `Không xác định được đáp án đúng (cần ghi ${allowed})` };
  }
  return {
    q: {
      id: uid(6),
      text,
      options,
      correct: ci,
      explanation: clean(explanation),
      reference: clean(reference)
    }
  };
}

function headerMap(row) {
  const map = { wrongs: [] };
  const letterCols = {};
  row.forEach((h, i) => {
    const n = norm(h);
    if (!n) return;
    if (map.correct === undefined && /^(dap an dung|phuong an dung|cau tra loi dung|tra loi dung|dap an chinh xac|dap an dung nhat|dap an|correct|answer|key|dung)$/.test(n)) {
      map.correct = i;
    } else if (map.correct === undefined && /(dap an dung|phuong an dung|tra loi dung|(?:dap an|phuong an|lua chon)\s*[a-f]?\s*\(\s*dung\s*\))/.test(n)) {
      map.correct = i;
    } else if (/^(dap an sai|phuong an sai|phuong an nhieu|dap an nhieu|dap an khac|pa sai|pa nhieu|nhieu|sai|lua chon sai|phuong an khac|distractor|wrong)\b/.test(n) || /\b(sai|nhieu|khac)\s*\d+$/.test(n)) {
      map.wrongs.push(i);
    } else if (/^(phuong an|dap an|lua chon|pa)\s*[1-6]$/.test(n)) {
      map.wrongs.push(i);
    } else if (map.text === undefined && /^(cau hoi|noi dung|noi dung cau hoi|question|cau|de bai)$/.test(n)) {
      map.text = i;
    } else if (map.text === undefined && /\bcau hoi\b/.test(n) && !/^ma\b/.test(n)) {
      map.text = i;
    } else if (/^(?:(?:dap an|phuong an|lua chon|pa)\s*)?([a-f])$/.test(n)) {
      const m = /([a-f])$/.exec(n);
      if (m && letterCols[m[1]] === undefined) letterCols[m[1]] = i;
    } else if (/giai thich|explanation|ghi chu|loi giai|trich dan/.test(n)) {
      if (map.explanation === undefined) map.explanation = i;
    } else if (/can cu|tham chieu|nguon|reference|dieu|trang|so tay/.test(n)) {
      if (map.reference === undefined) map.reference = i;
    } else if (/^(chu de|nhom|phan|chuong|muc|linh vuc|phan loai|loai)$/.test(n)) {
      if (map.topic === undefined) map.topic = i;
    } else if (/^(ma|ma cau|ma cau hoi|id|code)$/.test(n)) {
      if (map.code === undefined) map.code = i;
    } else if (/^(stt|tt|so thu tu|#)$/.test(n)) {
      if (map.stt === undefined) map.stt = i;
    }
  });
  for (const k of ['a', 'b', 'c', 'd', 'e', 'f']) {
    if (letterCols[k] !== undefined) map[k] = letterCols[k];
  }
  return map;
}

function detectRowLayout(rows) {
  const maxScan = Math.min(rows.length, 10);
  // Kiểm tra ghi chú mẫu cố định "Cột D là đáp án đúng" ở các dòng giới thiệu đầu bảng
  let colDHint = false;
  for (let i = 0; i < Math.min(rows.length, 5); i++) {
    const joined = norm(rows[i].join(' '));
    if (/cot d la dap an dung/.test(joined) || /cot d.*dap an dung/.test(joined)) {
      colDHint = true;
      break;
    }
  }

  for (let i = 0; i < maxScan; i++) {
    const m = headerMap(rows[i]);
    const hasLetterABC = m.a !== undefined && m.b !== undefined && m.c !== undefined;

    // 1. Mẫu chuẩn có các cột A, B, C (, D, E, F) + cột Đáp án đúng (A/B/C/D...)
    if (m.text !== undefined && hasLetterABC) {
      const optCols = ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => m[k]).filter((v) => v !== undefined);
      return { mode: 'letters', headerRow: i, start: i + 1, map: m, optCols };
    }

    // 2. Mẫu cố định "Đáp án đúng ở 1 cột + các cột đáp án sai" (ví dụ: Mã | Chủ đề | Câu hỏi | Đáp án đúng | Sai 1 | Sai 2 | Sai 3)
    const otherLetters = ['b', 'c', 'd', 'e', 'f'].map((k) => m[k]).filter((v) => v !== undefined && v !== m.correct);
    const wrongCols = m.wrongs.length ? m.wrongs.slice() : (!hasLetterABC && m.a === undefined && otherLetters.length >= 2 ? otherLetters : []);
    if (m.correct !== undefined && (wrongCols.length >= 2 || (colDHint && m.correct === 3))) {
      const cols = wrongCols.slice();
      if (colDHint && m.correct === 3) {
        const reserved = new Set([m.code, m.stt, m.topic, m.text, m.correct, m.explanation, m.reference].filter((v) => v !== undefined));
        const rowLen = Math.max(rows[i].length, (rows[i + 1] && rows[i + 1].length) || 0);
        for (let c = 4; c < Math.min(rowLen, 7); c++) {
          if (!reserved.has(c) && !cols.includes(c)) cols.push(c);
        }
        cols.sort((a, b) => a - b);
      } else if (cols.length < 2) {
        const reserved = new Set([m.code, m.stt, m.topic, m.text, m.correct, m.explanation, m.reference].filter((v) => v !== undefined));
        const rowLen = Math.max(rows[i].length, (rows[i + 1] && rows[i + 1].length) || 0);
        for (let c = m.correct + 1; c < rowLen && cols.length < MAX_OPTIONS - 1; c++) {
          if (!reserved.has(c)) cols.push(c);
        }
      }
      if (m.text === undefined) {
        // Tìm cột câu hỏi nằm trước cột đáp án đúng (bỏ qua cột Mã/STT)
        const skip = new Set([m.code, m.stt, m.topic, m.reference].filter((v) => v !== undefined));
        for (let c = m.correct - 1; c >= 0; c--) {
          if (!skip.has(c)) { m.text = c; break; }
        }
        if (m.text === undefined && m.correct >= 2) m.text = m.correct - 1;
      }
      if (m.text !== undefined && cols.length >= 2) {
        return { mode: 'correct-first', headerRow: i, start: i + 1, map: m, wrongCols: cols };
      }
    }

    // 3. Có ghi chú "Cột D là đáp án đúng" và dòng này là dòng tiêu đề bắt đầu bằng Mã/STT
    if (colDHint && (m.code !== undefined || m.stt !== undefined || m.text !== undefined)) {
      const sample = rows.slice(i + 1, i + 8);
      let textCol = m.text;
      if (textCol === undefined) {
        // So sánh độ dài trung bình cột B (1) và cột C (2) để chọn đúng cột Câu hỏi
        const avgLen = (colIdx) => sample.reduce((sum, r) => sum + clean(r[colIdx]).length, 0) / Math.max(1, sample.length);
        textCol = avgLen(2) >= avgLen(1) ? 2 : 1;
      }
      const topicCol = m.topic !== undefined ? m.topic : (textCol === 2 ? 1 : undefined);
      const reserved = new Set([0, topicCol, textCol, 3, m.explanation, m.reference].filter((v) => v !== undefined));
      const rowLen = Math.max(rows[i].length, (rows[i + 1] && rows[i + 1].length) || 0);
      const wCols = [];
      for (let c = 4; c < Math.min(rowLen, 7); c++) {
        if (!reserved.has(c)) wCols.push(c);
      }
      if (wCols.length >= 2) {
        return {
          mode: 'correct-first',
          headerRow: i,
          start: i + 1,
          map: { ...m, text: textCol, topic: topicCol, correct: 3 },
          wrongCols: wCols
        };
      }
    }
  }

  // Fallback nếu không tìm thấy dòng tiêu đề:
  // Nếu có ghi chú "Cột D là đáp án đúng", bắt đầu sau dòng ghi chú
  if (colDHint) {
    let start = 0;
    for (let i = 0; i < Math.min(rows.length, 5); i++) {
      const c0 = clean(rows[i][0]);
      if (/^[A-Za-z]{0,4}\d{1,4}$/.test(c0) && clean(rows[i][3])) { start = i; break; }
      start = i + 1;
    }
    const sample = rows.slice(start, start + 6);
    const avgLen = (colIdx) => sample.reduce((sum, r) => sum + clean(r[colIdx]).length, 0) / Math.max(1, sample.length);
    const textCol = avgLen(2) >= avgLen(1) ? 2 : 1;
    const topicCol = textCol === 2 ? 1 : undefined;
    return {
      mode: 'correct-first',
      headerRow: -1,
      start,
      map: { code: 0, topic: topicCol, text: textCol, correct: 3, explanation: 7, reference: 8 },
      wrongCols: [4, 5, 6]
    };
  }

  // Mặc định cổ điển: Câu hỏi | A | B | C | Đáp án đúng | Giải thích | Căn cứ
  let map = { text: 0, correct: 4, explanation: 5, reference: 6 };
  let optCols = [1, 2, 3];
  if (rows[0] && /^\d+$/.test(clean(rows[0][0])) && rows[0].length >= 6) {
    map = { text: 1, correct: 5, explanation: 6, reference: 7 };
    optCols = [2, 3, 4];
  }
  return { mode: 'letters', headerRow: -1, start: 0, map, optCols };
}

function questionsFromRows(rows, trim) {
  const questions = [], errors = [];
  if (!rows.length) return { questions, errors: [{ row: 0, message: 'File không có dữ liệu' }] };
  const layout = detectRowLayout(rows);
  const { mode, start, map } = layout;

  for (let i = start; i < rows.length; i++) {
    const r = rows[i];
    const get = (idx) => (idx === undefined ? '' : r[idx]);
    const text = get(map.text);
    const refParts = [];
    if (map.topic !== undefined && clean(get(map.topic))) refParts.push(clean(get(map.topic)));
    if (map.reference !== undefined && clean(get(map.reference))) {
      const rv = clean(get(map.reference));
      if (!refParts.some((p) => norm(p) === norm(rv))) refParts.push(rv);
    }
    const reference = refParts.join(' – ');
    const explanation = get(map.explanation);

    let res;
    if (mode === 'correct-first') {
      const rightOpt = clean(get(map.correct));
      const wrongOpts = layout.wrongCols.map((ci) => clean(get(ci))).filter((v) => v !== '');
      // Bỏ qua dòng phân cách / ghi chú trống cuối bảng nếu không có cả đáp án đúng lẫn câu hỏi
      if (!clean(text) && !rightOpt && !wrongOpts.length) continue;
      if (!rightOpt) {
        res = { error: 'Thiếu đáp án đúng ở cột đáp án đúng' };
      } else {
        const options = [rightOpt, ...wrongOpts];
        res = makeQuestion({ text, options, correct: 0, explanation, reference }, trim);
      }
    } else {
      const options = layout.optCols.map((ci) => get(ci));
      res = makeQuestion({ text, options, correctToken: get(map.correct), explanation, reference }, trim);
    }
    if (res.error) errors.push({ row: i + 1, message: res.error, preview: clean(text).slice(0, 60) });
    else questions.push(res.q);
  }
  return { questions, errors };
}

function questionsFromText(text, trim) {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  const blocks = [];
  let cur = null;
  const qStart = /^(?:Câu|CÂU|Question)?\s*(\d+)\s*[.):]\s*(.+)$/;
  const optRe = /^(\*?)\s*([A-Fa-f])\s*[.)]\s*(.*)$/;
  const ansRe = /^(?:Đáp án(?: đúng)?|ĐÁP ÁN(?: ĐÚNG)?|Đ\/A|Answer|Key)\s*[:\-]?\s*([A-Fa-f])\b/i;
  const expRe = /^(?:Giải thích|GIẢI THÍCH|Lời giải)\s*[:\-]\s*(.*)$/i;
  const refRe = /^(?:Căn cứ|CĂN CỨ|Tham chiếu|Nguồn)\s*[:\-]\s*(.*)$/i;
  let field = 'text';
  for (const line of lines) {
    let m;
    if ((m = ansRe.exec(line)) && cur) { cur.correctToken = m[1]; field = 'done'; continue; }
    if ((m = expRe.exec(line)) && cur) { cur.explanation = m[1]; field = 'explanation'; continue; }
    if ((m = refRe.exec(line)) && cur) { cur.reference = m[1]; field = 'reference'; continue; }
    if ((m = qStart.exec(line))) {
      // Dòng bắt đầu bằng "1." chỉ coi là câu mới nếu câu hiện tại đã có đáp án hoặc chưa có câu nào
      if (!cur || cur.options.length >= 2 || field === 'done') {
        cur = { text: m[2], options: [], correctToken: '', explanation: '', reference: '' };
        blocks.push(cur);
        field = 'text';
        continue;
      }
    }
    if ((m = optRe.exec(line)) && cur) {
      const letter = m[2].toUpperCase();
      if (letter.charCodeAt(0) - 65 === cur.options.length && cur.options.length < MAX_OPTIONS) {
        cur.options.push(m[3]);
        if (m[1] === '*') cur.correctToken = letter;
        field = 'option';
        continue;
      }
    }
    if (!cur) continue;
    if (field === 'text') cur.text += ' ' + line;
    else if (field === 'option') cur.options[cur.options.length - 1] += ' ' + line;
    else if (field === 'explanation') cur.explanation += ' ' + line;
    else if (field === 'reference') cur.reference += ' ' + line;
  }
  const questions = [], errors = [];
  blocks.forEach((b, i) => {
    const res = makeQuestion(b, trim);
    if (res.error) errors.push({ row: i + 1, message: res.error, preview: clean(b.text).slice(0, 60) });
    else questions.push(res.q);
  });
  if (!blocks.length) errors.push({ row: 0, message: 'Không nhận ra câu hỏi nào. Mỗi câu cần bắt đầu bằng "Câu 1." (hoặc "1."), các đáp án "A.", "B.", "C." ("D."...) và dòng "Đáp án: B".' });
  return { questions, errors };
}

function questionsFromJson(obj, trim) {
  const arr = Array.isArray(obj) ? obj : pick(obj, ['cau_hoi', 'questions', 'ngan_hang', 'data', 'items']) || [];
  const questions = [], errors = [];
  arr.forEach((it, i) => {
    let options = pick(it, ['phuong_an', 'lua_chon', 'options', 'dap_an', 'choices']);
    if (!Array.isArray(options)) options = [it.A ?? it.a, it.B ?? it.b, it.C ?? it.c, it.D ?? it.d, it.E ?? it.e, it.F ?? it.f].filter((x) => x !== undefined);
    const rawCorrect = pick(it, ['dap_an_dung', 'correct', 'dap_an_chinh_xac', 'answer']);
    let correct;
    if (typeof rawCorrect === 'number') correct = rawCorrect >= 0 && rawCorrect < options.length && Array.isArray(pick(it, ['phuong_an', 'lua_chon', 'options', 'choices', 'dap_an'])) ? rawCorrect : rawCorrect - 1;
    const ref = pick(it, ['can_cu', 'reference', 'tham_chieu']) ||
      (it.cau_so_tay ? `Câu ${it.cau_so_tay}${it.trang_so_tay ? ', trang ' + it.trang_so_tay : ''}` : '');
    const res = makeQuestion(
      {
        text: pick(it, ['cau_hoi', 'question', 'noi_dung', 'text']),
        options,
        correct,
        correctToken: typeof rawCorrect === 'string' ? rawCorrect : '',
        explanation: pick(it, ['giai_thich', 'explanation']),
        reference: ref
      },
      trim
    );
    if (res.error) errors.push({ row: i + 1, message: res.error, preview: clean(pick(it, ['cau_hoi', 'question', 'text']) || '').slice(0, 60) });
    else questions.push(res.q);
  });
  if (!arr.length) errors.push({ row: 0, message: 'File JSON không có câu hỏi nào' });
  return { questions, errors };
}

async function parseQuestionFile(file, trim) {
  const ext = extOf(file.originalname);
  try {
    return await parseQuestionFileInner(file, trim, ext);
  } catch (e) { friendly(ext)(e); }
}

async function parseQuestionFileInner(file, trim, ext) {
  if (ext === '.json') return questionsFromJson(JSON.parse(stripBom(file.buffer.toString('utf8'))), trim);
  const rows = await fileToRows(file);
  if (rows) return questionsFromRows(rows, trim);
  const text = await fileToText(file);
  return questionsFromText(text, trim);
}

module.exports = {
  parseLawFile,
  parseLawText,
  parseQuestionFile,
  questionsFromText,
  fileToRows,
  makeQuestion,
  decodeFileName,
  norm,
  clean
};

