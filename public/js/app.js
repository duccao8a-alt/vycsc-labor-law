(function () {
  'use strict';
  var h = UI.h, clear = UI.clear, api = UI.api, modal = UI.modal, toast = UI.toast;
  var V = Validators;
  var app = document.getElementById('app');

  var settings = null;
  var laws = null;
  var LS_SESSION = 'vycsc_session';
  var state = {
    lookup: { docIdx: 0, secId: null, q: '', detail: false },
    exam: null,
    result: null,
    lastUser: null,
    timer: null
  };

  /* ============================== Cỡ chữ ============================== */
  var SIZES = [16, 18, 20, 22, 24, 27];
  var DEFAULT_SIZE_IDX = 1;
  var sizeIdx = DEFAULT_SIZE_IDX;
  var activeZoomBtn = null;
  try {
    var savedFs = localStorage.getItem('vycsc_fs');
    if (savedFs !== null && savedFs !== '') {
      sizeIdx = Math.min(SIZES.length - 1, Math.max(0, +savedFs || 0));
      if (sizeIdx < DEFAULT_SIZE_IDX) activeZoomBtn = 'minus';
      else if (sizeIdx > DEFAULT_SIZE_IDX) activeZoomBtn = 'plus';
    }
  } catch (e) {}
  var btnMinus = document.getElementById('fontMinus');
  var btnPlus = document.getElementById('fontPlus');
  function applySize() {
    document.documentElement.style.fontSize = SIZES[sizeIdx] + 'px';
    try { localStorage.setItem('vycsc_fs', String(sizeIdx)); } catch (e) {}
    btnMinus.disabled = sizeIdx === 0;
    btnPlus.disabled = sizeIdx === SIZES.length - 1;
    btnMinus.classList.toggle('active', activeZoomBtn === 'minus' && !btnMinus.disabled);
    btnPlus.classList.toggle('active', activeZoomBtn === 'plus' && !btnPlus.disabled);
  }
  btnMinus.addEventListener('click', function () {
    if (sizeIdx > 0) {
      sizeIdx--;
      activeZoomBtn = 'minus';
      applySize();
    }
  });
  btnPlus.addEventListener('click', function () {
    if (sizeIdx < SIZES.length - 1) {
      sizeIdx++;
      activeZoomBtn = 'plus';
      applySize();
    }
  });
  applySize();

  /* ============================== Tiện ích ============================== */
  function loading() {
    clear(app).appendChild(h('div', { class: 'loading' }, h('div', { class: 'spinner' }), 'Đang tải...'));
  }
  function errorView(msg, retry) {
    clear(app).appendChild(h('div', { class: 'card empty' },
      h('p', null, msg),
      retry ? h('button', { class: 'btn btn-primary', onclick: retry }, 'Thử lại') : null));
  }
  function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
  function stopTimer() { if (state.timer) { clearInterval(state.timer); state.timer = null; } }
  function setView(node) {
    clear(app).appendChild(node);
    window.scrollTo(0, 0);
  }

  async function loadSettings() {
    settings = await api('/api/settings');
    UI.applyTheme(settings);
    document.getElementById('brandName').textContent = settings.orgName || 'Trung tâm Hỗ trợ thanh thiếu nhi Việt Nam';
    var brandOrg = document.getElementById('brandOrg');
    if (brandOrg) brandOrg.hidden = true;
    var logo = document.getElementById('brandLogo');
    logo.src = settings.logo || '/img/logo-default.svg';
    logo.style.background = settings.logo ? 'transparent' : '';
    document.title = (settings.heroTitle || 'Nội quy lao động') + ' – ' + (settings.orgName || 'VYCSC');
    var footer = document.getElementById('footer');
    clear(footer);
    if (settings.footerText) {
      footer.appendChild(document.createTextNode(settings.footerText + ' · '));
    }
    footer.appendChild(h('a', { class: 'footer-admin-link', href: '/admin' }, 'Đăng nhập quản trị'));
  }

  /* ============================== Trang chủ ============================== */
  async function viewHome() {
    var q = settings.quiz;
    var quizDesc = q.available ? 'Làm bài trắc nghiệm ' + q.numQuestions + ' câu' : 'Làm bài trắc nghiệm';
    var wrap = h('div', { class: 'home-wrap' });
    var resumeSlot = h('div', null);
    wrap.appendChild(resumeSlot);

    wrap.appendChild(h('section', { class: 'card hero' },
      h('div', { class: 'hero-ribbon', 'aria-hidden': 'true' }),
      h('div', { class: 'hero-body' },
        h('h1', { class: 'hero-title' }, settings.heroTitle),
        h('div', { class: 'mode-grid' },
          h('a', { class: 'mode-btn primary', href: '#/tra-cuu' },
            h('span', { class: 'mode-title' }, settings.lookupTitle),
            h('span', { class: 'mode-desc' }, settings.lookupDesc)),
          h('a', { class: 'mode-btn accent', href: '#/kiem-tra' },
            h('span', { class: 'mode-title' }, settings.quizTitle),
            h('span', { class: 'mode-desc' }, quizDesc))))));

    wrap.appendChild(h('section', { class: 'feature-strip feature-single', 'aria-label': 'Bảng xếp hạng' },
      h('a', { class: 'feature-card gold', href: '#/bang-xep-hang' },
        h('div', { class: 'feature-ico', 'aria-hidden': 'true' }, '🏅'),
        h('div', { class: 'feature-text' },
          h('h3', null, 'Bảng xếp hạng thi đua')))));

    setView(wrap);

    // bài làm dở
    var saved = readSaved();
    if (saved) {
      try {
        var info = await api('/api/quiz/resume/' + saved.sessionId);
        var mins = Math.ceil(info.remainingSec / 60);
        resumeSlot.appendChild(h('div', { class: 'resume-banner' },
          h('div', null, h('b', null, 'Bạn có bài kiểm tra đang làm dở'), h('br'), 'Thời gian còn lại khoảng ' + mins + ' phút.'),
          h('button', { class: 'btn btn-primary', onclick: function () { go('#/lam-bai'); } }, 'Tiếp tục làm bài')));
      } catch (e) { clearSaved(); }
    }
  }

  /* ============================== Tra cứu ============================== */
  function tokensOf(q) {
    return UI.foldChars(q).split(/\s+/).filter(Boolean);
  }

  function highlight(text, tokens) {
    if (!tokens.length) return [text];
    var folded = UI.foldChars(text);
    var marks = new Array(text.length).fill(false);
    tokens.forEach(function (t) {
      var i = folded.indexOf(t);
      while (i !== -1) {
        for (var k = i; k < i + t.length; k++) marks[k] = true;
        i = folded.indexOf(t, i + t.length);
      }
    });
    var out = [], start = 0;
    while (start < text.length) {
      var m = marks[start], end = start;
      while (end < text.length && marks[end] === m) end++;
      var piece = text.slice(start, end);
      out.push(m ? h('mark', null, piece) : piece);
      start = end;
    }
    return out;
  }

  var KEY_NUM_RE = /((?:\b\d{1,2}h\d{2}\s*[–\-]\s*\d{1,2}h\d{2}|\b\d{1,2}h\d{2}|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\bMẫu\s+\d+[a-z]?|\b\d+(?:[.,]\d+)*\s*(?:°C|%|giờ|phút|ngày làm việc|ngày nghỉ|ngày|tháng|năm|tuần|lần|triệu đồng|nghìn đồng|đồng)))(?=$|[\s.,;:!?()–\-\/])/gi;

  function capitalizeFirst(s) {
    var str = String(s || '');
    if (!str) return str;
    var first = str.charAt(0);
    if (/^\p{Ll}$/u.test(first)) {
      return first.toLocaleUpperCase('vi-VN') + str.slice(1);
    }
    return str;
  }

  function renderRichText(text, tokens) {
    var s = capitalizeFirst(text);
    // Tách nhãn đầu mục bắt đầu bằng chữ hoa (ví dụ "Ví dụ: ...", "Sau ngày 01/4: ...") để in đậm màu đen chuẩn văn phòng
    var out = [];
    var labelMatch = /^(\p{Lu}[^:.!?]{1,95}:)(\s+)(.+)$/u.exec(s);
    var body = s;
    if (labelMatch) {
      out.push(h('strong', { class: 'doc-label' }, highlight(labelMatch[1], tokens)));
      out.push(labelMatch[2]);
      body = labelMatch[3];
    }
    // In đậm mốc giờ, ngày, số lượng, tỷ lệ, mã mẫu biểu quan trọng
    KEY_NUM_RE.lastIndex = 0;
    var last = 0;
    var m;
    while ((m = KEY_NUM_RE.exec(body)) !== null) {
      if (m.index > last) out.push.apply(out, highlight(body.slice(last, m.index), tokens));
      out.push(h('strong', { class: 'doc-em' }, highlight(m[0], tokens)));
      last = m.index + m[0].length;
    }
    if (last < body.length) out.push.apply(out, highlight(body.slice(last), tokens));
    return out;
  }

  function renderContent(content, tokens) {
    var box = h('div', { class: 'article-body' });
    var rawLines = String(content || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    var i = 0;
    var blocks = [];

    while (i < rawLines.length) {
      var line = rawLines[i];
      if (line.charAt(0) === '|') {
        var rows = [];
        while (i < rawLines.length && rawLines[i].charAt(0) === '|') {
          rows.push(rawLines[i].replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }));
          i++;
        }
        blocks.push({ type: 'table', rows: rows });
        continue;
      }
      if (/^[-•–]\s+/.test(line)) {
        var items = [];
        while (i < rawLines.length && /^[-•–]\s+/.test(rawLines[i])) {
          items.push(rawLines[i].replace(/^[-•–]\s+/, ''));
          i++;
        }
        blocks.push({ type: 'list', items: items });
        continue;
      }
      var sub = /^([a-zđ]|[ivx]+)[.)]\s/i.test(line) || /^\d+\.\d+/.test(line);
      blocks.push({ type: 'para', text: line, sub: sub });
      i++;
    }

    // Nếu đoạn nội dung gồm nhiều ý ngắn nối tiếp (2+ đoạn văn thường), trình bày dạng danh sách gạch đầu dòng chuẩn văn phòng
    var paraCount = blocks.filter(function (b) { return b.type === 'para' && !b.sub; }).length;
    var useAutoBullets = paraCount >= 2 && blocks.every(function (b) { return b.type === 'para' && !b.sub; });

    if (useAutoBullets) {
      box.appendChild(h('ul', { class: 'doc-list' }, blocks.map(function (b) {
        return h('li', null, renderRichText(b.text, tokens));
      })));
      return box;
    }

    blocks.forEach(function (b) {
      if (b.type === 'table') {
        var head = b.rows.shift();
        box.appendChild(h('div', { style: { overflowX: 'auto' } }, h('table', null,
          h('thead', null, h('tr', null, head.map(function (c) { return h('th', null, highlight(c, tokens)); }))),
          h('tbody', null, b.rows.map(function (r) { return h('tr', null, r.map(function (c) { return h('td', null, renderRichText(c, tokens)); })); })))));
      } else if (b.type === 'list') {
        box.appendChild(h('ul', { class: 'doc-list' }, b.items.map(function (t) { return h('li', null, renderRichText(t, tokens)); })));
      } else {
        box.appendChild(h('p', { class: b.sub ? 'sub' : '' }, renderRichText(b.text, tokens)));
      }
    });
    return box;
  }

  function cleanArticleTitle(title) {
    return String(title || '').replace(/^Câu\s+\d+\s*[.:)\-–]?\s*/i, '').trim() || String(title || '');
  }

  function cleanArticleContent(content) {
    var rawLines = String(content || '')
      .replace(/\r/g, '')
      .split('\n')
      .map(function (line) {
        var s = line.trim();
        s = s.replace(/^(?:Trả lời|TRẢ LỜI)\s*[.:\-–]\s*/i, '');
        if (/^\(\s*Điều\s+\d+[^)]*\)\s*\.?$/i.test(s)) return '';
        s = s.replace(/\s*\(\s*Điều\s+\d+[^)]*\)\s*\.?$/i, '').trim();
        return s;
      })
      .filter(Boolean);

    // Nối lại các dòng bị ngắt lưng chừng từ PDF hẹp để văn bản trải đầy đủ chiều ngang, không xuống dòng lửng lơ
    var joined = [];
    for (var i = 0; i < rawLines.length; i++) {
      var line = rawLines[i];
      var prev = joined[joined.length - 1];
      var startsLower = /^\p{Ll}/u.test(line);
      var isStructuredLine = !startsLower && (/^[-•–|]/.test(line) || /^([a-zđ]|[ivx]+|\d+)[.)]\s/i.test(line) || /^\p{Lu}[^:.!?]{1,42}:\s+\S/u.test(line));
      var prevEndsClean = prev && /[.!?:;…]$/.test(prev);
      if (prev && !prevEndsClean && !prev.startsWith('|') && !isStructuredLine) {
        joined[joined.length - 1] = prev + ' ' + line;
      } else {
        joined.push(line);
      }
    }
    return joined.join('\n').trim();
  }

  var FAQ_PATTERNS = [
    /gio lam viec hanh chinh/,
    /cham cong/,
    /nghi phep bao nhieu/,
    /thu tuc|xin nghi/,
    /nghi viec rieng/,
    /trang phuc/,
    /lam them gio/,
    /tu y nghi/,
    /ky luat/,
    /bao truoc/
  ];

  function buildFaqArticles(sections) {
    var all = [];
    sections.forEach(function (sec) {
      (sec.articles || []).forEach(function (a) {
        if (a && a.title && a.title !== 'Phần mở đầu') all.push(a);
      });
    });
    if (!all.length) return [];
    var picked = [];
    var seen = {};
    function take(a) {
      var k = UI.foldChars(a.title);
      if (seen[k]) return false;
      seen[k] = true;
      picked.push(Object.assign({}, a));
      return true;
    }
    FAQ_PATTERNS.forEach(function (re) {
      if (picked.length >= 10) return;
      for (var i = 0; i < all.length; i++) {
        if (re.test(UI.foldChars(all[i].title)) && take(all[i])) break;
      }
    });
    if (picked.length < 6) {
      sections.forEach(function (sec) {
        if (picked.length >= 8) return;
        var arts = sec.articles || [];
        if (arts[0] && arts[0].title !== 'Phần mở đầu') take(arts[0]);
      });
    }
    return picked;
  }

  function normalizeLawsForDisplay(list) {
    return (list || []).map(function (doc) {
      var merged = [];
      (doc.sections || []).forEach(function (sec) {
        var arts = (sec.articles || []).map(function (a) {
          return Object.assign({}, a, {
            title: cleanArticleTitle(a.title),
            content: cleanArticleContent(a.content)
          });
        });
        var prev = merged[merged.length - 1];
        if (prev && UI.foldChars(prev.title) === UI.foldChars(sec.title)) {
          prev.articles = prev.articles.concat(arts);
        } else {
          merged.push(Object.assign({}, sec, { articles: arts }));
        }
      });

      // Xoá mục bìa "Nội dung chính" (chỉ chứa "Phần mở đầu") khi đã có các phần nội dung thật
      if (merged.length > 1) {
        merged = merged.filter(function (s) {
          var isCover = UI.foldChars(s.title) === 'noi dung chinh' && s.articles.length === 1 && UI.foldChars(s.articles[0].title) === 'phan mo dau';
          return !isCover;
        });
      }

      // Đưa / tạo mục "Các câu hỏi thường gặp" ở đầu mục lục
      var faqIdx = merged.findIndex(function (s) {
        var f = UI.foldChars(s.title);
        return f === 'cac cau hoi thuong gap' || f === 'nhung cau hay hoi nhat';
      });
      if (faqIdx >= 0) {
        var existingFaq = Object.assign({}, merged.splice(faqIdx, 1)[0], { title: 'Các câu hỏi thường gặp' });
        merged.unshift(existingFaq);
      } else {
        var faqArts = buildFaqArticles(merged);
        if (faqArts.length) {
          merged.unshift({ id: 'faq-' + (doc.id || '0'), title: 'Các câu hỏi thường gặp', articles: faqArts, _isAutoFaq: true });
        }
      }

      return Object.assign({}, doc, { sections: merged });
    });
  }

  function articleNode(a, tokens, open) {
    return h('details', { class: 'article', open: open }, h('summary', null, h('span', null, highlight(a.title, tokens))), renderContent(a.content, tokens));
  }

  async function viewLookup() {
    loading();
    if (!laws) {
      try { laws = normalizeLawsForDisplay(await api('/api/laws')); }
      catch (e) { return errorView(e.message, viewLookup); }
    }
    var st = state.lookup;
    if (!laws.length) {
      return setView(h('div', { class: 'card empty' },
        h('p', null, 'Chưa có nội dung tra cứu. Vui lòng quay lại sau.'),
        h('a', { class: 'btn btn-primary', href: '#/' }, 'Về trang chủ')));
    }
    if (st.docIdx >= laws.length) st.docIdx = 0;

    var searchInput = h('input', { type: 'search', id: 'q', placeholder: 'Tra cứu', autocomplete: 'off', value: st.q, 'aria-label': 'Tra cứu' });
    var clearBtn = h('button', { class: 'search-clear', type: 'button', 'aria-label': 'Xoá tìm kiếm', hidden: !st.q, onclick: function () { st.q = ''; searchInput.value = ''; clearBtn.hidden = true; refresh(); searchInput.focus(); } }, '✕');
    var tabs = h('div', { class: 'doc-tabs' });
    var layout = h('div', { class: 'lookup' });
    var secList = h('nav', { class: 'sec-list', 'aria-label': 'Danh mục nội dung' });
    var main = h('section', { class: 'sec-main' });
    layout.appendChild(secList);
    layout.appendChild(main);

    function curDoc() { return laws[st.docIdx]; }
    function curSec() {
      var d = curDoc();
      return d.sections.find(function (s) { return s.id === st.secId; }) || null;
    }

    function drawTabs() {
      clear(tabs);
      if (laws.length < 2) return;
      laws.forEach(function (d, i) {
        tabs.appendChild(h('button', { class: 'doc-tab' + (i === st.docIdx ? ' active' : ''), type: 'button', onclick: function () { st.docIdx = i; st.secId = null; st.detail = false; st.q = ''; searchInput.value = ''; clearBtn.hidden = true; refresh(); } }, d.title));
      });
    }

    function drawList() {
      clear(secList);
      secList.appendChild(h('h2', null, 'Mục lục'));
      curDoc().sections.forEach(function (s) {
        secList.appendChild(h('button', {
          class: 'sec-item' + (!st.q && s.id === st.secId ? ' active' : ''), type: 'button',
          onclick: function () { st.secId = s.id; st.detail = true; st.q = ''; searchInput.value = ''; clearBtn.hidden = true; refresh(); window.scrollTo(0, 0); }
        }, h('span', null, s.title, h('small', null, s.articles.length + ' mục'))));
      });
    }

    function drawMain() {
      clear(main);
      var tokens = tokensOf(st.q);
      if (st.q.trim().length >= 2 && tokens.length) {
        var results = [];
        laws.forEach(function (d) {
          d.sections.forEach(function (s) {
            if (s._isAutoFaq) return;
            s.articles.forEach(function (a) {
              var hay = UI.foldChars(a.title + ' \n ' + a.content);
              if (tokens.every(function (t) { return hay.indexOf(t) !== -1; })) results.push({ d: d, s: s, a: a, title: UI.foldChars(a.title) });
            });
          });
        });
        results.sort(function (x, y) {
          var xt = tokens.every(function (t) { return x.title.indexOf(t) !== -1; }) ? 0 : 1;
          var yt = tokens.every(function (t) { return y.title.indexOf(t) !== -1; }) ? 0 : 1;
          return xt - yt;
        });
        main.appendChild(h('button', { class: 'btn btn-secondary btn-sm back-list', type: 'button', onclick: function () { st.q = ''; searchInput.value = ''; clearBtn.hidden = true; st.detail = false; refresh(); } }, '← Về mục lục'));
        main.appendChild(h('h2', null, results.length ? 'Tìm thấy ' + results.length + ' kết quả cho “' + st.q.trim() + '”' : 'Không tìm thấy kết quả'));
        if (!results.length) main.appendChild(h('p', { class: 'empty' }, 'Hãy thử từ khoá khác, ngắn gọn hơn (ví dụ: “phép”, “lương”, “kỷ luật”).'));
        results.slice(0, 60).forEach(function (r) {
          main.appendChild(h('div', null,
            h('div', { class: 'result-meta' }, (laws.length > 1 ? r.d.title + ' › ' : '') + r.s.title),
            articleNode(r.a, tokens, results.length <= 4)));
        });
        if (results.length > 60) main.appendChild(h('p', { class: 'empty' }, 'Còn nhiều kết quả khác. Hãy nhập thêm từ khoá để thu hẹp.'));
        return;
      }
      var s = curSec();
      if (!s) {
        var d = curDoc();
        main.appendChild(h('h2', null, d.title));
        main.appendChild(h('p', { class: 'result-meta' }, 'Chọn một mục ở danh sách bên trái để xem nội dung, hoặc dùng ô tìm kiếm phía trên.'));
        return;
      }
      main.appendChild(h('button', { class: 'btn btn-secondary btn-sm back-list', type: 'button', onclick: function () { st.detail = false; refresh(); window.scrollTo(0, 0); } }, '← Danh sách mục'));
      main.appendChild(h('h2', null, s.title));
      s.articles.forEach(function (a) { main.appendChild(articleNode(a, [], s.articles.length === 1)); });
    }

    function refresh() {
      if (!st.secId || !curDoc().sections.some(function (s) { return s.id === st.secId; })) {
        st.secId = window.matchMedia('(max-width: 860px)').matches ? null : (curDoc().sections[0] || {}).id || null;
      }
      var searching = st.q.trim().length >= 2;
      layout.className = 'lookup' + (st.detail || searching ? ' detail' : '');
      drawTabs(); drawList(); drawMain();
    }

    var timer = null;
    searchInput.addEventListener('input', function () {
      clearBtn.hidden = !searchInput.value;
      clearTimeout(timer);
      timer = setTimeout(function () { st.q = searchInput.value; if (st.q.trim().length >= 2) st.detail = true; refresh(); }, 180);
    });

    setView(h('div', null,
      h('div', { class: 'search-box' }, searchInput, clearBtn),
      tabs, layout));
    refresh();
  }

  /* ============================== Thông tin người làm bài ============================== */
  function viewInfo() {
    var q = settings.quiz;
    if (!q.enabled || !q.available) {
      return setView(h('div', { class: 'card form-card' },
        h('h1', null, 'Bài kiểm tra'),
        h('div', { class: 'notice' }, !q.enabled ? 'Bài kiểm tra hiện đang đóng. Vui lòng quay lại sau.' : 'Chưa có câu hỏi trong ngân hàng đề. Vui lòng quay lại sau.'),
        h('a', { class: 'btn btn-secondary btn-block', href: '#/' }, 'Về trang chủ')));
    }
    var last = state.lastUser || {};
    var touched = {};
    var nameIn = h('input', { class: 'input', id: 'name', type: 'text', placeholder: 'Nguyễn Văn A', autocomplete: 'name', maxlength: '60', value: last.name || '' });
    var nameErr = h('div', { class: 'field-error', role: 'alert' });
    var yearIn = h('input', { class: 'input year-in', id: 'birthYear', type: 'text', inputmode: 'numeric', placeholder: 'Nhập hoặc chọn năm sinh (ví dụ: 1990)', maxlength: '4', autocomplete: 'off', value: last.birthYear || '' });
    var yearErr = h('div', { class: 'field-error', role: 'alert' });
    var yearSel = h('select', { class: 'year-pick-native', 'aria-label': 'Chọn năm sinh từ danh sách', title: 'Chọn năm sinh từ danh sách' }, h('option', { value: '' }, 'Chọn năm sinh'));
    for (var yy = V.MAX_YEAR; yy >= V.MIN_YEAR; yy--) yearSel.appendChild(h('option', { value: String(yy) }, String(yy)));
    yearSel.value = last.birthYear ? String(last.birthYear) : '';
    var yearCombo = h('div', { class: 'year-combo' },
      yearIn,
      h('div', { class: 'year-pick-wrap', 'aria-hidden': 'false' },
        h('span', { class: 'year-pick-ico', 'aria-hidden': 'true' }, '▾'),
        yearSel));

    var submitBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Xác nhận');
    var formErr = h('div', { class: 'field-error', role: 'alert', style: { textAlign: 'center' } });

    function show(input, errEl, res) {
      errEl.textContent = res.ok ? '' : res.message;
      input.classList.toggle('invalid', !res.ok);
      input.setAttribute('aria-invalid', res.ok ? 'false' : 'true');
    }
    function checkName(force) {
      var v = nameIn.value;
      var res = V.validateName(v);
      // Lỗi ký tự (số, ký tự đặc biệt) báo ngay khi gõ; lỗi còn lại báo khi rời ô / bấm xác nhận
      var badChars = /[^A-Za-zÀ-ỹĐđ\s]/.test(v.normalize('NFC'));
      if (res.ok || force || touched.name || (badChars && v.trim())) show(nameIn, nameErr, res);
      else { nameErr.textContent = ''; nameIn.classList.remove('invalid'); }
      return res;
    }
    function checkYear(force) {
      var res = V.validateYear(yearIn.value);
      if (res.ok) yearSel.value = String(res.value);
      else yearSel.value = '';
      if (force || touched.year || yearIn.value.length === 4) show(yearIn, yearErr, res);
      else { yearErr.textContent = ''; yearIn.classList.remove('invalid'); }
      return res;
    }

    nameIn.addEventListener('input', function () { checkName(false); });
    nameIn.addEventListener('blur', function () { touched.name = true; checkName(false); });
    // Năm sinh: chỉ cho nhập số (tối đa 4 chữ số)
    yearIn.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length > 1) return; // phím điều khiển
      if (!/[0-9]/.test(e.key)) e.preventDefault();
    });
    yearIn.addEventListener('input', function () {
      var f = V.formatYearInput(yearIn.value);
      if (f !== yearIn.value) yearIn.value = f;
      checkYear(false);
    });
    yearIn.addEventListener('blur', function () { touched.year = true; checkYear(false); });
    yearSel.addEventListener('change', function () {
      yearIn.value = yearSel.value;
      touched.year = true;
      checkYear(true);
    });

    var form = h('form', { class: 'card form-card', novalidate: true },
      h('h1', null, 'Thông tin người làm bài'),
      h('p', { class: 'lead' }, 'Vui lòng nhập thông tin trước khi bắt đầu.'),
      h('div', { class: 'quiz-info' }, 'Bài gồm ' + q.numQuestions + ' câu trắc nghiệm, thời gian ' + q.durationMinutes + ' phút. Đạt khi trả lời đúng từ ' + q.passScore + '/' + q.numQuestions + ' câu.'),
      h('div', { class: 'field' }, h('label', { for: 'name' }, 'Họ và tên'), nameIn, nameErr),
      h('div', { class: 'field' },
        h('label', { for: 'birthYear' }, 'Năm sinh ', h('span', { class: 'label-hint' }, '(Từ ' + V.MIN_YEAR + ' đến ' + V.MAX_YEAR + ')')),
        yearCombo,
        yearErr),
      formErr,
      h('div', { class: 'form-actions' },
        h('button', { class: 'btn btn-secondary', type: 'button', onclick: function () { go('#/'); } }, 'Huỷ'),
        submitBtn));

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      formErr.textContent = '';
      var rn = checkName(true), ry = checkYear(true);
      if (!rn.ok) return nameIn.focus();
      if (!ry.ok) return yearIn.focus();
      submitBtn.disabled = true;
      submitBtn.textContent = 'Đang chuẩn bị đề...';
      try {
        var data = await api('/api/quiz/start', { method: 'POST', body: { name: rn.value, birthYear: ry.value } });
        state.lastUser = { name: rn.value, birthYear: ry.value };
        startExam(data);
        go('#/lam-bai');
      } catch (err) {
        if (err.data && err.data.errors) {
          if (err.data.errors.name) show(nameIn, nameErr, { ok: false, message: err.data.errors.name });
          if (err.data.errors.birthYear) show(yearIn, yearErr, { ok: false, message: err.data.errors.birthYear });
        } else formErr.textContent = err.message;
        submitBtn.disabled = false;
        submitBtn.textContent = 'Xác nhận';
      }
    });
    setView(form);
    nameIn.focus();
  }

  /* ============================== Làm bài ============================== */
  function readSaved() {
    try { return JSON.parse(localStorage.getItem(LS_SESSION) || 'null'); } catch (e) { return null; }
  }
  function clearSaved() { try { localStorage.removeItem(LS_SESSION); } catch (e) {} }
  function persist() {
    var ex = state.exam;
    if (!ex) return;
    try { localStorage.setItem(LS_SESSION, JSON.stringify({ sessionId: ex.sessionId, answers: ex.answers, idx: ex.idx })); } catch (e) {}
  }

  function startExam(data, saved) {
    var n = data.questions.length;
    var answers = new Array(n).fill(null);
    var idx = 0;
    if (saved && saved.sessionId === data.sessionId && Array.isArray(saved.answers) && saved.answers.length === n) {
      answers = saved.answers.map(function (a, qi) {
        var maxOpt = (data.questions[qi] && data.questions[qi].options) ? data.questions[qi].options.length : 6;
        return Number.isInteger(a) && a >= 0 && a < maxOpt ? a : null;
      });
      idx = Math.min(n - 1, Math.max(0, saved.idx | 0));
    }
    state.exam = {
      sessionId: data.sessionId,
      questions: data.questions,
      answers: answers,
      idx: idx,
      endsAt: Date.now() + data.remainingSec * 1000,
      submitting: false
    };
    state.result = null;
    persist();
  }

  async function viewExam() {
    if (!state.exam) {
      var saved = readSaved();
      if (!saved) return go('#/kiem-tra');
      loading();
      try {
        var data = await api('/api/quiz/resume/' + saved.sessionId);
        startExam(data, saved);
      } catch (e) {
        clearSaved();
        return go('#/kiem-tra');
      }
    }
    var ex = state.exam;
    var n = ex.questions.length;
    var qPanel = h('section', { class: 'q-panel', 'aria-live': 'polite' });
    var grid = h('div', { class: 'q-grid' });
    var timers = [];

    function answeredCount() { return ex.answers.filter(function (a) { return a !== null; }).length; }

    function drawQuestion() {
      var q = ex.questions[ex.idx];
      clear(qPanel);
      qPanel.appendChild(h('div', { class: 'q-head' }, h('span', null, 'Câu ' + (ex.idx + 1) + '/' + n), h('span', null, 'Đã làm ' + answeredCount() + '/' + n)));
      qPanel.appendChild(h('div', { class: 'progress' }, h('div', { style: { width: ((ex.idx + 1) / n * 100) + '%' } })));
      qPanel.appendChild(h('h2', { class: 'q-text' }, (ex.idx + 1) + '. ' + q.text));
      var opts = h('div', { class: 'options', role: 'radiogroup', 'aria-label': 'Các đáp án' });
      q.options.forEach(function (text, i) {
        var sel = ex.answers[ex.idx] === i;
        opts.appendChild(h('button', {
          class: 'option' + (sel ? ' selected' : ''), type: 'button', role: 'radio', 'aria-checked': sel ? 'true' : 'false',
          onclick: function () {
            ex.answers[ex.idx] = ex.answers[ex.idx] === i ? null : i; // bấm lại để bỏ chọn
            persist(); drawQuestion(); drawGrid();
          }
        }, h('span', { class: 'letter' }, 'ABCDEF'[i] || String(i + 1)), h('span', { class: 'txt' }, text)));
      });
      qPanel.appendChild(opts);
      qPanel.appendChild(h('div', { class: 'q-nav' },
        h('button', { class: 'btn btn-secondary', type: 'button', disabled: ex.idx === 0, onclick: function () { goto(ex.idx - 1); } }, '← Câu trước'),
        ex.idx < n - 1
          ? h('button', { class: 'btn btn-primary', type: 'button', onclick: function () { goto(ex.idx + 1); } }, 'Câu sau →')
          : h('button', { class: 'btn btn-accent', type: 'button', onclick: function () { confirmSubmit(); } }, 'Nộp bài')));
    }
    function goto(i) { ex.idx = Math.max(0, Math.min(n - 1, i)); persist(); drawQuestion(); drawGrid(); }
    function drawGrid() {
      clear(grid);
      ex.questions.forEach(function (q, i) {
        grid.appendChild(h('button', {
          class: 'q-dot' + (ex.answers[i] !== null ? ' done' : '') + (i === ex.idx ? ' current' : ''), type: 'button',
          'aria-label': 'Câu ' + (i + 1) + (ex.answers[i] !== null ? ' (đã làm)' : ' (chưa làm)'),
          'aria-current': i === ex.idx ? 'true' : null,
          onclick: function () { goto(i); }
        }, String(i + 1)));
      });
    }

    async function confirmSubmit() {
      var left = n - answeredCount();
      var ok = await modal({
        title: 'Nộp bài?',
        body: left > 0 ? h('p', null, 'Bạn còn ', h('b', { style: { color: '#c62828' } }, left + ' câu chưa làm'), '. Bạn có chắc chắn muốn nộp bài không?') : h('p', null, 'Bạn đã trả lời tất cả ' + n + ' câu. Nộp bài ngay?'),
        buttons: [{ label: 'Làm tiếp', value: false, kind: 'secondary' }, { label: 'Nộp bài', value: true, kind: 'primary' }],
        cancelValue: false
      });
      if (ok) submitExam(false);
    }

    var timerA = h('div', { class: 'timer', role: 'timer', 'aria-label': 'Thời gian còn lại' }, '--:--');
    var timerB = h('div', { class: 'timer', 'aria-hidden': 'true' }, '--:--');
    timers = [timerA, timerB];
    var tick = function () {
      var rem = Math.max(0, Math.ceil((ex.endsAt - Date.now()) / 1000));
      var txt = String(Math.floor(rem / 60)).padStart(2, '0') + ':' + String(rem % 60).padStart(2, '0');
      timers.forEach(function (t) { t.textContent = txt; t.classList.toggle('low', rem <= 60); });
      if (rem <= 0) { stopTimer(); submitExam(true); }
    };

    var side = h('aside', { class: 'side' },
      h('h2', null, 'Danh sách câu hỏi'),
      grid,
      h('div', { class: 'legend' }, h('span', null, h('i', { style: { background: '#e5e8ee' } }), 'Chưa làm'), h('span', null, h('i', { style: { background: '#2563eb' } }), 'Đã làm')),
      h('div', { class: 'timer-box' }, h('div', { class: 'timer-label' }, 'Thời gian còn lại'), timerA,
        h('button', { class: 'btn submit-btn', type: 'button', onclick: confirmSubmit }, 'Nộp bài')));
    var mobileBar = h('div', { class: 'mobile-bar' }, timerB, h('button', { class: 'btn', type: 'button', onclick: confirmSubmit }, 'Nộp bài'));

    setView(h('div', { class: 'exam-page' }, h('div', { class: 'exam' }, qPanel, side), mobileBar));
    drawQuestion(); drawGrid();
    stopTimer();
    tick();
    state.timer = setInterval(tick, 250);
  }

  async function submitExam(auto) {
    var ex = state.exam;
    if (!ex || ex.submitting) return;
    ex.submitting = true;
    stopTimer();
    var wrap = h('div', { class: 'loading' }, h('div', { class: 'spinner' }), auto ? 'Hết giờ! Đang nộp bài...' : 'Đang chấm bài...');
    setView(wrap);
    for (var attempt = 0; attempt < 5; attempt++) {
      try {
        var res = await api('/api/quiz/submit', { method: 'POST', body: { sessionId: ex.sessionId, answers: ex.answers } });
        state.result = res;
        state.exam = null;
        clearSaved();
        return go('#/ket-qua');
      } catch (e) {
        if (e.status === 404) {
          state.exam = null; clearSaved();
          toast(e.message, 'error');
          return go('#/');
        }
        await new Promise(function (r) { setTimeout(r, 2500); });
      }
    }
    ex.submitting = false;
    setView(h('div', { class: 'card empty' }, h('p', null, 'Không nộp được bài do lỗi kết nối. Bài làm của bạn vẫn được giữ lại.'),
      h('button', { class: 'btn btn-primary', onclick: function () { submitExam(false); } }, 'Thử nộp lại')));
  }

  /* ============================== Kết quả ============================== */
  function viewResult() {
    var r = state.result;
    if (!r) return go('#/');
    var wrong = r.review.filter(function (x) { return !x.isCorrect; });
    var filter = wrong.length ? 'wrong' : 'all';
    var list = h('div', null);
    var tabs = h('div', { class: 'doc-tabs' });

    function draw() {
      clear(tabs);
      [['wrong', 'Câu sai (' + wrong.length + ')'], ['all', 'Tất cả (' + r.review.length + ')']].forEach(function (t) {
        tabs.appendChild(h('button', { class: 'doc-tab' + (filter === t[0] ? ' active' : ''), type: 'button', onclick: function () { filter = t[0]; draw(); } }, t[1]));
      });
      clear(list);
      var items = filter === 'wrong' ? wrong : r.review;
      if (!items.length) list.appendChild(h('p', { class: 'empty' }, 'Chúc mừng! Bạn trả lời đúng tất cả các câu.'));
      items.forEach(function (x) {
        var badge = x.chosen === null ? h('span', { class: 'rv-badge skip' }, 'Chưa trả lời') : x.isCorrect ? h('span', { class: 'rv-badge ok' }, 'Đúng') : h('span', { class: 'rv-badge bad' }, 'Sai');
        list.appendChild(h('article', { class: 'rv ' + (x.isCorrect ? 'ok' : 'bad') },
          badge,
          h('div', { class: 'rv-q' }, 'Câu ' + x.no + '. ' + x.text),
          x.options.map(function (o, i) {
            var cls = 'rv-opt' + (i === x.correct ? ' right' : i === x.chosen ? ' wrong' : '');
            var tag = i === x.correct ? (x.chosen === i ? '✓ Bạn chọn · Đáp án đúng' : '✓ Đáp án đúng') : i === x.chosen ? '✗ Bạn chọn' : '';
            return h('div', { class: cls }, h('b', null, ('ABCDEF'[i] || String(i + 1)) + '.'), h('span', null, o), tag ? h('span', { class: 'rv-tag' }, tag) : null);
          }),
          x.explanation ? h('div', { class: 'rv-note' }, h('b', null, 'Giải thích: '), x.explanation) : null,
          x.reference ? h('div', { class: 'rv-note' }, h('b', null, 'Căn cứ: '), x.reference) : null));
      });
    }

    setView(h('div', null,
      h('section', { class: 'card score-card' },
        h('div', { class: 'name' }, r.name),
        h('div', { class: 'score-big' }, String(r.score), h('small', null, ' / ' + r.total)),
        h('div', { class: 'verdict ' + (r.passed ? 'pass' : 'nopass') }, r.passed ? '✓ ĐẠT' : 'CHƯA ĐẠT'),
        h('div', { class: 'score-meta' }, 'Điểm đạt: từ ' + r.passScore + '/' + r.total + ' câu · Thời gian làm bài: ' + UI.fmtDuration(r.durationSec)),
        h('div', { class: 'result-actions' },
          h('button', { class: 'btn btn-primary', type: 'button', onclick: function () { go('#/kiem-tra'); } }, 'Làm lại'),
          h('a', { class: 'btn btn-secondary', href: '#/bang-xep-hang' }, 'Bảng xếp hạng'),
          h('a', { class: 'btn btn-secondary', href: '#/tra-cuu' }, 'Về phần ' + (settings.lookupTitle.toLowerCase())),
          h('a', { class: 'btn btn-secondary', href: '#/' }, 'Trang chủ'))),
      h('section', { class: 'review' }, h('h2', null, 'Xem lại bài làm'), tabs, list)));
    draw();
  }

  /* ============================== Bảng xếp hạng ============================== */
  async function viewLeaderboard() {
    loading();
    var list;
    try { list = await api('/api/leaderboard'); }
    catch (e) { return errorView(e.message, viewLeaderboard); }

    var body;
    if (!list.length) {
      body = h('div', { class: 'empty' }, 'Chưa có lượt làm bài nào. Hãy là người đầu tiên tham gia kiểm tra!');
    } else {
      body = h('div', { style: { overflowX: 'auto' } },
        h('table', { class: 'lb-table' },
          h('thead', null, h('tr', null,
            h('th', { class: 'col-rank' }, 'Hạng'),
            h('th', { class: 'col-name' }, 'Họ và tên'),
            h('th', { class: 'col-score' }, 'Điểm'),
            h('th', { class: 'col-time' }, 'Thời gian'))),
          h('tbody', null, list.map(function (r) {
            return h('tr', null,
              h('td', { class: 'num col-rank' }, r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : String(r.rank)),
              h('td', { class: 'col-name' }, h('b', null, r.name)),
              h('td', { class: 'num col-score' }, String(r.score)),
              h('td', { class: 'num col-time' }, UI.fmtDuration(r.durationSec)));
          }))));
    }

    setView(h('div', { class: 'lb-wrap' },
      h('div', { class: 'page-head' },
        h('a', { class: 'btn btn-secondary btn-sm', href: '#/' }, '← Trang chủ'),
        h('h1', null, 'Bảng xếp hạng'),
        h('a', { class: 'btn btn-primary btn-sm', href: '#/kiem-tra' }, 'Làm bài kiểm tra')),
      h('div', { class: 'card lb-card' }, body)));
  }

  /* ============================== Điều hướng ============================== */
  function route() {
    var hash = (location.hash || '#/').replace(/^#/, '');
    if (!settings) return;
    if (hash !== '/lam-bai') stopTimer();
    switch (hash) {
      case '/tra-cuu': return viewLookup();
      case '/kiem-tra': return viewInfo();
      case '/lam-bai': return viewExam();
      case '/ket-qua': return viewResult();
      case '/bang-xep-hang': return viewLeaderboard();
      default: return viewHome();
    }
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('beforeunload', function (e) {
    if (state.exam && !state.exam.submitting) { e.preventDefault(); e.returnValue = ''; }
  });

  (async function init() {
    try {
      await loadSettings();
      route();
    } catch (e) {
      errorView(e.message, function () { location.reload(); });
    }
  })();
})();
