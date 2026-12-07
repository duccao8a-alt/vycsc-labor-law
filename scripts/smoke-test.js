'use strict';
// Kiểm tra nhanh toàn bộ luồng chính:  node scripts/smoke-test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vycsc-test-'));
process.env.ADMIN_PASSWORD = 'MatKhau-Test-1';
const ExcelJS = require('exceljs');
const V = require('../public/js/validators.js');
const app = require('../server/index.js');

let pass = 0;
const ok = (name, cond, extra) => { assert.ok(cond, name + (extra ? ' -> ' + JSON.stringify(extra) : '')); pass++; console.log('  ✓', name); };

async function main() {
  console.log('Validators');
  const nameCases = [
    ['Nguyễn Văn A', true], ['Trần Thị Bích Ngọc', true], ['Đỗ Minh Quân', true], ['  lê   văn   hùng ', true],
    ['', false], ['Nguyen Van An', false], ['Nguyễn Văn 2', false], ['Nguyễn Văn A!', false], ['Nguyễn', false],
    ['Nguyễn Văn @n', false], ['Nguyễn-Văn An', false], ['Nguyễn Vănnn A', false], ['123 456', false]
  ];
  for (const [n, exp] of nameCases) ok(`tên "${n}" ${exp ? 'hợp lệ' : 'không hợp lệ'}`, V.validateName(n).ok === exp, V.validateName(n));
  ok('tên rỗng báo "Vui lòng không được để trống"', V.validateName('').message === 'Vui lòng không được để trống');
  ok('tên có số báo "Tên không hợp lệ"', V.validateName('Nguyễn Văn 2').message === 'Tên không hợp lệ');
  const dateCases = [
    ['15/08/1990', true], ['01/01/1950', true], ['31/12/2010', true], ['29/02/2000', true], ['1990-08-15', true],
    ['29/02/1999', false], ['31/02/1990', false], ['32/01/1990', false], ['15/13/1990', false],
    ['01/01/1949', false], ['01/01/2011', false], ['', false], ['abcd', false], ['15/08', false]
  ];
  for (const [d, exp] of dateCases) ok(`ngày sinh "${d}" ${exp ? 'hợp lệ' : 'không hợp lệ'}`, V.validateBirthDate(d).ok === exp, V.validateBirthDate(d));
  ok('ngày sinh rỗng báo "Vui lòng không được để trống"', V.validateBirthDate('').message === 'Vui lòng không được để trống');
  ok('format ngày tự động thêm dấu / và giữ số', V.formatDateInput('15a08b199599') === '15/08/1995');
  ok('isoToDisplay hoạt động', V.isoToDisplay('1995-08-15') === '15/08/1995');
  ok('displayToIso hoạt động', V.displayToIso('15/08/1995') === '1995-08-15');

  ok('giới tính "Nam" hợp lệ', V.validateGender('Nam').ok === true);
  ok('giới tính "Nữ" hợp lệ', V.validateGender('Nữ').ok === true);
  ok('giới tính rỗng báo "Vui lòng không được để trống"', V.validateGender('').message === 'Vui lòng không được để trống');
  ok('giới tính khác không hợp lệ', V.validateGender('Khac').ok === false);

  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  let cookie = '';
  const call = async (p, o = {}) => {
    const headers = Object.assign({}, o.headers || {});
    let body = o.body;
    if (body && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
    if (cookie) headers.cookie = cookie;
    const r = await fetch(base + p, { method: o.method || 'GET', headers, body });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, data: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  const upload = (p, filename, content, fields = {}) => {
    const fd = new FormData();
    fd.append('file', new Blob([content]), filename);
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    return call(p, { method: 'POST', body: fd });
  };

  console.log('Công khai');
  let r = await call('/healthz');
  ok('/healthz trả về ok + storageMode', r.status === 200 && r.data.ok === true && r.data.storage === 'local', r.data);
  r = await call('/api/settings');
  ok('settings trả về', r.status === 200 && r.data.heroTitle === 'Nội quy lao động' && r.data.quizTitle === 'BÀI KIỂM TRA');
  ok('cài đặt không còn chữ "Sổ tay"', !/sổ tay/i.test(JSON.stringify(r.data)));
  r = await call('/');
  ok('trang chủ HTML không còn chữ "Sổ tay"', r.status === 200 && !/sổ tay/i.test(r.data.toString('utf8')));
  r = await call('/api/admin/settings');
  ok('admin API cần đăng nhập', r.status === 401);
  r = await call('/api/quiz/start', { method: 'POST', body: { name: 'Nguyễn Văn A', birthDate: '15/08/1990', gender: 'Nam' } });
  ok('chưa có câu hỏi -> 409', r.status === 409);
  r = await call('/api/quiz/start', { method: 'POST', body: { name: 'Nguyen', birthDate: '', gender: '' } });
  ok('thông tin sai -> 422 đủ 3 trường', r.status === 422 && r.data.errors.name === 'Tên không hợp lệ' && r.data.errors.birthDate === 'Vui lòng không được để trống' && r.data.errors.gender === 'Vui lòng không được để trống', r.data.errors);

  console.log('Quản trị');
  r = await call('/api/admin/login', { method: 'POST', body: { username: 'admin', password: 'sai' } });
  ok('sai mật khẩu -> 401', r.status === 401);
  r = await call('/api/admin/login', { method: 'POST', body: { username: 'admin', password: 'MatKhau-Test-1' } });
  ok('đăng nhập đúng', r.status === 200 && cookie.startsWith('vycsc_admin='));

  const lawTxt = [
    'NỘI QUY LAO ĐỘNG', 'Chương I', 'QUY ĐỊNH CHUNG', 'Điều 1. Phạm vi áp dụng',
    'Nội quy này áp dụng cho toàn bộ cán bộ, nhân viên.', 'Điều 2. Thời giờ làm việc', '1. Làm việc 8 giờ mỗi ngày.', 'a) Sáng từ 8 giờ.',
    'Chương II', 'NGHỈ PHÉP', 'Điều 3. Nghỉ phép năm', 'Mỗi năm được nghỉ 12 ngày phép hưởng nguyên lương.'
  ].join('\n');
  r = await upload('/api/admin/laws/upload', 'noi-quy.txt', lawTxt, { title: 'Nội quy test' });
  ok('upload văn bản .txt', r.status === 200 && r.data.sections === 2 && r.data.articles === 3, r.data);
  r = await call('/api/laws');
  ok('văn bản hiển thị công khai, chia theo chương', r.data.length === 1 && r.data[0].sections[0].title.includes('QUY ĐỊNH CHUNG') && r.data[0].sections[1].articles[0].title === 'Điều 3. Nghỉ phép năm', r.data[0].sections.map((s) => s.title));
  r = await upload('/api/admin/laws/upload', 'x.exe', 'abc');
  ok('định dạng lạ bị từ chối', r.status === 422);

  const csv = '\uFEFFCâu hỏi,A,B,C,Đáp án đúng,Giải thích\n"Một năm nghỉ phép bao nhiêu ngày?",10,12,15,B,Theo Điều 3\n"Giờ làm một ngày?","6 giờ","8 giờ","10 giờ",B,\n"Câu thiếu đáp án?",x,y,,A,\n';
  r = await upload('/api/admin/questions/upload', 'cau-hoi.csv', csv, { mode: 'append' });
  ok('upload CSV: 2 câu hợp lệ, 1 lỗi', r.status === 200 && r.data.added === 2 && r.data.errors.length === 1, r.data);

  const txt = ['Câu 1. Nội quy áp dụng cho ai?', 'A. Chỉ giám đốc', 'B. Toàn bộ nhân viên', '*C. Không ai', 'Câu 2. Nghỉ phép năm?', 'A. 5', 'B. 12', 'C. 20', 'Đáp án: B', 'Giải thích: Điều 3'].join('\n');
  r = await upload('/api/admin/questions/upload', 'cau-hoi.txt', txt, { mode: 'append' });
  ok('upload TXT/Word-style: 2 câu', r.status === 200 && r.data.added === 2, r.data);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('S');
  ws.addRow(['Câu hỏi', 'Đáp án A', 'Đáp án B', 'Đáp án C', 'Đáp án đúng']);
  ws.addRow(['Câu từ Excel?', 'Một', 'Hai', 'Ba', 'C']);
  ws.addRow(['Một năm nghỉ phép bao nhiêu ngày?', '10', '12', '15', 'B']);
  const xbuf = Buffer.from(await wb.xlsx.writeBuffer());
  r = await upload('/api/admin/questions/upload', 'cau-hoi.xlsx', xbuf, { mode: 'append' });
  ok('upload XLSX: 1 thêm, 1 trùng', r.status === 200 && r.data.added === 1 && r.data.duplicates === 1, r.data);

  const js = JSON.stringify([{ cau_hoi: 'Câu JSON 4 đáp án?', phuong_an: ['Đúng', 'Sai 1', 'Sai 2', 'Sai 3'], dap_an_dung: 0, giai_thich: 'x', cau_so_tay: 5, trang_so_tay: 12 }]);
  r = await upload('/api/admin/questions/upload', 'q.json', js, { mode: 'append' });
  ok('JSON 4 đáp án không bật rút gọn -> lỗi', r.status === 422);
  r = await upload('/api/admin/questions/upload', 'q.json', js, { mode: 'append', trim: 'true' });
  ok('JSON 4 đáp án rút gọn còn 3', r.status === 200 && r.data.added === 1, r.data);

  r = await call('/api/admin/questions', { method: 'POST', body: { text: 'Câu nhập tay?', options: ['a', 'b', 'c'], correct: 2, explanation: '', reference: '' } });
  ok('nhập tay 1 câu', r.status === 200);
  r = await call('/api/admin/questions', { method: 'POST', body: { text: 'Thiếu', options: ['a', 'b'], correct: 0 } });
  ok('nhập tay thiếu đáp án bị từ chối', r.status === 400);
  r = await call('/api/admin/questions');
  const bankSize = r.data.length;
  ok('ngân hàng có ' + bankSize + ' câu', bankSize === 7, bankSize);

  const sampleLaw = fs.readFileSync(path.join(__dirname, '..', 'samples', 'mau-luat-lao-dong.txt'), 'utf8');
  const lawsList = (await call('/api/admin/laws')).data;
  r = await call('/api/admin/questions/generate', { method: 'POST', body: { lawId: lawsList[0].id, count: 5 } });
  ok('tạo câu hỏi tự động từ văn bản đã tải lên', r.status === 200 && r.data.questions.length > 0 && r.data.questions.every((q) => q.options.length === 3 && new Set(q.options).size === 3 && q.correct >= 0 && q.correct <= 2), r.data);
  r = await call('/api/admin/questions/generate', { method: 'POST', body: { text: sampleLaw, title: 'Luật mẫu', count: 8 } });
  ok('tạo câu hỏi tự động từ nội dung dán vào', r.status === 200 && r.data.questions.length >= 5 && r.data.questions.every((q) => q.options.length === 3 && new Set(q.options).size === 3 && q.correct >= 0 && q.correct <= 2), { count: r.data.questions && r.data.questions.length });
  r = await upload('/api/admin/questions/generate', 'mau-luat-lao-dong.txt', sampleLaw, { count: '6' });
  ok('tạo câu hỏi tự động từ file tải lên', r.status === 200 && r.data.questions.length === 6 && r.data.questions.every((q) => q.options.length === 3), { count: r.data.questions && r.data.questions.length });
  r = await call('/api/admin/questions/bulk-save', { method: 'POST', body: { questions: r.data.questions.slice(0, 2), mode: 'append' } });
  ok('lưu hàng loạt câu hỏi tự động tạo', r.status === 200 && r.data.added === 2 && r.data.total === 9, r.data);

  r = await call('/api/admin/questions/template');
  ok('tải file Excel mẫu', r.status === 200 && r.data.length > 1000);

  r = await call('/api/admin/settings', { method: 'PUT', body: { heroSubtitle: 'Dòng mô tả mới', primaryColor: '#112233', quiz: { numQuestions: 5, durationMinutes: 10, passScore: 3 } } });
  ok('lưu cài đặt', r.status === 200 && r.data.settings.quiz.numQuestions === 5);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  r = await upload('/api/admin/image/logo', 'logo.png', png);
  ok('upload logo', r.status === 200 && r.data.url.startsWith('/uploads/logo-'), r.data);
  const logoUrl = r.data.url;
  const imgRes = await fetch(base + logoUrl);
  ok('ảnh logo truy cập được', imgRes.status === 200);
  // Xoá file vật lý trên đĩa, kiểm tra vẫn phục vụ được ảnh từ db.images (cho hosting miễn phí)
  fs.unlinkSync(path.join(process.env.DATA_DIR, 'uploads', path.basename(logoUrl)));
  const imgFallbackRes = await fetch(base + logoUrl);
  const imgFallbackBuf = Buffer.from(await imgFallbackRes.arrayBuffer());
  ok('ảnh logo phục vụ dự phòng từ db.images khi mất file đĩa', imgFallbackRes.status === 200 && imgFallbackBuf.equals(png));
  r = await upload('/api/admin/image/logo', 'evil.png', Buffer.from('<script>alert(1)</script>'));
  ok('file giả ảnh bị từ chối', r.status === 400);

  console.log('Làm bài');
  const adminCookie = cookie;
  cookie = '';
  r = await call('/api/settings');
  ok('cài đặt công khai cập nhật', r.data.heroSubtitle === 'Dòng mô tả mới' && r.data.quiz.numQuestions === 5 && r.data.logo);
  r = await call('/api/quiz/start', { method: 'POST', body: { name: 'Nguyễn Văn A', birthDate: '15/08/1990', gender: 'Nam' } });
  ok('bắt đầu làm bài', r.status === 200 && r.data.questions.length === 5 && r.data.durationSec === 600, r.data.questions && r.data.questions.length);
  const sess = r.data;
  ok('không gửi đáp án đúng xuống trình duyệt', !JSON.stringify(sess).match(/correct|explanation|giai_thich/i));
  ok('mỗi câu có đúng 3 đáp án', sess.questions.every((q) => q.options.length === 3));
  const resume = await call('/api/quiz/resume/' + sess.sessionId);
  ok('khôi phục phiên làm bài', resume.status === 200 && resume.data.questions.length === 5);
  // Lấy đáp án đúng từ ngân hàng (quyền admin) để tự chấm
  cookie = adminCookie;
  const bank = (await call('/api/admin/questions')).data;
  cookie = '';
  const answers = sess.questions.map((q) => {
    const b = bank.find((x) => x.text === q.text);
    return q.options.indexOf(b.options[b.correct]);
  });
  answers[0] = (answers[0] + 1) % 3; // cố ý sai câu 1
  answers[4] = null; // bỏ trống câu 5
  r = await call('/api/quiz/submit', { method: 'POST', body: { sessionId: sess.sessionId, answers } });
  ok('chấm điểm đúng (3/5)', r.status === 200 && r.data.score === 3 && r.data.total === 5 && r.data.passed === true, { score: r.data.score });
  ok('review có đáp án đúng cho câu sai', r.data.review[0].isCorrect === false && r.data.review[0].correct !== r.data.review[0].chosen);
  r = await call('/api/quiz/submit', { method: 'POST', body: { sessionId: sess.sessionId, answers: [0, 0, 0, 0, 0] } });
  ok('nộp lại không đổi điểm (idempotent)', r.data.score === 3);

  console.log('Kết quả');
  r = await call('/api/leaderboard');
  ok('bảng xếp hạng công khai', r.status === 200 && r.data.length === 1 && r.data[0].name === 'Nguyễn Văn A' && r.data[0].rank === 1, r.data);
  cookie = adminCookie;
  r = await call('/api/admin/results');
  ok('có 1 kết quả kèm ngày sinh và giới tính', r.data.length === 1 && r.data[0].name === 'Nguyễn Văn A' && r.data[0].birthDate === '15/08/1990' && r.data[0].birthYear === 1990 && r.data[0].gender === 'Nam', r.data[0]);
  r = await call('/api/admin/results/stats');
  ok('thống kê', r.data.total === 1 && r.data.mostWrong.length >= 1);
  r = await call('/api/admin/results/export');
  ok('xuất Excel kết quả', r.status === 200 && r.data.length > 1000);
  const expWb = new ExcelJS.Workbook();
  await expWb.xlsx.load(r.data);
  const expWs = expWb.getWorksheet('Ket qua');
  const expHeaders = [1, 2, 3, 4].map((c) => expWs.getRow(1).getCell(c).value);
  const expRow2 = [2, 3, 4].map((c) => expWs.getRow(2).getCell(c).value);
  ok('Excel có cột Ngày sinh và Giới tính', expHeaders.includes('Ngày sinh') && expHeaders.includes('Giới tính') && expRow2[1] === '15/08/1990' && expRow2[2] === 'Nam', { expHeaders, expRow2 });
  r = await call('/api/admin/password', { method: 'PUT', body: { current: 'MatKhau-Test-1', next: 'MatKhauMoi-123' } });
  ok('đổi mật khẩu', r.status === 200);
  r = await call('/api/admin/me');
  ok('vẫn đăng nhập sau đổi mật khẩu', r.status === 200 && r.data.storageMode === 'local');

  r = await call('/api/admin/backup');
  ok('tải bản sao lưu JSON hợp lệ và không lộ secret/admin', r.status === 200 && r.data.laws.length === 1 && r.data.questions.length === 9 && r.data.results.length === 1 && r.data.images && !r.data.secret && !r.data.admin);
  const backupPayload = r.data;
  await call('/api/admin/questions/delete-all', { method: 'POST' });
  await call('/api/admin/laws/' + lawsList[0].id, { method: 'DELETE' });
  ok('đã xoá tạm văn bản & câu hỏi', (await call('/api/admin/questions')).data.length === 0 && (await call('/api/admin/laws')).data.length === 0);
  r = await upload('/api/admin/restore', 'backup.json', JSON.stringify(backupPayload));
  ok('khôi phục dữ liệu từ file sao lưu', r.status === 200 && r.data.laws === 1 && r.data.questions === 9 && r.data.results === 1, r.data);
  ok('dữ liệu sau khôi phục đầy đủ', (await call('/api/admin/questions')).data.length === 9 && (await call('/api/admin/laws')).data.length === 1);

  server.close();
  console.log(`\nTất cả ${pass} kiểm tra đều đạt.`);
  process.exit(0);
}
main().catch((e) => { console.error('\nLỖI:', e.message); process.exit(1); });
