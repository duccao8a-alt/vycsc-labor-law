'use strict';
/**
 * Tự động đọc nội dung văn bản luật lao động / sổ tay / nội quy và sinh câu hỏi trắc nghiệm
 * nhiều đáp án (3, 4 hoặc 5 đáp án; mặc định 4 đáp án A, B, C, D).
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
  s = s.replace(/^[-•–*+]\s+/, '');
  s = s.replace(/^(?:[a-zđ]|[ivx]+|\d+(?:\.\d+)*)[.)]\s+/i, '');
  return s.trim();
}

function splitSentences(content) {
  const out = [];
  const lines = String(content || '').replace(/\r/g, '').split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // Bỏ qua dòng phân cách bảng markdown
    if (/^\|[\s\-:|]+\|$/.test(line)) continue;
    if (line.startsWith('|')) {
      const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => parsers.clean(c)).filter(Boolean);
      if (cells.length >= 2) {
        const joined = cells.join(': ');
        if (joined.length >= 16) out.push(joined);
      }
      continue;
    }
    const cleaned = cleanSentence(line);
    if (!cleaned) continue;
    // Tách theo dấu chấm kết thúc câu hoặc chấm phẩy (giữ nguyên số thập phân)
    const parts = cleaned.split(/(?<=[.;!?])\s+(?=[A-ZÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐa-z0-9])/);
    for (const p of parts) {
      const s = cleanSentence(p).replace(/;$/, '.');
      if (s.length >= 16 && /[a-zA-ZÀ-ỹĐđ]/.test(s)) {
        out.push(s);
      }
    }
  }
  return out;
}

function shortReference(articleTitle, sectionTitle) {
  const a = parsers.clean(articleTitle || '');
  const m = /^(Điều\s+\d+[a-z]?|Câu\s+\d+)/i.exec(a);
  if (m) return m[1];
  if (a && a !== 'Phần mở đầu' && a !== 'Nội dung chính' && a.length <= 60) return a;
  const sec = parsers.clean(sectionTitle || '');
  if (sec && sec !== 'Nội dung chính' && sec.length <= 60) return sec;
  return '';
}

function normalizeSentenceEnd(s) {
  return String(s || '').replace(/[.;:!?]+$/, '').trim();
}

function lowerFirst(s) {
  if (!s) return s;
  if (/^[A-ZÀ-ỸĐ]{2,}/.test(s)) return s;
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function upperFirst(s) {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function extractSubjectHint(sentence) {
  const s = normalizeSentenceEnd(sentence);
  // Tách chủ đề ngắn đầu câu (trước từ khoá hành động) để làm câu hỏi tự nhiên & không trùng lặp
  const m = /^(.{8,65}?)\s+(?:phải|không được|được hưởng|có quyền|bắt buộc|nghiêm cấm|có trách nhiệm|chịu trách nhiệm|được nghỉ|áp dụng|bao gồm|là|gồm|được trả|bị xử lý|có thời hạn)\b/i.exec(s);
  if (m && m[1].length >= 8 && m[1].length <= 65) {
    return m[1].replace(/[,:;]+$/, '').trim();
  }
  const words = s.split(/\s+/);
  if (words.length >= 6) {
    return words.slice(0, 6).join(' ').replace(/[,:;]+$/, '') + '…';
  }
  return '';
}

/* ------------------------------------------------------------------ */
/* Chiến lược A: Quy định chứa con số, đơn vị & mốc giờ               */
/* ------------------------------------------------------------------ */
const NUM_UNIT_RE_G = /\b(\d+(?:[.,]\d+)?)\s*(ngày làm việc|ngày nghỉ|ngày lễ|ngày|giờ|tháng|năm|tuổi|%|phần trăm|lần|tuần|phút|tháng lương|triệu đồng|nghìn đồng|đồng)\b/gi;
const TIME_RE_G = /\b([01]?\d|2[0-3])\s*(?:h|giờ)\s*([0-5]\d)?\b/gi;

