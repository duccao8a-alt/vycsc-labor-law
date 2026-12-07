'use strict';
/**
 * Tự động đọc nội dung văn bản luật lao động / nội quy và sinh câu hỏi trắc nghiệm 3 đáp án (A, B, C).
 * Chạy hoàn toàn cục bộ trên máy chủ, không cần dịch vụ AI bên ngoài.
 */
const crypto = require('crypto');
const parsers = require('./parsers');

class UserError extends Error {}
UserError.prototype.isUser = true;

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function cleanSentence(raw) {
  let s = parsers.clean(raw || '');
  s = s.replace(/^[-•–*]\s+/, '');
  s = s.replace(/^(?:[a-zđ]|[ivx]+|\d+(?:\.\d+)*)[.)]\s+/i, '');
  return s.trim();
}

function splitSentences(content) {
  const out = [];
  const lines = String(content || '').replace(/\r/g, '').split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // Bỏ qua dòng phân cách bảng markdown hoặc dòng bảng chỉ gồm gạch
    if (/^\|[\s\-:|]+\|$/.test(line)) continue;
    if (line.startsWith('|')) {
      const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => parsers.clean(c)).filter(Boolean);
      if (cells.length >= 2) {
        const joined = cells.join(': ');
        if (joined.length >= 18) out.push(joined);
      }
      continue;
    }
    const cleaned = cleanSentence(line);
    if (!cleaned) continue;
    // Tách theo dấu chấm kết thúc câu hoặc chấm phẩy (giữ các số thập phân/ngày)
    const parts = cleaned.split(/(?<=[.;])\s+(?=[A-ZÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐa-z0-9])/);
    for (const p of parts) {
      const s = cleanSentence(p).replace(/;$/, '.');
      if (s.length >= 18 && /[a-zA-ZÀ-ỹĐđ]/.test(s)) {
        out.push(s);
      }
    }
  }
  return out;
}

function shortReference(articleTitle, sectionTitle) {
  const a = parsers.clean(articleTitle || '');
  const m = /^(Điều\s+\d+[a-z]?)/i.exec(a);
  if (m) return m[1];
  if (a && a !== 'Phần mở đầu' && a !== 'Nội dung chính' && a.length <= 60) return a;
  const sec = parsers.clean(sectionTitle || '');
  if (sec && sec !== 'Nội dung chính' && sec.length <= 60) return sec;
  return '';
}

function normalizeSentenceEnd(s) {
  return s.replace(/[.;:]+$/, '').trim();
}

