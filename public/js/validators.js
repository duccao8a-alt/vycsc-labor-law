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


  /** Chỉ cho nhập chữ số, tối đa 4 chữ số. */
  function formatYearInput(raw) {
    return String(raw || '').replace(/\D/g, '').slice(0, 4);
  }

  /** Năm sinh: 4 chữ số, từ MIN_YEAR đến MAX_YEAR. */
  function validateYear(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return { ok: false, message: EMPTY_MSG };
    if (!/^\d{4}$/.test(s)) return { ok: false, message: 'Năm sinh không hợp lệ (nhập 4 chữ số, ví dụ 1990)' };
    var y = +s;
    if (y < MIN_YEAR || y > MAX_YEAR) {
      return { ok: false, message: 'Năm sinh phải từ ' + MIN_YEAR + ' đến ' + MAX_YEAR };
    }
    return { ok: true, value: y };
  }

  return {
    EMPTY_MSG: EMPTY_MSG,
    MIN_YEAR: MIN_YEAR,
    MAX_YEAR: MAX_YEAR,
    cleanName: cleanName,
    validateName: validateName,
    formatYearInput: formatYearInput,
    validateYear: validateYear
  };
});