function buildNumericDistractors(rawNum, unit, needed) {
  const normalized = rawNum.replace(',', '.');
  const val = parseFloat(normalized);
  if (!Number.isFinite(val) || val <= 0) return null;
  const isFloat = !Number.isInteger(val);
  const uLower = unit.toLowerCase();

  let offsets;
  if (uLower === '%' || uLower === 'phần trăm') {
    offsets = [-25, 25, -50, 50, -20, 20, -10, 10, 30, -15, 15, 40, 75, 100];
  } else if (isFloat) {
    offsets = [0.5, 1, -0.5, 1.5, 2, 2.5, -1, 3];
  } else if (val <= 3) {
    offsets = [1, 2, 3, 4, 5, -1, 6];
  } else if (val <= 10) {
    offsets = [-2, 2, 3, -1, 4, 5, -3, 6, 8];
  } else if (val <= 30) {
    offsets = [-3, 3, 5, -5, 6, 10, -2, 8, 12, 15];
  } else if (val <= 100) {
    offsets = [-10, 10, 15, -15, 20, -5, 5, 25, 30, -20];
  } else {
    const step = Math.max(10, Math.round(val * 0.2));
    offsets = [-step, step, step * 2, -Math.round(step / 2), Math.round(step * 1.5), step * 3, -Math.round(step * 1.5)];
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
    if ((uLower === '%' || uLower === 'phần trăm') && cand > 400) continue;
    const text = fmt(cand);
    const key = parsers.norm(text);
    if (!seen.has(key)) {
      seen.add(key);
      distractors.push(text);
      if (distractors.length === needed) break;
    }
  }
  if (distractors.length < needed) return null;
  return { correctOpt, distractors };
}

function buildTimeDistractors(hour, minute, needed) {
  const totalMin = hour * 60 + minute;
  const fmt = (m) => {
    const mm = ((m % 1440) + 1440) % 1440;
    const hh = Math.floor(mm / 60);
    const mn = mm % 60;
    return `${String(hh).padStart(2, '0')}h${String(mn).padStart(2, '0')}`;
  };
  const correctOpt = fmt(totalMin);
  const seen = new Set([correctOpt]);
  const deltas = [30, -30, 60, -60, 90, -90, 120, -120];
  const distractors = [];
  for (const d of deltas) {
    const cand = totalMin + d;
    if (cand < 300 || cand > 1380) continue; // trong khung 05h00 - 23h00
    const txt = fmt(cand);
    if (!seen.has(txt)) {
      seen.add(txt);
      distractors.push(txt);
      if (distractors.length === needed) break;
    }
  }
  if (distractors.length < needed) return null;
  return { correctOpt, distractors };
}

