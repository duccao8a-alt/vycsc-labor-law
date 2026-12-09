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
  var PROFANITY_MSG = 'Họ và tên chứa từ ngữ không phù hợp, vui lòng nhập đúng họ tên thật';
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

  // Bộ lọc từ ngữ tục tĩu, xúc phạm, không nghiêm túc (cả có dấu & không dấu, tiếng Việt & tiếng Anh)
  var BAD_EXACT_ACCENTED = [
    'lồn', 'buồi', 'cặc', 'địt', 'đụ', 'đéo', 'đếch', 'cứt', 'đĩ', 'điếm', 'phò', 'ngáo'
  ];

  // Từ đơn không dấu bị cấm (khớp nguyên từ để không ảnh hưởng tên thật như Cúc, Phúc, Dự, Hùng...)
  var BAD_SINGLE_WORDS = [
    'cac', 'cak', 'buoi', 'dit', 'djt', 'deo', 'dech', 'cut', 'loz', 'clm', 'clmm',
    'vcl', 'vkl', 'vl', 'dm', 'dmm', 'dkm', 'dcm', 'dcmm', 'cmm', 'cmn', 'cmnr', 'sml',
    'duma', 'dume', 'ditme', 'ditconme', 'ditbo', 'ditcha', 'matday', 'matnet', 'khonnan',
    'khonkiep', 'sucvat', 'occho', 'concho', 'thangcho', 'chochet', 'chode',
    'cave', 'sex', 'sexy', 'porn', 'xxx', 'fuck', 'fck', 'fucking', 'shit', 'bitch', 'dick',
    'cock', 'pussy', 'asshole', 'bastard', 'motherfucker', 'slut', 'whore', 'wtf', 'stfu',
    'lmao', 'lmfao', 'nigger', 'nigga', 'faggot', 'retard',
    'haha', 'hihi', 'hehe', 'huhu', 'kaka', 'keke', 'hoho', 'ahihi', 'hahaha', 'hehehe',
    'asdf', 'asdfg', 'qwerty', 'qwer', 'zxcv', 'zxcvb', 'abcd', 'abcde', 'test', 'testing',
    'demo', 'admin', 'user', 'guest', 'null', 'undefined', 'none', 'anonymous', 'noname', 'troll'
  ];

  // Cụm từ tục tĩu / xúc phạm / không nghiêm túc (khớp theo ranh giới từ trên chuỗi không dấu)
  var BAD_PHRASES = [
    'dit me', 'dit cha', 'dit bo', 'dit con', 'dit cu', 'dit ba',
    'du ma', 'du me', 'du cha', 'du bo', 'du con',
    'do ngu', 'thang ngu', 'con ngu', 'ngu ngoc', 'ngu si', 'ngu dot', 'dot nat',
    'oc cho', 'con cho', 'thang cho', 'cho chet', 'cho de', 'do cho', 'nhu cho',
    'me may', 'bo may', 'cha may', 'ba may', 'ong noi may', 'ca nha may',
    'mat day', 'mat net', 'vo hoc', 'khon nan', 'khon kiep', 'suc vat',
    'do dien', 'thang dien', 'con dien', 'bi dien', 'khung dien', 'than kinh', 'tam than',
    'an cut', 'nhu cut', 'cuc cut', 'bai cut', 'cut di',
    'vai lon', 'vai cac', 'vai dai', 'vai chuong', 'vai ca',
    'con cac', 'cai lon', 'cai buoi', 'dau buoi', 'mat lon', 'xam lon', 'ham lon', 'nhu lon',
    'con di', 'do di', 'lam di', 'con pho', 'lam pho', 'con diem', 'do diem',
    'chet tiet', 'chet di', 'bien di', 'do rac', 'rac ruoi', 'phe vat', 'an hai',
    'dam dang', 'bien thai', 'hiep dam', 'quay roi', 'chui the',
    'tao lao', 'xam xi', 'vo danh', 'khong ten', 'khong co', 'khong biet', 'nguoi la',
    'deo biet', 'deo quan tam', 'abc xyz'
  ];

  // Từ ghép dính khi cố tình tách chữ bằng dấu cách (ví dụ "d i t m e", "v c l", "c o n c a c")
  var BAD_COMPACT = [
    'ditme', 'ditconme', 'ditcha', 'ditbo', 'duma', 'dume', 'ducha',
    'concaс', 'concac', 'cailon', 'caibuoi', 'daubuoi', 'matlon', 'vailon', 'vaicac',
    'occho', 'sucvat', 'matday', 'khonnan', 'fuckyou', 'motherfucker'
  ];

  var BAD_SINGLE_SET = {};
  for (var b = 0; b < BAD_SINGLE_WORDS.length; b++) BAD_SINGLE_SET[BAD_SINGLE_WORDS[b]] = true;

  var BAD_ACCENTED_SET = {};
  for (var a = 0; a < BAD_EXACT_ACCENTED.length; a++) BAD_ACCENTED_SET[BAD_EXACT_ACCENTED[a]] = true;

  function containsInappropriateLanguage(name) {
    var lowerAccented = name.toLowerCase();
    var accWords = lowerAccented.split(' ');
    for (var i = 0; i < accWords.length; i++) {
      if (BAD_ACCENTED_SET[accWords[i]]) return true;
    }

    var plain = stripMarks(name).toLowerCase();
    var words = plain.split(' ');

    for (var j = 0; j < words.length; j++) {
      var w = words[j];
      if (BAD_SINGLE_SET[w]) return true;
      // Chặn "lon" và "ngu" không dấu nhưng vẫn cho qua tên thật có dấu hợp lệ như "Lớn", "Ngư"
      if (w === 'lon' && accWords[j] !== 'lớn') return true;
      if (w === 'ngu' && accWords[j] !== 'ngư') return true;
    }

    // Kiểm tra cụm từ cấm
    var padded = ' ' + plain + ' ';
    for (var p = 0; p < BAD_PHRASES.length; p++) {
      if (padded.indexOf(' ' + BAD_PHRASES[p] + ' ') !== -1) return true;
    }

    // Chặn kiểu cố tình tách ký tự đơn lẻ để lách lọc (ví dụ "d i t m e" hoặc "v c l")
    var singleLetterCount = 0;
    for (var k = 0; k < words.length; k++) {
      if (words[k].length === 1) singleLetterCount++;
    }
    if (singleLetterCount >= 3) {
      var compact = words.join('');
      for (var c = 0; c < BAD_COMPACT.length; c++) {
        if (compact.indexOf(BAD_COMPACT[c]) !== -1) return true;
      }
      if (BAD_SINGLE_SET[compact]) return true;
    }

    // Chặn tên lặp cùng một từ giống nhau (ví dụ "An An", "Nam Nam")
    var allSame = words.length >= 2 && words.every(function (w) { return w === words[0]; });
    if (allSame) return true;

    return false;
  }

  /**
   * Họ tên hợp lệ khi:
   *  - chỉ gồm chữ cái (có dấu hoặc không dấu) và dấu cách (không số, không ký tự đặc biệt)
   *  - có từ 2 đến 8 từ, mỗi từ có nguyên âm và độ dài hợp lý
   *  - không chứa từ ngữ tục tĩu, xúc phạm hoặc không nghiêm túc
   */
  function validateName(raw) {
    var name = cleanName(raw);
    if (!name) return { ok: false, message: EMPTY_MSG };
    if (name.length > 60) return { ok: false, message: NAME_MSG };
    if (!NAME_RE.test(name)) return { ok: false, message: NAME_MSG };
    var words = name.split(' ');
    if (words.length < 2 || words.length > 8) return { ok: false, message: NAME_MSG };
    for (var i = 0; i < words.length; i++) {
      var plainW = stripMarks(words[i]);
      if (plainW.length > 12) return { ok: false, message: NAME_MSG };
      if (!/[aeiouy]/i.test(plainW)) return { ok: false, message: NAME_MSG };
    }
    if (/(.)\1\1/i.test(stripMarks(name))) return { ok: false, message: NAME_MSG };
    if (containsInappropriateLanguage(name)) return { ok: false, message: PROFANITY_MSG };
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
    NAME_MSG: NAME_MSG,
    PROFANITY_MSG: PROFANITY_MSG,
    MIN_YEAR: MIN_YEAR,
    MAX_YEAR: MAX_YEAR,
    cleanName: cleanName,
    validateName: validateName,
    formatYearInput: formatYearInput,
    validateYear: validateYear
  };
});
