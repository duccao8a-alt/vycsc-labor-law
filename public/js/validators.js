/*
 * Hàm kiểm tra dữ liệu người làm bài.
 * Dùng chung cho cả trình duyệt (kiểm tra ngay khi nhập) và máy chủ (kiểm tra lại, chống bỏ qua).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Validators = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var EMPTY_MSG = 'Vui lòng không được để trống';
  var NAME_MSG = 'Tên không hợp lệ';
  var MIN_YEAR = 1950;
  var MAX_YEAR = 2010;

  // Các chữ cái tiếng Việt (có dấu) + a-z. Không cho số, ký tự đặc biệt.
  var LETTERS =
    'a-zA-Z' +
    'àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ' +
    'ÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐ';
  var NAME_RE = new RegExp('^[' + LETTERS + ']+( [' + LETTERS + ']+)*$');

  function stripMarks(s) {
    return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
  }

  /** Chuẩn hoá tên: NFC, bỏ khoảng trắng thừa. */
  function cleanName(name) {
    return String(name == null ? '' : name).normalize('NFC').replace(/\s+/g, ' ').trim();
  }

  /**
   * Họ tên hợp lệ khi:
   *  - chỉ gồm chữ cái và dấu cách (không số, không ký tự đặc biệt)
   *  - có ít nhất 2 từ
   *  - có viết dấu tiếng Việt (tên hoàn toàn không dấu như "Nguyen Van An" là không hợp lệ)
   */
  function validateName(raw) {
    var name = cleanName(raw);
    if (!name) return { ok: false, message: EMPTY_MSG };
    if (name.length > 60) return { ok: false, message: NAME_MSG };
    if (!NAME_RE.test(name)) return { ok: false, message: NAME_MSG };
    var words = name.split(' ');
    if (words.length < 2 || words.length > 8) return { ok: false, message: NAME_MSG };
    for (var i = 0; i < words.length; i++) {
      if (!/[aeiouy]/i.test(stripMarks(words[i]))) return { ok: false, message: NAME_MSG };
    }
    if (/(.)\1\1/i.test(stripMarks(name))) return { ok: false, message: NAME_MSG };
    // Phải có ít nhất một chữ có dấu (kể cả đ/Đ)
    if (!/[^a-zA-Z ]/.test(name)) return { ok: false, message: NAME_MSG };
    return { ok: true, value: name };
  }


  /** Chỉ cho nhập chữ số, tự động định dạng DD/MM/YYYY. */
  function formatDateInput(raw) {
    var digits = String(raw || '').replace(/\D/g, '').slice(0, 8);
    if (digits.length <= 2) return digits;
    if (digits.length <= 4) return digits.slice(0, 2) + '/' + digits.slice(2);
    return digits.slice(0, 2) + '/' + digits.slice(2, 4) + '/' + digits.slice(4, 8);
  }

  /** Đổi ISO YYYY-MM-DD sang DD/MM/YYYY. */
  function isoToDisplay(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    return m ? m[3] + '/' + m[2] + '/' + m[1] : '';
  }

  /** Đổi DD/MM/YYYY sang ISO YYYY-MM-DD nếu hợp lệ. */
  function displayToIso(raw) {
    var r = validateBirthDate(raw);
    return r.ok ? r.iso : '';
  }

  /** Ngày tháng năm sinh: DD/MM/YYYY (hoặc YYYY-MM-DD), năm từ MIN_YEAR đến MAX_YEAR. */
  function validateBirthDate(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return { ok: false, message: EMPTY_MSG };
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s = isoToDisplay(s);
    var m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
    if (!m) return { ok: false, message: 'Ngày tháng năm sinh không hợp lệ (nhập DD/MM/YYYY)' };
    var d = parseInt(m[1], 10);
    var mo = parseInt(m[2], 10);
    var y = parseInt(m[3], 10);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) {
      return { ok: false, message: 'Ngày tháng năm sinh không hợp lệ (nhập DD/MM/YYYY)' };
    }
    var dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) {
      return { ok: false, message: 'Ngày tháng năm sinh không hợp lệ (nhập DD/MM/YYYY)' };
    }
    if (y < MIN_YEAR || y > MAX_YEAR) {
      return { ok: false, message: 'Năm sinh phải từ ' + MIN_YEAR + ' đến ' + MAX_YEAR };
    }
    var dd = String(d).padStart(2, '0');
    var mm = String(mo).padStart(2, '0');
    var yyyy = String(y);
    return { ok: true, value: dd + '/' + mm + '/' + yyyy, iso: yyyy + '-' + mm + '-' + dd, year: y };
  }

  /** Giới tính: chỉ chấp nhận Nam hoặc Nữ. */
  function validateGender(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return { ok: false, message: EMPTY_MSG };
    if (s === 'Nam' || s === 'Nữ') return { ok: true, value: s };
    return { ok: false, message: 'Vui lòng chọn giới tính Nam hoặc Nữ' };
  }

  return {
    EMPTY_MSG: EMPTY_MSG,
    MIN_YEAR: MIN_YEAR,
    MAX_YEAR: MAX_YEAR,
    cleanName: cleanName,
    validateName: validateName,
    formatDateInput: formatDateInput,
    isoToDisplay: isoToDisplay,
    displayToIso: displayToIso,
    validateBirthDate: validateBirthDate,
    validateGender: validateGender
  };
});