function makeNumericQuestions(sentence, refShort, fullRef, needed) {
  if (sentence.length < 20 || sentence.length > 260) return [];
  const results = [];
  const usedMatches = new Set();

  NUM_UNIT_RE_G.lastIndex = 0;
  let m;
  while ((m = NUM_UNIT_RE_G.exec(sentence)) !== null) {
    const fullMatch = m[0];
    const rawNum = m[1];
    const unit = m[2];
    const mKey = parsers.norm(fullMatch);
    if (usedMatches.has(mKey)) continue;
    usedMatches.add(mKey);

    const dist = buildNumericDistractors(rawNum, unit, needed);
    if (!dist) continue;

    const replacement = unit === '%' || unit.toLowerCase() === 'phần trăm'
      ? 'mức bao nhiêu'
      : `bao nhiêu ${unit}`;

    const before = sentence.slice(0, m.index);
    const after = sentence.slice(m.index + fullMatch.length);
    const promptBody = normalizeSentenceEnd((before + replacement + after).replace(/\s+/g, ' ').trim());
    const questionText = refShort
      ? `Theo ${refShort}, ${lowerFirst(promptBody)}?`
      : `${upperFirst(promptBody)}?`;

    const options = shuffle([dist.correctOpt, ...dist.distractors]);
    results.push({
      text: questionText,
      options,
      correct: options.indexOf(dist.correctOpt),
      explanation: sentence,
      reference: fullRef,
      kind: 'numeric'
    });
    if (results.length >= 2) break;
  }

  // Kiểm tra thêm mốc thời gian (ví dụ 07h30, 17h00) nếu có
  TIME_RE_G.lastIndex = 0;
  while ((m = TIME_RE_G.exec(sentence)) !== null) {
    const h = parseInt(m[1], 10);
    const mn = m[2] ? parseInt(m[2], 10) : 0;
    // Bỏ qua nếu thực chất là khoảng "8 giờ" (số giờ làm việc, đã xử lý ở trên)
    if (!m[2] && /\b(?:làm việc|nghỉ|tối đa|ít nhất|không quá|mỗi ngày)\b/i.test(sentence.slice(Math.max(0, m.index - 25), m.index + 25))) continue;
    const dist = buildTimeDistractors(h, mn, needed);
    if (!dist) continue;
    const before = sentence.slice(0, m.index);
    const after = sentence.slice(m.index + m[0].length);
    const promptBody = normalizeSentenceEnd((before + 'mấy giờ' + after).replace(/\s+/g, ' ').trim());
    const questionText = refShort
      ? `Theo ${refShort}, ${lowerFirst(promptBody)}?`
      : `${upperFirst(promptBody)}?`;
    const options = shuffle([dist.correctOpt, ...dist.distractors]);
    results.push({
      text: questionText,
      options,
      correct: options.indexOf(dist.correctOpt),
      explanation: sentence,
      reference: fullRef,
      kind: 'numeric'
    });
    break;
  }

  return results;
}

/* ------------------------------------------------------------------ */
/* Chiến lược B, C, D, E: Quy định, hỏi đáp, bảng/định nghĩa & phủ định */
/* ------------------------------------------------------------------ */
const NORMATIVE_RE = /\b(nghiêm cấm|không được|bắt buộc|phải|có quyền|được hưởng|áp dụng cho|chậm nhất|ít nhất|tối đa|tối thiểu|trách nhiệm|xử lý kỷ luật|sa thải|khiển trách|cách chức|bồi thường|thời hạn|được nghỉ|nghỉ phép|tiền lương|hợp đồng|bảo hiểm|hình thức|nguyên tắc|quy định)\b/i;

function pickDistractorSentences(correctSentence, articleIdx, pool, needed) {
  const normCorrect = parsers.norm(correctSentence);
  const chosen = [];
  const used = new Set([normCorrect]);

  const others = pool.filter((item) => item.articleIdx !== articleIdx);
  const sameArticle = pool.filter((item) => item.articleIdx === articleIdx);

  // Ưu tiên chọn các câu có độ dài gần tương đương để đáp án nhiễu tự nhiên, khó đoán mò
  const targetLen = correctSentence.length;
  const sortSimilar = (arr) =>
    shuffle(arr).sort((a, b) => Math.abs(a.sentence.length - targetLen) - Math.abs(b.sentence.length - targetLen));

  const ranked = sortSimilar(others).concat(sortSimilar(sameArticle));
  for (const cand of ranked) {
    const s = cand.sentence;
    const key = parsers.norm(s);
    if (used.has(key)) continue;
    if (key.includes(normCorrect) || normCorrect.includes(key)) continue;
    used.add(key);
    chosen.push(s);
    if (chosen.length === needed) break;
  }
  return chosen;
}