function lowerFirst(s) {
  if (!s) return s;
  // Giữ nguyên nếu hai chữ đầu viết hoa (từ viết tắt như VYCSC, HĐLĐ)
  if (/^[A-ZÀ-ỸĐ]{2,}/.test(s)) return s;
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/* ------------------------------------------------------------------ */
/* Chiến lược A: Quy định chứa con số & đơn vị                        */
/* ------------------------------------------------------------------ */
const NUM_UNIT_RE = /\b(\d+(?:[.,]\d+)?)\s*(ngày làm việc|ngày nghỉ|ngày|giờ|tháng|năm|tuổi|%|phần trăm|lần|tuần|phút)\b/i;

function buildNumericDistractors(rawNum, unit) {
  const normalized = rawNum.replace(',', '.');
  const val = parseFloat(normalized);
  if (!Number.isFinite(val) || val <= 0) return null;
  const isFloat = !Number.isInteger(val);
  const uLower = unit.toLowerCase();

  let offsets;
  if (uLower === '%' || uLower === 'phần trăm') {
    offsets = [-25, 25, -50, 50, -20, 20, -10, 10, 30];
  } else if (isFloat) {
    offsets = [0.5, 1, -0.5, 1.5, 2];
  } else if (val <= 3) {
    offsets = [1, 2, 3, -1, 4];
  } else if (val <= 10) {
    offsets = [-2, 2, 3, -1, 4, 5];
  } else if (val <= 30) {
    offsets = [-3, 3, 5, -5, 6, 10];
  } else if (val <= 100) {
    offsets = [-10, 10, 15, -15, 20, -5, 5];
  } else {
    const step = Math.max(10, Math.round(val * 0.2));
    offsets = [-step, step, step * 2, -Math.round(step / 2), Math.round(step * 1.5)];
  }

  const fmt = (n) => {
    const rounded = isFloat ? Math.round(n * 10) / 10 : Math.round(n);
    const s = String(rounded).replace('.', ',');
    return unit === '%' ? `${s}%` : `${s} ${unit}`;
  };

  const correctOpt = unit === '%' ? `${rawNum}%` : `${rawNum} ${unit}`;
  const seen = new Set([parsers.norm(correctOpt)]);
  const distractors = [];
  for (const off of offsets) {
    const cand = val + off;
    if (cand <= 0) continue;
    if ((uLower === '%' || uLower === 'phần trăm') && cand > 300) continue;
    const text = fmt(cand);
    const key = parsers.norm(text);
    if (!seen.has(key)) {
      seen.add(key);
      distractors.push(text);
      if (distractors.length === 2) break;
    }
  }
  if (distractors.length < 2) return null;
  return { correctOpt, distractors };
}

function makeNumericQuestion(sentence, refShort, fullRef) {
  if (sentence.length < 22 || sentence.length > 240) return null;
  const m = NUM_UNIT_RE.exec(sentence);
  if (!m) return null;

  const fullMatch = m[0];
  const rawNum = m[1];
  const unit = m[2];
  const dist = buildNumericDistractors(rawNum, unit);
  if (!dist) return null;

  const replacement = unit === '%' || unit.toLowerCase() === 'phần trăm'
    ? 'mức bao nhiêu'
    : `bao nhiêu ${unit}`;

  let promptBody = normalizeSentenceEnd(sentence.replace(fullMatch, replacement));
  // Tránh lặp từ "tối đa bao nhiêu ... là bao nhiêu"
  promptBody = promptBody.replace(/\s+/g, ' ').trim();
  let questionText;
  if (refShort) {
    questionText = `Theo ${refShort}, ${lowerFirst(promptBody)}?`;
  } else {
    questionText = `${promptBody.charAt(0).toUpperCase() + promptBody.slice(1)}?`;
  }

  const options = shuffle([dist.correctOpt, dist.distractors[0], dist.distractors[1]]);
  const correct = options.indexOf(dist.correctOpt);
  return {
    text: questionText,
    options,
    correct,
    explanation: sentence,
    reference: fullRef
  };
}

/* ------------------------------------------------------------------ */
/* Chiến lược B & C: Hiểu nội dung điều khoản & quy định bắt buộc     */
/* ------------------------------------------------------------------ */
const NORMATIVE_RE = /\b(nghiêm cấm|không được|bắt buộc|phải|có quyền|được hưởng|áp dụng cho|chậm nhất|ít nhất)\b/i;

function pickDistractorSentences(correctSentence, articleIdx, pool) {
  const normCorrect = parsers.norm(correctSentence);
  const chosen = [];
  const used = new Set([normCorrect]);

  // Ưu tiên lấy câu từ các điều/mục khác có độ dài tương đương
  const others = pool.filter((item) => item.articleIdx !== articleIdx);
  const sameArticle = pool.filter((item) => item.articleIdx === articleIdx);

  for (const cand of shuffle(others).concat(shuffle(sameArticle))) {
    const s = cand.sentence;
    const key = parsers.norm(s);
    if (used.has(key)) continue;
    // Tránh câu quá giống nhau
    if (key.includes(normCorrect) || normCorrect.includes(key)) continue;
    used.add(key);
    chosen.push(s);
    if (chosen.length === 2) break;
  }
  return chosen;
}

function invertPolarityDistractors(sentence) {
  const variants = [];
  const rules = [
    [/\bkhông được\b/i, 'được tự do'],
    [/\bnghiêm cấm\b/i, 'cho phép thực hiện'],
    [/\bbắt buộc\b/i, 'không bắt buộc'],
    [/\bphải\b/i, 'không cần phải'],
    [/\bđược hưởng\b/i, 'không được hưởng'],
    [/\bcó quyền\b/i, 'không có quyền'],
    [/\bít nhất\b/i, 'tối đa không quá'],
    [/\bchậm nhất\b/i, 'không giới hạn thời hạn']
  ];
  for (const [re, rep] of rules) {
    if (re.test(sentence)) {
      const v = sentence.replace(re, rep);
      if (parsers.norm(v) !== parsers.norm(sentence)) variants.push(v);
    }
  }
  if (variants.length < 2) {
    const body = lowerFirst(normalizeSentenceEnd(sentence));
    variants.push(`Không áp dụng quy định: ${body}.`);
    variants.push(`Chỉ áp dụng tự nguyện khi không có văn bản: ${body}.`);
  }
  return variants.slice(0, 2);
}

function buildCandidates(sections) {
  const articles = [];
  const sentencePool = [];

  for (const sec of sections || []) {
    const secTitle = parsers.clean(sec && sec.title ? sec.title : '');
    for (const art of (sec && sec.articles) || []) {
      const artTitle = parsers.clean(art && art.title ? art.title : '');
      const sents = splitSentences(art && art.content ? art.content : '');
      if (!sents.length) continue;
      const articleIdx = articles.length;
      const refShort = shortReference(artTitle, secTitle);
      const fullRef = artTitle && artTitle !== 'Phần mở đầu' ? artTitle : secTitle;
      articles.push({ articleIdx, secTitle, artTitle, refShort, fullRef, sents });
      for (const s of sents) {
        if (s.length >= 25 && s.length <= 200) {
          sentencePool.push({ articleIdx, sentence: s, refShort, fullRef });
        }
      }
    }
  }

  const candidates = [];

  // 1. Chiến lược A: câu hỏi số liệu
  for (const art of articles) {
    for (const s of art.sents) {
      const q = makeNumericQuestion(s, art.refShort, art.fullRef);
      if (q) candidates.push(q);
    }
  }

  // 2. Chiến lược B: Hỏi đáp trực tiếp theo tiêu đề Điều / Câu hỏi
  for (const art of articles) {
    const best = art.sents.find((s) => s.length >= 25 && s.length <= 200) || art.sents[0];
    if (!best || best.length < 18 || best.length > 220) continue;

    let prompt = '';
    const isQnA = /\?$/.test(art.artTitle) || /^Câu\s+\d+/i.test(art.artTitle);
    if (isQnA) {
      let cleanQ = art.artTitle.replace(/^Câu\s+\d+\s*[.:]\s*/i, '').trim();
      if (cleanQ && !cleanQ.endsWith('?')) cleanQ += '?';
      prompt = cleanQ;
    } else if (art.artTitle && art.artTitle !== 'Phần mở đầu' && art.artTitle !== 'Nội dung chính') {
      prompt = `Theo quy định tại ${art.artTitle}, nội dung nào sau đây là đúng?`;
    }
    if (!prompt) continue;

    let distractors = pickDistractorSentences(best, art.articleIdx, sentencePool);
    if (distractors.length < 2) {
      distractors = invertPolarityDistractors(best);
    }
    if (distractors.length === 2) {
      const options = shuffle([best, distractors[0], distractors[1]]);
      candidates.push({
        text: prompt,
        options,
        correct: options.indexOf(best),
        explanation: best,
        reference: art.fullRef
      });
    }
  }

  // 3. Chiến lược C: Câu quy định bắt buộc / nghiêm cấm / quyền lợi
  for (const item of sentencePool) {
    if (!NORMATIVE_RE.test(item.sentence)) continue;
    const prefix = item.refShort
      ? `Theo quy định lao động (${item.refShort}), phát biểu nào sau đây là đúng?`
      : 'Theo quy định lao động, phát biểu nào sau đây là đúng?';
    let distractors = pickDistractorSentences(item.sentence, item.articleIdx, sentencePool);
    if (distractors.length < 2) {
      distractors = invertPolarityDistractors(item.sentence);
    }
    if (distractors.length === 2) {
      const options = shuffle([item.sentence, distractors[0], distractors[1]]);
      candidates.push({
        text: prefix,
        options,
        correct: options.indexOf(item.sentence),
        explanation: item.sentence,
        reference: item.fullRef
      });
    }
  }

  return candidates;
}

function generateQuestionsFromSections(sections, opts = {}) {
  const count = Math.min(50, Math.max(1, parseInt(opts.count, 10) || 10));
  const seen = new Set((opts.existingTexts || []).map((t) => parsers.norm(t)));
  const rawCandidates = buildCandidates(sections);

  const selected = [];
  for (const cand of rawCandidates) {
    const res = parsers.makeQuestion(cand, false);
    if (res.error) continue;
    const q = res.q;
    // Đảm bảo cả 3 đáp án không bị trùng nhau
    const optKeys = new Set(q.options.map((o) => parsers.norm(o)));
    if (optKeys.size < 3) continue;
    const key = parsers.norm(q.text);
    if (seen.has(key)) continue;
    seen.add(key);
    selected.push(q);
  }

  if (!selected.length) {
    throw new UserError('Không trích xuất được câu hỏi phù hợp từ nội dung này. Hãy đảm bảo văn bản có các quy định thành câu rõ ràng (độ dài tối thiểu 1 đoạn).');
  }

  return {
    questions: selected.slice(0, count),
    totalCandidates: selected.length
  };
}

function generateQuestionsFromText(text, title, opts = {}) {
  const raw = String(text || '').trim();
  if (!raw) throw new UserError('Vui lòng nhập hoặc tải lên nội dung văn bản để tạo câu hỏi.');
  const sections = parsers.parseLawText(raw, title || 'Nội dung văn bản');
  return generateQuestionsFromSections(sections, opts);
}

module.exports = {
  generateQuestionsFromSections,
  generateQuestionsFromText
};
