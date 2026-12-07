/* Tiện ích dùng chung cho trang người dùng và trang quản trị */
(function () {
  function h(tag, props) {
    var el = document.createElement(tag);
    props = props || {};
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, kid) {
    if (kid === null || kid === undefined || kid === false) return;
    if (Array.isArray(kid)) return kid.forEach(function (k) { append(el, k); });
    el.appendChild(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

  async function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || 'GET', headers: {}, credentials: 'same-origin' };
    if (opts.body instanceof FormData) init.body = opts.body;
    else if (opts.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    var res;
    try { res = await fetch(path, init); }
    catch (e) { throw new Error('Không kết nối được máy chủ. Vui lòng kiểm tra mạng và thử lại.'); }
    var data = null;
    try { data = await res.json(); } catch (e) { /* không phải JSON */ }
    if (!res.ok) {
      var err = new Error((data && data.error) || 'Có lỗi xảy ra (' + res.status + ')');
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  /** Hộp thoại xác nhận. buttons: [{label, value, kind}] -> trả về value được bấm. */
  function modal(opts) {
    return new Promise(function (resolve) {
      var prevFocus = document.activeElement;
      var close = function (v) {
        document.removeEventListener('keydown', onKey);
        overlay.remove();
        if (prevFocus && prevFocus.focus) prevFocus.focus();
        resolve(v);
      };
      var onKey = function (e) { if (e.key === 'Escape') close(opts.cancelValue); };
      var btns = (opts.buttons || [{ label: 'Đóng', value: true, kind: 'primary' }]).map(function (b) {
        return h('button', { class: 'btn ' + (b.kind === 'primary' ? 'btn-primary' : b.kind === 'danger' ? 'btn-danger' : 'btn-secondary'), type: 'button', onclick: function () { close(b.value); } }, b.label);
      });
      var dlg = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('h2', { class: 'modal-title' }, opts.title || ''),
        h('div', { class: 'modal-body' }, opts.body),
        h('div', { class: 'modal-actions' }, btns));
      var overlay = h('div', { class: 'modal-overlay' }, dlg);
      document.body.appendChild(overlay);
      document.addEventListener('keydown', onKey);
      var last = btns[btns.length - 1];
      if (last) last.focus();
    });
  }

  function toast(msg, kind) {
    var t = h('div', { class: 'toast ' + (kind || ''), role: 'status' }, msg);
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add('hide'); setTimeout(function () { t.remove(); }, 400); }, 3200);
  }

  function fmtDuration(sec) {
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ' phút ' + (s < 10 ? '0' : '') + s + ' giây';
  }

  /** Chữ không dấu, thường — dùng khi tìm kiếm. Mỗi ký tự gốc -> đúng 1 ký tự (giữ nguyên độ dài). */
  function foldChars(text) {
    var out = '';
    var s = String(text).normalize('NFC');
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      var d = c.normalize('NFD')[0];
      if (c === 'đ' || c === 'Đ') d = 'd';
      out += d.toLowerCase();
    }
    return out;
  }

  /** Áp màu & thông tin giao diện chung từ cài đặt. */
  function applyTheme(s) {
    var r = document.documentElement.style;
    if (s.primaryColor) r.setProperty('--primary', s.primaryColor);
    if (s.accentColor) r.setProperty('--accent', s.accentColor);
  }

  window.UI = { h: h, clear: clear, api: api, modal: modal, toast: toast, fmtDuration: fmtDuration, foldChars: foldChars, applyTheme: applyTheme };
})();