function invertPolarityDistractors(sentence, needed) {
  const variants = [];
  const seen = new Set([parsers.norm(sentence)]);
  const push = (v) => {
    const cleanV = parsers.clean(v);
    const k = parsers.norm(cleanV);
    if (cleanV && !seen.has(k)) {
      seen.add(k);
      variants.push(cleanV);
    }
  };

  const rules = [
    [/\bkhông được\b/i, 'được tự do'],
    [/\bnghiêm cấm\b/i, 'cho phép thực hiện'],
    [/\bbắt buộc\b/i, 'không bắt buộc'],
    [/\bphải\b/i, 'không cần phải'],
    [/\bđược hưởng\b/i, 'không được hưởng'],
    [/\bcó quyền\b/i, 'không có quyền'],
    [/\bít nhất\b/i, 'tối đa không quá'],
    [/\btối đa\b/i, 'tối thiểu ít nhất'],
    [/\btối thiểu\b/i, 'tối đa không vượt quá'],
    [/\bchậm nhất\b/i, 'không giới hạn thời hạn'],
    [/\bđược nghỉ\b/i, 'không được nghỉ'],
    [/\bcó trách nhiệm\b/i, 'không có trách nhiệm']
  ];
  for (const [re, rep] of rules) {
    if (re.test(sentence)) push(sentence.replace(re, rep));
    if (variants.length >= needed) break;
  }

  const body = lowerFirst(normalizeSentenceEnd(sentence));
  const fallbacks = [
    `Không áp dụng quy định: ${body}.`,
    `Chỉ áp dụng tự nguyện khi cá nhân yêu cầu: ${body}.`,
    `Không bắt buộc thực hiện trong mọi trường hợp: ${body}.`,
    `Tuỳ từng cá nhân tự quyết định không cần báo cáo: ${body}.`
  ];
  for (const fb of fallbacks) {
    if (variants.length >= needed) break;
    push(fb);
  }
  return variants.slice(0, needed);
}

function makeFalseVariant(sentence) {
  const rules = [
    [/\bkhông được\b/i, 'được phép tự do'],
    [/\bnghiêm cấm\b/i, 'khuyến khích thực hiện'],
    [/\bbắt buộc\b/i, 'không bắt buộc'],
    [/\bphải\b/i, 'không cần phải'],
    [/\bđược hưởng\b/i, 'không được hưởng'],
    [/\bcó quyền\b/i, 'không có quyền'],
    [/\bít nhất\b/i, 'tối đa không quá'],
    [/\btối đa\b/i, 'tối thiểu không dưới'],
    [/\bchậm nhất\b/i, 'không quy định thời hạn'],
    [/\bđược nghỉ\b/i, 'không được phép nghỉ'],
    [/\bcó trách nhiệm\b/i, 'không có trách nhiệm']
  ];
  for (const [re, rep] of rules) {
    if (re.test(sentence)) {
      const v = parsers.clean(sentence.replace(re, rep));
      if (parsers.norm(v) !== parsers.norm(sentence)) return v;
    }
  }
  return null;
}

