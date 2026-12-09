(function () {
  'use strict';
  var h = UI.h, clear = UI.clear, api = UI.api, toast = UI.toast, modal = UI.modal;
  var root = document.getElementById('root');
  var ME = null;

  function fmtDate(iso) { return new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }); }
  function download(url) { window.location.href = url; }
  async function confirmDanger(title, text, label) {
    return modal({ title: title, body: h('p', null, text), buttons: [{ label: 'Huỷ', value: false, kind: 'secondary' }, { label: label || 'Xoá', value: true, kind: 'danger' }], cancelValue: false });
  }

  /** Hộp thoại có biểu mẫu: onSave có thể ném lỗi để hiện thông báo mà không đóng hộp. */
  function dialog(title, body, onSave, saveLabel, wide) {
    return new Promise(function (resolve) {
      var errEl = h('div', { class: 'field-error', role: 'alert' });
      var saveBtn = h('button', { class: 'btn btn-primary', type: 'button' }, saveLabel || 'Lưu');
      var close = function (v) { document.removeEventListener('keydown', onKey); overlay.remove(); resolve(v); };
      var onKey = function (e) { if (e.key === 'Escape') close(false); };
      saveBtn.addEventListener('click', async function () {
        errEl.textContent = '';
        saveBtn.disabled = true;
        try { await onSave(); close(true); } catch (e) { errEl.textContent = e.message; saveBtn.disabled = false; }
      });
      var overlay = h('div', { class: 'modal-overlay' },
        h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true' },
          h('h2', { class: 'modal-title' }, title), h('div', { class: 'modal-body' }, body), errEl,
          h('div', { class: 'modal-actions' }, h('button', { class: 'btn btn-secondary', type: 'button', onclick: function () { close(false); } }, 'Huỷ'), saveBtn)));
      document.body.appendChild(overlay);
      document.addEventListener('keydown', onKey);
    });
  }

  function field(label, input, hint) {
    return h('div', { class: 'a-field' }, h('label', null, label), input, hint ? h('p', { class: 'a-hint' }, hint) : null);
  }

  function makeEyeIcon(visible) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (visible) {
      // Mắt gạch chéo (đang hiện mật khẩu -> bấm để ẩn)
      [
        ['path', { d: 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94' }],
        ['path', { d: 'M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19' }],
        ['path', { d: 'M14.12 14.12a3 3 0 1 1-4.24-4.24' }],
        ['line', { x1: '1', y1: '1', x2: '23', y2: '23' }]
      ].forEach(function (item) {
        var el = document.createElementNS(ns, item[0]);
        Object.keys(item[1]).forEach(function (k) { el.setAttribute(k, item[1][k]); });
        svg.appendChild(el);
      });
    } else {
      // Mắt mở (đang ẩn mật khẩu -> bấm để hiện)
      [
        ['path', { d: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z' }],
        ['circle', { cx: '12', cy: '12', r: '3' }]
      ].forEach(function (item) {
        var el = document.createElementNS(ns, item[0]);
        Object.keys(item[1]).forEach(function (k) { el.setAttribute(k, item[1][k]); });
        svg.appendChild(el);
      });
    }
    return svg;
  }

  function pwWrap(input) {
    var shown = false;
    var toggle = h('button', {
      class: 'pw-toggle',
      type: 'button',
      'aria-label': 'Hiện mật khẩu',
      'aria-pressed': 'false',
      title: 'Hiện mật khẩu'
    });
    function sync() {
      input.type = shown ? 'text' : 'password';
      clear(toggle).appendChild(makeEyeIcon(shown));
      var lbl = shown ? 'Ẩn mật khẩu' : 'Hiện mật khẩu';
      toggle.setAttribute('aria-label', lbl);
      toggle.setAttribute('title', lbl);
      toggle.setAttribute('aria-pressed', shown ? 'true' : 'false');
    }
    toggle.addEventListener('click', function () {
      shown = !shown;
      sync();
      input.focus();
    });
    sync();
    return h('div', { class: 'pw-wrap' }, input, toggle);
  }

  /* ============================== Đăng nhập ============================== */
  function showLogin(msg) {
    var user = h('input', { class: 'a-in', type: 'text', autocomplete: 'username', placeholder: 'Tên đăng nhập' });
    var pass = h('input', { class: 'a-in', type: 'password', autocomplete: 'current-password', placeholder: 'Mật khẩu' });
    var err = h('div', { class: 'field-error', role: 'alert' }, msg || '');
    var btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Đăng nhập');
    var form = h('form', { class: 'a-card' }, h('h2', { style: { fontSize: '1.4rem', marginBottom: '16px' } }, 'Đăng nhập quản trị'),
      field('Tên đăng nhập', user), field('Mật khẩu', pwWrap(pass)), err, h('div', { style: { height: '10px' } }), btn,
      h('p', { class: 'a-hint', style: { textAlign: 'center', marginTop: '14px' } }, h('a', { href: '/' }, '← Về trang web')));
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      btn.disabled = true; err.textContent = '';
      try {
        var r = await api('/api/admin/login', { method: 'POST', body: { username: user.value.trim(), password: pass.value } });
        ME = r; start();
      } catch (ex) { err.textContent = ex.message; btn.disabled = false; pass.value = ''; pass.focus(); }
    });
    clear(root).appendChild(h('div', { class: 'login-wrap' }, form));
    user.focus();
  }

  /* ============================== Khung quản trị ============================== */
  var TABS = [['results', 'Kết quả bài kiểm tra'], ['settings', 'Giao diện & cài đặt'], ['laws', 'Văn bản tra cứu'], ['questions', 'Ngân hàng câu hỏi'], ['account', 'Tài khoản']];
  var current = 'results';
  var content = null;

  async function start() {
    var tabsEl = h('div', { class: 'a-tabs-inner', role: 'tablist' });
    content = h('main', { class: 'a-main' });
    function drawTabs() {
      clear(tabsEl);
      TABS.forEach(function (t) {
        tabsEl.appendChild(h('button', { class: 'a-tab' + (current === t[0] ? ' active' : ''), role: 'tab', type: 'button', onclick: function () { current = t[0]; drawTabs(); render(); } }, t[1]));
      });
    }
    clear(root).appendChild(h('div', null,
      h('header', { class: 'a-top' }, h('div', { class: 'a-top-inner' },
        h('h1', null, 'Quản trị website VYCSC'),
        h('a', { class: 'btn btn-secondary', href: '/', target: '_blank', rel: 'noopener' }, 'Xem trang web ↗'),
        h('button', { class: 'btn btn-secondary', type: 'button', onclick: async function () { await api('/api/admin/logout', { method: 'POST' }); ME = null; showLogin(); } }, 'Đăng xuất'))),
      h('nav', { class: 'a-tabs' }, tabsEl), content));
    drawTabs();
    if (ME && ME.mustChange) current = 'account', drawTabs();
    render();
  }

  async function render() {
    clear(content).appendChild(h('div', { class: 'loading' }, h('div', { class: 'spinner' }), 'Đang tải...'));
    try {
      var views = { results: viewResults, settings: viewSettings, laws: viewLaws, questions: viewQuestions, account: viewAccount };
      var node = await views[current]();
      clear(content).appendChild(node);
    } catch (e) {
      if (e.status === 401) { ME = null; return showLogin('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại'); }
      clear(content).appendChild(h('div', { class: 'a-card' }, 'Lỗi: ' + e.message));
    }
  }

  /* ============================== Kết quả ============================== */
  async function viewResults() {
    var r = await Promise.all([api('/api/admin/results'), api('/api/admin/results/stats')]);
    var rows = r[0], st = r[1];
    var tbody = h('tbody');
    var search = h('input', { class: 'a-in', type: 'search', placeholder: 'Tìm theo họ tên...', style: { maxWidth: '320px' } });
    function draw() {
      var q = UI.foldChars(search.value.trim());
      clear(tbody);
      var list = rows.filter(function (x) { return !q || UI.foldChars(x.name).indexOf(q) !== -1; });
      if (!list.length) tbody.appendChild(h('tr', null, h('td', { colspan: '8', style: { textAlign: 'center', color: '#5b6678' } }, 'Chưa có kết quả nào')));
      list.slice(0, 500).forEach(function (x, i) {
        tbody.appendChild(h('tr', null,
          h('td', { class: 'num' }, String(i + 1)), h('td', null, x.name), h('td', { class: 'num' }, x.birthYear || ''),
          h('td', { class: 'num' }, x.score + '/' + x.total),
          h('td', { class: 'num' }, h('span', { class: 'pill ' + (x.passed ? 'ok' : 'no') }, x.passed ? 'Đạt' : 'Chưa đạt')),
          h('td', { class: 'num' }, UI.fmtDuration(x.durationSec)), h('td', null, fmtDate(x.submittedAt)),
          h('td', null, h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: async function () {
            if (await confirmDanger('Xoá kết quả?', 'Xoá kết quả của ' + x.name + '?')) { await api('/api/admin/results/' + x.id, { method: 'DELETE' }); render(); }
          } }, 'Xoá'))));
      });
    }
    search.addEventListener('input', draw);
    var node = h('div', null,
      h('div', { class: 'stat-grid' },
        h('div', { class: 'stat' }, h('b', null, String(st.total)), h('span', null, 'Lượt làm bài')),
        h('div', { class: 'stat' }, h('b', null, Math.round(st.passRate * 100) + '%'), h('span', null, 'Tỷ lệ đạt (' + st.passed + ' lượt)')),
        h('div', { class: 'stat' }, h('b', null, Math.round(st.avgPercent * 100) + '%'), h('span', null, 'Điểm trung bình')),
        h('div', { class: 'stat' }, h('b', null, st.total ? Math.round((st.total - st.passed) / st.total * 100) + '%' : '0%'), h('span', null, 'Tỷ lệ chưa đạt'))),
      st.mostWrong.length ? h('div', { class: 'a-card' }, h('h2', null, 'Câu hỏi bị sai nhiều nhất'),
        h('div', { class: 'a-table-wrap' }, h('table', { class: 'a-table' },
          h('thead', null, h('tr', null, h('th', null, 'Câu hỏi'), h('th', null, 'Số lần sai'), h('th', null, 'Tỷ lệ sai'))),
          h('tbody', null, st.mostWrong.map(function (m) { return h('tr', null, h('td', null, m.text), h('td', { class: 'num' }, m.wrong + '/' + m.total), h('td', { class: 'num' }, Math.round(m.wrong / m.total * 100) + '%')); }))))) : null,
      h('div', { class: 'a-card' }, h('h2', null, 'Danh sách người làm bài'),
        h('div', { class: 'a-row', style: { marginBottom: '14px' } }, search,
          h('button', { class: 'btn btn-accent btn-sm', type: 'button', onclick: function () { download('/api/admin/results/export'); } }, '⬇ Xuất Excel'),
          h('button', { class: 'btn btn-secondary btn-sm', type: 'button', disabled: !rows.length, onclick: async function () {
            if (await confirmDanger('Xoá toàn bộ kết quả?', 'Toàn bộ ' + rows.length + ' kết quả sẽ bị xoá và không thể khôi phục. Hãy xuất Excel trước nếu cần lưu.', 'Xoá tất cả')) { await api('/api/admin/results/delete-all', { method: 'POST' }); render(); }
          } }, 'Xoá tất cả')),
        h('div', { class: 'a-table-wrap' }, h('table', { class: 'a-table' },
          h('thead', null, h('tr', null, ['STT', 'Họ và tên', 'Năm sinh', 'Điểm', 'Kết quả', 'Thời gian', 'Nộp lúc', ''].map(function (t) { return h('th', null, t); }))), tbody))));
    draw();
    return node;
  }

  /* ============================== Giao diện & cài đặt ============================== */
  async function viewSettings() {
    var data = await api('/api/admin/settings');
    var s = data.settings;
    var inputs = {};
    function text(key, label, hint, area) {
      var el = h(area ? 'textarea' : 'input', { class: area ? 'a-ta' : 'a-in', type: 'text', value: s[key], style: area ? { minHeight: '70px' } : null });
      if (area) el.value = s[key];
      inputs[key] = el;
      return field(label, el, hint);
    }
    function color(key, label) {
      var el = h('input', { type: 'color', value: s[key], style: { width: '80px', height: '44px', border: '2px solid #dde3ee', borderRadius: '10px', padding: '2px', background: '#fff' } });
      inputs[key] = el;
      return field(label, el);
    }
    var q = s.quiz;
    var qi = {
      enabled: h('input', { type: 'checkbox', checked: q.enabled }),
      numQuestions: h('input', { class: 'a-in', type: 'number', min: '1', max: '200', value: q.numQuestions }),
      durationMinutes: h('input', { class: 'a-in', type: 'number', min: '1', max: '300', value: q.durationMinutes }),
      passScore: h('input', { class: 'a-in', type: 'number', min: '1', max: '200', value: q.passScore })
    };
    function imageBlock(kind, label, hint) {
      var box = h('div', { class: 'a-field' });
      function draw() {
        clear(box);
        box.appendChild(h('label', null, label));
        box.appendChild(s[kind] ? h('img', { class: 'img-prev', src: s[kind] + '?t=' + Date.now(), alt: label }) : h('div', { class: 'a-hint', style: { marginBottom: '8px' } }, 'Chưa có ảnh (đang dùng mặc định)'));
        var file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true });
        file.addEventListener('change', async function () {
          if (!file.files[0]) return;
          var fd = new FormData(); fd.append('file', file.files[0]);
          try { var r = await api('/api/admin/image/' + kind, { method: 'POST', body: fd }); s[kind] = r.url; toast('Đã cập nhật ảnh'); draw(); }
          catch (e) { toast(e.message, 'error'); }
        });
        box.appendChild(h('div', { class: 'a-row' }, file,
          h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: function () { file.click(); } }, 'Chọn ảnh từ máy tính...'),
          s[kind] ? h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: async function () { await api('/api/admin/image/' + kind, { method: 'DELETE' }); s[kind] = ''; draw(); } }, 'Xoá ảnh') : null));
        box.appendChild(h('p', { class: 'a-hint' }, hint));
      }
      draw();
      return box;
    }
    var saveBtn = h('button', { class: 'btn btn-primary', type: 'button' }, 'Lưu cài đặt');
    saveBtn.addEventListener('click', async function () {
      var body = { quiz: {} };
      Object.keys(inputs).forEach(function (k) { body[k] = inputs[k].value; });
      body.quiz.enabled = qi.enabled.checked;
      body.quiz.shuffleQuestions = true;
      body.quiz.shuffleOptions = true;
      ['numQuestions', 'durationMinutes', 'passScore'].forEach(function (k) { body.quiz[k] = qi[k].value; });
      saveBtn.disabled = true;
      try { var r = await api('/api/admin/settings', { method: 'PUT', body: body }); toast('Đã lưu cài đặt'); render(); }
      catch (e) { toast(e.message, 'error'); saveBtn.disabled = false; }
    });
    return h('div', null,
      h('div', { class: 'a-card' }, h('h2', null, 'Hình ảnh trang web'),
        h('div', { class: 'a-grid' },
          imageBlock('logo', 'Logo (hiển thị góc trên bên trái)', 'Nên dùng ảnh vuông, nền trong suốt hoặc nền màu. Tối đa 3 MB.'),
          imageBlock('heroImage', 'Ảnh banner trang chủ', 'Hiển thị phía trên tiêu đề ở trang chủ. Nên dùng ảnh ngang, tỷ lệ khoảng 3:1. Tối đa 3 MB.'))),
      h('div', { class: 'a-card' }, h('h2', null, 'Nội dung chữ & màu sắc'),
        h('div', { class: 'a-grid' }, text('siteName', 'Tên trang (thanh trên cùng)'), text('orgName', 'Tên đơn vị (dưới tên trang)')),
        text('heroKicker', 'Dòng chữ nhỏ phía trên tiêu đề (trang chủ)'),
        text('heroTitle', 'Tiêu đề lớn trang chủ'),
        text('heroSubtitle', 'Dòng mô tả dưới tiêu đề', null, true),
        h('div', { class: 'a-grid' },
          text('lookupTitle', 'Tên nút thứ nhất'), text('lookupDesc', 'Mô tả nút thứ nhất'), text('quizTitle', 'Tên nút thứ hai')),
        text('footerText', 'Dòng chữ ở chân trang', null, true),
        h('div', { class: 'a-row' }, color('primaryColor', 'Màu chủ đạo (xanh đậm)'), color('accentColor', 'Màu nhấn (xanh lá)'))),
      h('div', { class: 'a-card' }, h('h2', null, 'Cài đặt bài kiểm tra'),
        h('p', { class: 'a-hint', style: { marginBottom: '10px' } }, 'Hiện có ' + data.questionCount + ' câu trong ngân hàng câu hỏi.'),
        h('label', { class: 'a-check' }, qi.enabled, 'Mở bài kiểm tra cho mọi người làm'),
        h('div', { class: 'a-grid', style: { marginTop: '10px' } },
          field('Số câu mỗi đề', qi.numQuestions, 'Lấy ngẫu nhiên từ ngân hàng câu hỏi'), field('Thời gian làm bài (phút)', qi.durationMinutes), field('Điểm đạt (số câu đúng tối thiểu)', qi.passScore)),
        h('p', { class: 'a-hint' }, 'Thứ tự câu hỏi và tất cả các đáp án (A, B, C, D...) luôn được tự động đảo ngẫu nhiên ở mỗi lượt làm bài để đảm bảo công bằng.')),
      h('div', { class: 'a-row right' }, saveBtn));
  }

  /* ============================== Văn bản tra cứu ============================== */
  function showReport(box, res, what) {
    clear(box);
    var ul = h('ul', null);
    (res.errors || []).forEach(function (e) { ul.appendChild(h('li', { class: 'bad' }, (e.row ? 'Dòng/câu ' + e.row + (e.preview ? ' (“' + e.preview + '…”)' : '') + ': ' : '') + e.message)); });
    box.appendChild(h('div', { class: 'report' },
      h('b', { class: 'ok-text' }, what),
      (res.errors && res.errors.length) ? h('div', null, h('div', { style: { marginTop: '6px' } }, res.errors.length + ' mục không nhập được:'), ul) : null));
  }

  async function viewLaws() {
    var laws = await api('/api/admin/laws');
    var report = h('div');
    var fileIn = h('input', { type: 'file', accept: '.docx,.pdf,.txt,.md,.json', hidden: true });
    var titleIn = h('input', { class: 'a-in', type: 'text', placeholder: 'Tên văn bản (không bắt buộc, mặc định lấy theo tên file)' });
    var upBtn = h('button', { class: 'btn btn-primary', type: 'button' }, '⬆ Chọn file từ máy tính và tải lên');
    upBtn.addEventListener('click', function () { fileIn.click(); });
    fileIn.addEventListener('change', async function () {
      var f = fileIn.files[0];
      if (!f) return;
      var fd = new FormData(); fd.append('file', f); fd.append('title', titleIn.value);
      upBtn.disabled = true; upBtn.textContent = 'Đang đọc file...';
      try {
        var r = await api('/api/admin/laws/upload', { method: 'POST', body: fd });
        toast('Đã thêm văn bản: ' + r.sections + ' mục, ' + r.articles + ' điều');
        render();
      } catch (e) { clear(report).appendChild(h('div', { class: 'report bad' }, e.message)); upBtn.disabled = false; upBtn.textContent = '⬆ Chọn file từ máy tính và tải lên'; }
      fileIn.value = '';
    });

    function pasteDialog() {
      var t = h('input', { class: 'a-in', type: 'text', placeholder: 'Tên văn bản' });
      var ta = h('textarea', { class: 'a-ta', style: { minHeight: '260px' }, placeholder: 'Dán nội dung văn bản vào đây. Hệ thống sẽ tự chia theo Chương / Điều nếu có.' });
      dialog('Dán nội dung văn bản', h('div', null, field('Tên văn bản', t), field('Nội dung', ta)), async function () {
        await api('/api/admin/laws/text', { method: 'POST', body: { title: t.value, text: ta.value } });
        toast('Đã thêm văn bản'); render();
      }, 'Thêm văn bản', true);
    }

    var list = h('div');
    if (!laws.length) list.appendChild(h('p', { class: 'a-hint' }, 'Chưa có văn bản nào. Hãy tải file lên ở phía trên.'));
    laws.forEach(function (law, idx) {
      var arts = law.sections.reduce(function (n, s) { return n + s.articles.length; }, 0);
      list.appendChild(h('div', { class: 'law-item' },
        h('div', null, h('b', null, law.title), h('div', { class: 'a-hint' }, law.sections.length + ' mục · ' + arts + ' điều/câu · ' + fmtDate(law.uploadedAt) + (law.fileName ? ' · ' + law.fileName : ''))),
        h('div', { class: 'a-row' },
          idx > 0 ? h('button', { class: 'btn btn-secondary btn-sm', type: 'button', title: 'Đưa lên trên', onclick: async function () { await moveLaw(laws, idx, -1); } }, '↑') : null,
          idx < laws.length - 1 ? h('button', { class: 'btn btn-secondary btn-sm', type: 'button', title: 'Đưa xuống dưới', onclick: async function () { await moveLaw(laws, idx, 1); } }, '↓') : null,
          h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: function () { editLaw(law); } }, 'Xem / sửa nội dung'),
          h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: async function () {
            if (await confirmDanger('Xoá văn bản?', 'Xoá “' + law.title + '”? Nội dung này sẽ biến mất khỏi trang tra cứu.')) { await api('/api/admin/laws/' + law.id, { method: 'DELETE' }); render(); }
          } }, 'Xoá'))));
    });

    return h('div', null,
      h('div', { class: 'a-card' }, h('h2', null, 'Thêm văn bản tra cứu'),
        h('p', { class: 'a-hint', style: { marginBottom: '12px' } }, 'Hỗ trợ file Word (.docx), PDF (có chữ, không phải ảnh scan) và văn bản (.txt). Hệ thống tự chia theo “Chương/Phần” và “Điều”; bạn có thể chỉnh lại sau khi tải lên.'),
        field('Tên văn bản', titleIn),
        h('div', { class: 'a-row' }, fileIn, upBtn, h('button', { class: 'btn btn-secondary', type: 'button', onclick: pasteDialog }, 'Hoặc dán nội dung')),
        report),
      h('div', { class: 'a-card' }, h('h2', null, 'Văn bản đang hiển thị trên trang tra cứu (' + laws.length + ')'), list));
  }

  async function moveLaw(laws, idx, d) {
    var ids = laws.map(function (l) { return l.id; });
    var t = ids[idx]; ids[idx] = ids[idx + d]; ids[idx + d] = t;
    await api('/api/admin/laws-order', { method: 'PUT', body: { ids: ids } });
    render();
  }

  function editLaw(law) {
    var data = JSON.parse(JSON.stringify(law));
    var titleIn = h('input', { class: 'a-in', type: 'text', value: data.title });
    var box = h('div');
    function draw() {
      clear(box);
      data.sections.forEach(function (sec, si) {
        var secTitle = h('input', { class: 'a-in', type: 'text', value: sec.title, 'aria-label': 'Tên mục' });
        secTitle.addEventListener('input', function () { sec.title = secTitle.value; });
        var arts = h('div');
        sec.articles.forEach(function (a, ai) {
          var at = h('input', { class: 'a-in', type: 'text', value: a.title, 'aria-label': 'Tiêu đề' });
          at.addEventListener('input', function () { a.title = at.value; });
          var ac = h('textarea', { class: 'a-ta', 'aria-label': 'Nội dung' }); ac.value = a.content;
          ac.addEventListener('input', function () { a.content = ac.value; });
          arts.appendChild(h('div', { class: 'ed-art' }, at, h('div', { style: { height: '8px' } }), ac,
            h('div', { class: 'a-row', style: { marginTop: '8px' } },
              h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: function () { sec.articles.splice(ai, 1); draw(); } }, 'Xoá điều này'))));
        });
        box.appendChild(h('div', { class: 'ed-sec' },
          h('div', { class: 'a-row' }, h('div', { style: { flex: '1', minWidth: '220px' } }, secTitle),
            h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: function () { data.sections.splice(si, 1); draw(); } }, 'Xoá mục')),
          arts,
          h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: function () { sec.articles.push({ title: 'Điều mới', content: '' }); draw(); } }, '+ Thêm điều')));
      });
      box.appendChild(h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: function () { data.sections.push({ title: 'Mục mới', articles: [{ title: 'Điều mới', content: '' }] }); draw(); } }, '+ Thêm mục (chương/phần)'));
    }
    draw();
    var wrap = h('div', null, field('Tên văn bản', titleIn),
      h('p', { class: 'a-hint', style: { marginBottom: '10px' } }, 'Mẹo: dòng bắt đầu bằng “- ” sẽ thành gạch đầu dòng; dòng bắt đầu bằng “|” (ví dụ | Cột 1 | Cột 2 |) sẽ thành bảng, dòng đầu là tiêu đề cột.'), box);
    dialog('Sửa nội dung văn bản', wrap, async function () {
      data.title = titleIn.value;
      await api('/api/admin/laws/' + law.id, { method: 'PUT', body: data });
      toast('Đã lưu văn bản'); render();
    }, 'Lưu thay đổi', true);
  }

  /* ============================== Ngân hàng câu hỏi ============================== */
  async function viewQuestions() {
    var fetched = await Promise.all([api('/api/admin/questions'), api('/api/admin/laws')]);
    var qs = fetched[0], laws = fetched[1];
    var report = h('div');
    var fileIn = h('input', { type: 'file', accept: '.xlsx,.csv,.docx,.txt,.json,.pdf', hidden: true });
    var mode = { append: h('input', { type: 'radio', name: 'mode', value: 'append', checked: true }), replace: h('input', { type: 'radio', name: 'mode', value: 'replace' }) };
    var trim = h('input', { type: 'checkbox' });
    var upBtn = h('button', { class: 'btn btn-primary', type: 'button' }, '⬆ Chọn file từ máy tính và tải lên');
    upBtn.addEventListener('click', function () { fileIn.click(); });
    fileIn.addEventListener('change', async function () {
      var f = fileIn.files[0];
      if (!f) return;
      if (mode.replace.checked && qs.length && !(await confirmDanger('Thay thế toàn bộ?', 'Toàn bộ ' + qs.length + ' câu hiện có sẽ bị xoá và thay bằng nội dung file mới.', 'Thay thế'))) { fileIn.value = ''; return; }
      var fd = new FormData(); fd.append('file', f); fd.append('mode', mode.replace.checked ? 'replace' : 'append'); fd.append('trim', trim.checked ? 'true' : 'false');
      upBtn.disabled = true; upBtn.textContent = 'Đang đọc file...';
      try {
        var r = await api('/api/admin/questions/upload', { method: 'POST', body: fd });
        toast('Đã nhập ' + r.added + ' câu hỏi');
        await render();
        showReport(report, r, 'Đã nhập ' + r.added + ' câu' + (r.duplicates ? ', bỏ qua ' + r.duplicates + ' câu trùng' : '') + '. Tổng hiện có: ' + r.total + ' câu.');
        content.firstChild.insertBefore(report, content.firstChild.firstChild);
      } catch (e) {
        clear(report);
        showReport(report, { errors: (e.data && e.data.errors) || [] }, e.message);
        upBtn.disabled = false; upBtn.textContent = '⬆ Chọn file từ máy tính và tải lên';
      }
      fileIn.value = '';
    });

    var LETTERS = 'ABCDEF';

    function generatedPreviewDialog(generatedQuestions, sourceTitle, totalCandidates) {
      var items = generatedQuestions.map(function (gq, idx) {
        var optCount = Math.max(3, Math.min(6, (gq.options && gq.options.length) || 4));
        var optIndices = [];
        for (var oi = 0; oi < optCount; oi++) optIndices.push(oi);
        var enabled = h('input', { type: 'checkbox', checked: true });
        var qText = h('textarea', { class: 'a-ta', style: { minHeight: '64px' } }); qText.value = gq.text || '';
        var opts = optIndices.map(function (i) { return h('input', { class: 'a-in', type: 'text', value: (gq.options && gq.options[i]) || '' }); });
        var radios = optIndices.map(function (i) { return h('input', { type: 'radio', name: 'gen-correct-' + idx, checked: gq.correct === i, 'aria-label': 'Đáp án ' + LETTERS[i] }); });
        var refIn = h('input', { class: 'a-in', type: 'text', value: gq.reference || '', placeholder: 'Căn cứ' });
        var expIn = h('input', { class: 'a-in', type: 'text', value: gq.explanation || '', placeholder: 'Giải thích' });
        var card = h('div', { class: 'gen-item' },
          h('div', { class: 'gen-item-head' },
            h('label', { class: 'a-check', style: { margin: 0, fontWeight: 700 } }, enabled, 'Câu ' + (idx + 1)),
            h('span', { class: 'a-hint', style: { margin: 0 } }, gq.reference || '')),
          field('Nội dung câu hỏi', qText),
          h('div', { class: 'a-field' }, h('label', null, optCount + ' đáp án (chọn đáp án đúng; khi làm bài sẽ tự đảo ngẫu nhiên)'),
            optIndices.map(function (i) { return h('div', { class: 'opt-edit' }, radios[i], h('span', { class: 'l' }, LETTERS[i]), opts[i]); })),
          h('div', { class: 'a-grid' }, field('Giải thích', expIn), field('Căn cứ', refIn)));
        return { enabled: enabled, qText: qText, opts: opts, radios: radios, refIn: refIn, expIn: expIn, card: card };
      });
      var infoLine = 'Đã tạo ' + generatedQuestions.length + ' câu hỏi' + (totalCandidates && totalCandidates > generatedQuestions.length ? ' (trong tổng ' + totalCandidates + ' câu có thể trích xuất)' : '') + ' từ “' + sourceTitle + '”. Hãy kiểm tra, chỉnh sửa nếu cần rồi lưu vào ngân hàng đề.';
      var body = h('div', null,
        h('p', { class: 'a-hint', style: { marginBottom: '12px' } }, infoLine),
        items.map(function (it) { return it.card; }));
      dialog('Xem trước câu hỏi tự động tạo (' + generatedQuestions.length + ' câu)', body, async function () {
        var selected = [];
        items.forEach(function (it) {
          if (!it.enabled.checked) return;
          var correct = it.radios.findIndex(function (r) { return r.checked; });
          selected.push({
            text: it.qText.value,
            options: it.opts.map(function (o) { return o.value; }),
            correct: correct < 0 ? 0 : correct,
            explanation: it.expIn.value,
            reference: it.refIn.value
          });
        });
        if (!selected.length) throw new Error('Hãy chọn ít nhất 1 câu hỏi để lưu');
        var res = await api('/api/admin/questions/bulk-save', { method: 'POST', body: { questions: selected, mode: 'append' } });
        toast('Đã lưu ' + res.added + ' câu hỏi mới');
        await render();
        showReport(report, res, 'Đã lưu ' + res.added + ' câu hỏi tự động tạo' + (res.duplicates ? ', bỏ qua ' + res.duplicates + ' câu trùng' : '') + '. Tổng hiện có: ' + res.total + ' câu.');
        content.firstChild.insertBefore(report, content.firstChild.firstChild);
      }, 'Lưu các câu đã chọn', true).catch(function () {});
    }

    // Thẻ tự động đọc nội dung & tạo câu hỏi
    var genSource = laws.length ? 'law' : 'file';
    var genReport = h('div');
    var srcRadios = {
      law: h('input', { type: 'radio', name: 'genSrc', value: 'law', checked: genSource === 'law' }),
      file: h('input', { type: 'radio', name: 'genSrc', value: 'file', checked: genSource === 'file' }),
      text: h('input', { type: 'radio', name: 'genSrc', value: 'text', checked: false })
    };
    var lawSelect = h('select', { class: 'a-sel' });
    if (!laws.length) lawSelect.appendChild(h('option', { value: '' }, '-- Chưa có văn bản luật nào được tải lên --'));
    laws.forEach(function (l) { lawSelect.appendChild(h('option', { value: l.id }, l.title)); });
    var genFileIn = h('input', { type: 'file', accept: '.xlsx,.csv,.docx,.pdf,.txt,.md,.json', hidden: true });
    var genFileLabel = h('span', { class: 'a-hint', style: { margin: 0 } }, 'Chưa chọn file');
    var genFileBtn = h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: function () { genFileIn.click(); } }, 'Chọn file (.xlsx, .docx, .pdf, .txt)...');
    genFileIn.addEventListener('change', function () {
      genFileLabel.textContent = genFileIn.files[0] ? genFileIn.files[0].name : 'Chưa chọn file';
    });
    var genTextIn = h('textarea', { class: 'a-ta', style: { minHeight: '140px' }, placeholder: 'Dán nội dung sổ tay, luật lao động hoặc nội quy vào đây để hệ thống tự đọc và sinh nhiều câu hỏi trắc nghiệm...' });
    var genCountIn = h('input', { class: 'a-in', type: 'number', min: '1', max: '200', value: '50', style: { maxWidth: '120px' } });
    var genOptSel = h('select', { class: 'a-sel', style: { maxWidth: '180px' } },
      h('option', { value: '3' }, '3 đáp án (A, B, C)'),
      h('option', { value: '4', selected: true }, '4 đáp án (A, B, C, D)'),
      h('option', { value: '5' }, '5 đáp án (A–E)'));
    var genBtn = h('button', { class: 'btn btn-accent', type: 'button' }, '✨ Tự động đọc & tạo câu hỏi');

    var boxLaw = h('div', { class: 'a-field' },
      laws.length ? field('Chọn văn bản đã tải lên', lawSelect) : h('p', { class: 'a-hint' }, 'Chưa có văn bản nào ở mục “Văn bản tra cứu”. Bạn có thể tải văn bản lên ở tab đó hoặc chọn nguồn từ file / dán nội dung bên trên.'));
    var boxFile = h('div', { class: 'a-field' }, h('div', { class: 'a-row' }, genFileIn, genFileBtn, genFileLabel));
    var boxText = h('div', { class: 'a-field' }, field('Nội dung văn bản', genTextIn));

    function updateGenSource() {
      genSource = srcRadios.law.checked ? 'law' : srcRadios.file.checked ? 'file' : 'text';
      boxLaw.hidden = genSource !== 'law';
      boxFile.hidden = genSource !== 'file';
      boxText.hidden = genSource !== 'text';
    }
    Object.values(srcRadios).forEach(function (r) { r.addEventListener('change', updateGenSource); });
    updateGenSource();

    genBtn.addEventListener('click', async function () {
      clear(genReport);
      var count = Math.min(200, Math.max(1, parseInt(genCountIn.value, 10) || 50));
      var optionCount = Math.min(5, Math.max(3, parseInt(genOptSel.value, 10) || 4));
      genBtn.disabled = true; genBtn.textContent = 'Đang đọc và tạo câu hỏi...';
      try {
        var r;
        if (genSource === 'file') {
          var f = genFileIn.files[0];
          if (!f) throw new Error('Vui lòng chọn file văn bản trên máy tính');
          var fd = new FormData();
          fd.append('file', f);
          fd.append('count', String(count));
          fd.append('optionCount', String(optionCount));
          r = await api('/api/admin/questions/generate', { method: 'POST', body: fd });
        } else if (genSource === 'law') {
          if (!lawSelect.value) throw new Error('Chưa có văn bản luật nào để đọc');
          r = await api('/api/admin/questions/generate', { method: 'POST', body: { lawId: lawSelect.value, count: count, optionCount: optionCount } });
        } else {
          if (!genTextIn.value.trim()) throw new Error('Vui lòng dán nội dung văn bản');
          r = await api('/api/admin/questions/generate', { method: 'POST', body: { text: genTextIn.value, count: count, optionCount: optionCount } });
        }
        generatedPreviewDialog(r.questions, r.sourceTitle || 'Văn bản', r.totalCandidates);
      } catch (e) {
        clear(genReport).appendChild(h('div', { class: 'report bad' }, e.message));
      } finally {
        genBtn.disabled = false; genBtn.textContent = '✨ Tự động đọc & tạo câu hỏi';
      }
    });

    function questionDialog(q) {
      var isNew = !q;
      q = q || { text: '', options: ['', '', '', ''], correct: 0, explanation: '', reference: '' };
      var optVals = (q.options && q.options.length >= 3) ? q.options.slice() : ['', '', '', ''];
      var correctIdx = Number.isInteger(q.correct) && q.correct >= 0 && q.correct < optVals.length ? q.correct : 0;
      var text = h('textarea', { class: 'a-ta', style: { minHeight: '80px' } }); text.value = q.text;
      var exp = h('textarea', { class: 'a-ta', style: { minHeight: '60px' } }); exp.value = q.explanation || '';
      var ref = h('input', { class: 'a-in', type: 'text', value: q.reference || '', placeholder: 'Ví dụ: Điều 6' });
      var optsWrap = h('div');

      function drawOpts() {
        clear(optsWrap);
        optVals.forEach(function (val, i) {
          var rad = h('input', { type: 'radio', name: 'correct-opt', checked: correctIdx === i, 'aria-label': 'Đáp án ' + LETTERS[i] + ' là đúng' });
          rad.addEventListener('change', function () { if (rad.checked) correctIdx = i; });
          var inp = h('input', { class: 'a-in', type: 'text', value: val, placeholder: 'Nội dung đáp án ' + LETTERS[i] });
          inp.addEventListener('input', function () { optVals[i] = inp.value; });
          var delBtn = optVals.length > 3
            ? h('button', { class: 'btn btn-secondary btn-sm', type: 'button', title: 'Xoá đáp án này', onclick: function () {
                optVals.splice(i, 1);
                if (correctIdx === i) correctIdx = 0;
                else if (correctIdx > i) correctIdx--;
                drawOpts();
              } }, '✕')
            : null;
          optsWrap.appendChild(h('div', { class: 'opt-edit' }, rad, h('span', { class: 'l' }, LETTERS[i]), inp, delBtn));
        });
        if (optVals.length < 6) {
          optsWrap.appendChild(h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: function () { optVals.push(''); drawOpts(); } }, '+ Thêm đáp án'));
        }
      }
      drawOpts();

      var body = h('div', null, field('Câu hỏi', text),
        h('div', { class: 'a-field' }, h('label', null, 'Các đáp án (3–6 đáp án; chọn nút tròn ở đáp án ĐÚNG)'), optsWrap),
        field('Giải thích (không bắt buộc, hiện sau khi nộp bài)', exp), field('Căn cứ (không bắt buộc)', ref));
      dialog(isNew ? 'Thêm câu hỏi' : 'Sửa câu hỏi', body, async function () {
        var payload = { text: text.value, options: optVals.slice(), correct: correctIdx, explanation: exp.value, reference: ref.value };
        if (correctIdx < 0 || correctIdx >= optVals.length) throw new Error('Hãy chọn đáp án đúng');
        if (isNew) await api('/api/admin/questions', { method: 'POST', body: payload });
        else await api('/api/admin/questions/' + q.id, { method: 'PUT', body: payload });
        toast('Đã lưu câu hỏi'); render();
      }, 'Lưu câu hỏi', true);
    }

    function pasteDialog() {
      var ta = h('textarea', { class: 'a-ta', style: { minHeight: '280px', fontFamily: 'Consolas, monospace' }, placeholder: 'Câu 1. Một năm được nghỉ phép bao nhiêu ngày?\nA. 10 ngày\nB. 12 ngày\nC. 15 ngày\nD. 18 ngày\nĐáp án: B\nGiải thích: (không bắt buộc)\n\nCâu 2. ...' });
      dialog('Nhập nhiều câu hỏi bằng cách dán', h('div', null,
        h('p', { class: 'a-hint', style: { marginBottom: '10px' } }, 'Mỗi câu gồm: dòng câu hỏi (bắt đầu bằng “Câu 1.”), các đáp án A. B. C. (có thể có D. E. F.), và dòng “Đáp án: B”. Hoặc đánh dấu * trước đáp án đúng.'), ta), async function () {
        var r = await api('/api/admin/questions/paste', { method: 'POST', body: { text: ta.value, mode: 'append' } });
        toast('Đã nhập ' + r.added + ' câu hỏi'); await render();
        showReport(report, r, 'Đã nhập ' + r.added + ' câu.'); content.firstChild.insertBefore(report, content.firstChild.firstChild);
      }, 'Nhập câu hỏi', true).catch(function () {});
    }

    var search = h('input', { class: 'a-in', type: 'search', placeholder: 'Tìm trong ngân hàng câu hỏi...', style: { maxWidth: '340px' } });
    var tbody = h('tbody');
    function draw() {
      var s = UI.foldChars(search.value.trim());
      clear(tbody);
      var shown = 0;
      qs.forEach(function (q, i) {
        if (s && UI.foldChars(q.text + ' ' + q.options.join(' ')).indexOf(s) === -1) return;
        shown++;
        tbody.appendChild(h('tr', null,
          h('td', { class: 'num' }, String(i + 1)),
          h('td', { class: 'q-text-cell' }, h('b', null, q.text), q.options.map(function (o, k) { return h('div', { class: k === q.correct ? 'ok-text' : '' }, (LETTERS[k] || String(k + 1)) + '. ' + o + (k === q.correct ? '  ✓' : '')); })),
          h('td', null, h('div', { class: 'a-row' },
            h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: function () { questionDialog(q); } }, 'Sửa'),
            h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: async function () {
              if (await confirmDanger('Xoá câu hỏi?', 'Xoá câu hỏi này khỏi ngân hàng?')) { await api('/api/admin/questions/' + q.id, { method: 'DELETE' }); render(); }
            } }, 'Xoá')))));
      });
      if (!shown) tbody.appendChild(h('tr', null, h('td', { colspan: '3', style: { textAlign: 'center', color: '#5b6678' } }, 'Không có câu hỏi nào')));
    }
    search.addEventListener('input', draw);
    draw();

    return h('div', null,
      h('div', { class: 'a-card' }, h('h2', null, 'Tự động đọc nội dung và tạo câu hỏi'),
        h('p', { class: 'a-hint', style: { marginBottom: '12px' } }, 'Hỗ trợ đọc trực tiếp file ngân hàng đề Excel (.xlsx, .csv — gồm cả mẫu cố định “Cột D là đáp án đúng” với 4 phương án) hoặc tự đọc văn bản / sổ tay (.docx, .pdf, .txt) để sinh tối đa 200 câu hỏi cho bạn duyệt trước khi lưu.'),
        h('div', { class: 'a-row', style: { marginBottom: '12px' } },
          h('label', { class: 'a-check' }, srcRadios.law, 'Từ văn bản đã tải lên'),
          h('label', { class: 'a-check' }, srcRadios.file, 'Từ file trên máy tính'),
          h('label', { class: 'a-check' }, srcRadios.text, 'Dán đoạn nội dung')),
        boxLaw, boxFile, boxText,
        h('div', { class: 'a-row', style: { marginTop: '8px' } },
          h('label', { style: { fontWeight: 600 } }, 'Số câu muốn tạo:'),
          genCountIn,
          h('label', { style: { fontWeight: 600 } }, 'Số đáp án:'),
          genOptSel,
          genBtn),
        genReport),
      h('div', { class: 'a-card' }, h('h2', null, 'Tải câu hỏi lên từ máy tính'),
        h('p', { class: 'a-hint', style: { marginBottom: '12px' } }, 'Hỗ trợ từ 3 đến 6 đáp án (A, B, C, D...) ở định dạng Excel (.xlsx), CSV, Word (.docx), văn bản (.txt), PDF và JSON. Tự động nhận cả mẫu Excel chuẩn (cột A, B, C, D + cột Đáp án đúng) lẫn mẫu cố định có “Cột D là đáp án đúng” kèm 3 đáp án sai ở các cột kế tiếp.'),
        h('div', { class: 'a-row', style: { marginBottom: '8px' } },
          h('label', { class: 'a-check' }, mode.append, 'Thêm vào ngân hàng hiện có'),
          h('label', { class: 'a-check' }, mode.replace, 'Thay thế toàn bộ ngân hàng')),
        h('label', { class: 'a-check' }, trim, 'Tự động rút gọn còn 3 đáp án nếu câu có nhiều hơn 3 đáp án (không bắt buộc)'),
        h('div', { class: 'a-row', style: { marginTop: '10px' } }, fileIn, upBtn,
          h('button', { class: 'btn btn-secondary', type: 'button', onclick: function () { download('/api/admin/questions/template'); } }, '⬇ Tải file Excel mẫu')),
        report),
      h('div', { class: 'a-card' }, h('h2', null, 'Ngân hàng câu hỏi (' + qs.length + ' câu)'),
        h('div', { class: 'a-row', style: { marginBottom: '14px' } }, search,
          h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: function () { questionDialog(null); } }, '+ Nhập tay 1 câu'),
          h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: pasteDialog }, 'Dán nhiều câu'),
          h('button', { class: 'btn btn-secondary btn-sm', type: 'button', disabled: !qs.length, onclick: function () { download('/api/admin/questions/export'); } }, '⬇ Xuất Excel'),
          h('button', { class: 'btn btn-secondary btn-sm', type: 'button', disabled: !qs.length, onclick: async function () {
            if (await confirmDanger('Xoá toàn bộ câu hỏi?', 'Toàn bộ ' + qs.length + ' câu hỏi sẽ bị xoá.', 'Xoá tất cả')) { await api('/api/admin/questions/delete-all', { method: 'POST' }); render(); }
          } }, 'Xoá tất cả')),
        h('div', { class: 'a-table-wrap' }, h('table', { class: 'a-table' }, h('thead', null, h('tr', null, h('th', null, 'STT'), h('th', null, 'Câu hỏi & đáp án'), h('th', null, ''))), tbody))));
  }

  /* ============================== Tài khoản ============================== */
  async function viewAccount() {
    var cur = h('input', { class: 'a-in', type: 'password', autocomplete: 'current-password' });
    var nw = h('input', { class: 'a-in', type: 'password', autocomplete: 'new-password' });
    var nw2 = h('input', { class: 'a-in', type: 'password', autocomplete: 'new-password' });
    var user = h('input', { class: 'a-in', type: 'text', value: ME.username, autocomplete: 'username' });
    var err = h('div', { class: 'field-error', role: 'alert' });
    var btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Đổi mật khẩu');
    var form = h('form', { class: 'a-card', style: { maxWidth: '560px' } }, h('h2', null, 'Tài khoản quản trị'),
      ME.mustChange ? h('div', { class: 'a-warn' }, 'Bạn đang dùng mật khẩu tạo tự động. Hãy đổi sang mật khẩu của riêng bạn để bảo mật.') : null,
      field('Tên đăng nhập', user),
      field('Mật khẩu hiện tại', pwWrap(cur)),
      field('Mật khẩu mới (tối thiểu 8 ký tự)', pwWrap(nw)),
      field('Nhập lại mật khẩu mới', pwWrap(nw2)),
      err, h('div', { style: { height: '10px' } }), btn);
    form.addEventListener('submit', async function (e) {
      e.preventDefault(); err.textContent = '';
      if (nw.value !== nw2.value) { err.textContent = 'Mật khẩu nhập lại không khớp'; return; }
      btn.disabled = true;
      try {
        await api('/api/admin/password', { method: 'PUT', body: { current: cur.value, next: nw.value, username: user.value.trim() } });
        ME.mustChange = false; ME.username = user.value.trim() || ME.username;
        toast('Đã đổi mật khẩu'); render();
      } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
    });

    var restoreIn = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    var restoreBtn = h('button', { class: 'btn btn-secondary', type: 'button' }, '⬆ Khôi phục từ file sao lưu (.json)');
    restoreBtn.addEventListener('click', function () { restoreIn.click(); });
    restoreIn.addEventListener('change', async function () {
      var f = restoreIn.files[0];
      if (!f) return;
      if (!(await confirmDanger('Khôi phục dữ liệu?', 'Dữ liệu hiện tại (giao diện, logo, banner, văn bản, câu hỏi, kết quả thi) sẽ được khôi phục từ file sao lưu đã chọn.', 'Khôi phục'))) {
        restoreIn.value = '';
        return;
      }
      var fd = new FormData();
      fd.append('file', f);
      restoreBtn.disabled = true;
      restoreBtn.textContent = 'Đang khôi phục...';
      try {
        var r = await api('/api/admin/restore', { method: 'POST', body: fd });
        toast('Đã khôi phục ' + r.laws + ' văn bản, ' + r.questions + ' câu hỏi, ' + r.results + ' kết quả');
        render();
      } catch (ex) {
        toast(ex.message, 'error');
        restoreBtn.disabled = false;
        restoreBtn.textContent = '⬆ Khôi phục từ file sao lưu (.json)';
      }
      restoreIn.value = '';
    });

    var backupCard = h('div', { class: 'a-card', style: { maxWidth: '560px' } },
      h('h2', null, 'Sao lưu & Khôi phục dữ liệu'),
      h('div', { class: 'a-row' },
        h('button', { class: 'btn btn-primary', type: 'button', onclick: function () { download('/api/admin/backup'); } }, '⬇ Tải bản sao lưu toàn bộ (.json)'),
        restoreIn,
        restoreBtn));

    return h('div', null, form, backupCard);
  }

  /* ============================== Khởi động ============================== */
  (async function init() {
    try { ME = await api('/api/admin/me'); start(); }
    catch (e) { showLogin(); }
  })();
})();