function buildCandidates(sections, optionCount) {
  const needed = optionCount - 1;
  const articles = [];
  const sentencePool = [];
  const kvPairs = []; // { key, value, articleIdx, refShort, fullRef, raw }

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
        if (s.length >= 22 && s.length <= 220) {
          sentencePool.push({ articleIdx, sentence: s, refShort, fullRef, artTitle });
        }
        // Tách cặp "Khái niệm/mục: nội dung" từ bảng hoặc danh sách sổ tay
        const colonIdx = s.indexOf(':');
        if (colonIdx >= 6 && colonIdx <= 70) {
          const left = parsers.clean(s.slice(0, colonIdx));
          const right = parsers.clean(s.slice(colonIdx + 1));
          if (left.length >= 6 && right.length >= 14 && right.length <= 180 && !/^căn cứ$/i.test(left)) {
            kvPairs.push({ key: left, value: right, articleIdx, refShort, fullRef, raw: s });
          }
        }
      }
    }
  }

  const buckets = { numeric: [], qna: [], kv: [], normative: [], negative: [] };

  // 1. Chiến lược A: Câu hỏi số liệu & mốc giờ
  for (const art of articles) {
    for (const s of art.sents) {
      const qs = makeNumericQuestions(s, art.refShort, art.fullRef, needed);
      for (const q of qs) buckets.numeric.push(q);
    }
  }

  // 2. Chiến lược B: Hỏi đáp trực tiếp theo tiêu đề Câu hỏi (sổ tay) hoặc Điều khoản
  for (const art of articles) {
    const usable = art.sents.filter((s) => s.length >= 20 && s.length <= 220);
    if (!usable.length) continue;

    const isQnA = /\?$/.test(art.artTitle) || /^Câu\s+\d+/i.test(art.artTitle);
    const best = usable[0];

    let prompt = '';
    if (isQnA) {
      let cleanQ = art.artTitle.replace(/^(?:Câu\s+)?\d+\s*[.):]\s*/i, '').trim();
      if (cleanQ && !cleanQ.endsWith('?')) cleanQ += '?';
      prompt = cleanQ;
    } else if (art.artTitle && art.artTitle !== 'Phần mở đầu' && art.artTitle !== 'Nội dung chính') {
      prompt = `Theo quy định tại ${art.artTitle}, nội dung nào sau đây là đúng?`;
    }
    if (prompt) {
      let distractors = pickDistractorSentences(best, art.articleIdx, sentencePool, needed);
      if (distractors.length < needed) {
        const extra = invertPolarityDistractors(best, needed);
        for (const e of extra) if (distractors.length < needed && !distractors.some((d) => parsers.norm(d) === parsers.norm(e))) distractors.push(e);
      }
      if (distractors.length === needed) {
        const options = shuffle([best, ...distractors]);
        buckets.qna.push({
          text: prompt,
          options,
          correct: options.indexOf(best),
          explanation: best,
          reference: art.fullRef
        });
      }
    }

    // Nếu 1 điều/câu sổ tay có nhiều ý quan trọng, tạo thêm câu hỏi theo từng ý phụ
    for (let si = 1; si < Math.min(usable.length, 4); si++) {
      const sent = usable[si];
      const hint = extractSubjectHint(sent);
      if (!hint) continue;
      const subPrompt = art.refShort
        ? `Về "${lowerFirst(hint)}" (${art.refShort}), nội dung nào sau đây là đúng?`
        : `Về "${lowerFirst(hint)}", quy định nào sau đây là đúng?`;
      let distractors = pickDistractorSentences(sent, art.articleIdx, sentencePool, needed);
      if (distractors.length < needed) {
        const extra = invertPolarityDistractors(sent, needed);
        for (const e of extra) if (distractors.length < needed && !distractors.some((d) => parsers.norm(d) === parsers.norm(e))) distractors.push(e);
      }
      if (distractors.length === needed) {
        const options = shuffle([sent, ...distractors]);
        buckets.qna.push({
          text: subPrompt,
          options,
          correct: options.indexOf(sent),
          explanation: sent,
          reference: art.fullRef
        });
      }
    }
  }

  // 3. Chiến lược E: Cặp mục – quy định (từ bảng / gạch đầu dòng sổ tay)
  const kvValuesPool = kvPairs.map((p) => ({ articleIdx: p.articleIdx, sentence: p.value }));
  for (const pair of kvPairs) {
    let distractors = pickDistractorSentences(pair.value, pair.articleIdx, kvValuesPool.length >= optionCount ? kvValuesPool : sentencePool, needed);
    if (distractors.length < needed) {
      const extra = invertPolarityDistractors(pair.value, needed);
      for (const e of extra) if (distractors.length < needed && !distractors.some((d) => parsers.norm(d) === parsers.norm(e))) distractors.push(e);
    }
    if (distractors.length === needed) {
      const prompt = pair.refShort
        ? `Theo ${pair.refShort}, quy định đối với "${pair.key}" là gì?`
        : `Theo nội quy, quy định đối với "${pair.key}" là gì?`;
      const options = shuffle([pair.value, ...distractors]);
      buckets.kv.push({
        text: prompt,
        options,
        correct: options.indexOf(pair.value),
        explanation: pair.raw,
        reference: pair.fullRef
      });
    }
  }

  // 4. Chiến lược C: Câu quy định bắt buộc / nghiêm cấm / quyền lợi (mỗi câu gắn chủ đề riêng để không trùng nhau)
  for (const item of sentencePool) {
    if (!NORMATIVE_RE.test(item.sentence)) continue;
    const hint = extractSubjectHint(item.sentence);
    const prefix = hint
      ? (item.refShort
        ? `Theo ${item.refShort}, phát biểu nào sau đây là ĐÚNG về "${lowerFirst(hint)}"?`
        : `Theo nội quy lao động, phát biểu nào sau đây là ĐÚNG về "${lowerFirst(hint)}"?`)
      : (item.refShort
        ? `Theo quy định lao động (${item.refShort}), phát biểu nào sau đây là đúng?`
        : 'Theo quy định lao động, phát biểu nào sau đây là đúng?');

    let distractors = pickDistractorSentences(item.sentence, item.articleIdx, sentencePool, needed);
    if (distractors.length < needed) {
      const extra = invertPolarityDistractors(item.sentence, needed);
      for (const e of extra) if (distractors.length < needed && !distractors.some((d) => parsers.norm(d) === parsers.norm(e))) distractors.push(e);
    }
    if (distractors.length === needed) {
      const options = shuffle([item.sentence, ...distractors]);
      buckets.normative.push({
        text: prefix,
        options,
        correct: options.indexOf(item.sentence),
        explanation: item.sentence,
        reference: item.fullRef
      });
    }
  }

  // 5. Chiến lược D: Câu tìm phát biểu KHÔNG ĐÚNG (chỉ tạo khi có đủ câu đúng làm nhiễu từ văn bản)
  if (sentencePool.length >= optionCount) {
    for (const item of sentencePool) {
      const falseStmt = makeFalseVariant(item.sentence);
      if (!falseStmt) continue;
      const trueOthers = pickDistractorSentences(item.sentence, item.articleIdx, sentencePool, needed);
      if (trueOthers.length < needed) continue;
      const hint = extractSubjectHint(item.sentence);
      const prompt = hint
        ? (item.refShort
          ? `Liên quan đến "${lowerFirst(hint)}" (${item.refShort}), phát biểu nào sau đây là KHÔNG ĐÚNG?`
          : `Liên quan đến "${lowerFirst(hint)}", phát biểu nào sau đây là KHÔNG ĐÚNG?`)
        : (item.refShort
          ? `Theo ${item.refShort}, phát biểu nào sau đây là KHÔNG ĐÚNG?`
          : 'Theo nội quy lao động, phát biểu nào sau đây là KHÔNG ĐÚNG?');
      const options = shuffle([falseStmt, ...trueOthers]);
      buckets.negative.push({
        text: prompt,
        options,
        correct: options.indexOf(falseStmt),
        explanation: 'Quy định đúng là: ' + item.sentence,
        reference: item.fullRef
      });
    }
  }

  // Trộn xen kẽ giữa các nhóm chiến lược để bộ câu hỏi đa dạng và công bằng
  const lists = [
    shuffle(buckets.numeric),
    shuffle(buckets.qna),
    shuffle(buckets.kv),
    shuffle(buckets.normative),
    shuffle(buckets.negative)
  ];
  const merged = [];
  let added = true;
  while (added) {
    added = false;
    for (const list of lists) {
      if (list.length) {
        merged.push(list.shift());
        added = true;
      }
    }
  }
  return merged;
}

function generateQuestionsFromSections(sections, opts = {}) {
  const count = Math.min(200, Math.max(1, parseInt(opts.count, 10) || 20));
  const optionCount = Math.min(5, Math.max(3, parseInt(opts.optionCount, 10) || 4));
  const seen = new Set((opts.existingTexts || []).map((t) => parsers.norm(t)));
  const rawCandidates = buildCandidates(sections, optionCount);

  const selected = [];
  for (const cand of rawCandidates) {
    const res = parsers.makeQuestion(cand, false);
    if (res.error) continue;
    const q = res.q;
    if (q.options.length !== optionCount) continue;
    const optKeys = new Set(q.options.map((o) => parsers.norm(o)));
    if (optKeys.size < optionCount) continue;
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
    totalCandidates: selected.length,
    optionCount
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
