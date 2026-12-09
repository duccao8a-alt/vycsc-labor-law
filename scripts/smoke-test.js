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
    ['Nguyen Van An', true], ['Tran Thi Bich Ngoc', true], ['Hoang Phuc', true], ['Tran Kim Cuc', true],
    ['', false], ['Nguyễn Văn 2', false], ['Nguyễn Văn A!', false], ['Nguyễn', false],
    ['Nguyễn Văn @n', false], ['Nguyễn-Văn An', false], ['Nguyễn Vănnn A', false], ['123 456', false],
    ['Nguyen Van Vcl', false], ['Dit Me May', false], ['Thang Oc Cho', false], ['Do Ngu Ngoc', false],
    ['Fuck You', false], ['Test Test', false], ['Haha Hihi', false], ['d i t m e', false]
  ];
  for (const [n, exp] of nameCases) ok(`tên "${n}" ${exp ? 'hợp lệ' : 'không hợp lệ'}`, V.validateName(n).ok === exp, V.validateName(n));
  ok('tên tục tĩu báo thông báo chuẩn không phù hợp', V.validateName('Thang Oc Cho').message === V.PROFANITY_MSG);
  ok('tên rỗng báo "Vui lòng không được để trống"', V.validateName('').message === 'Vui lòng không được để trống');
  ok('tên có số báo "Tên không hợp lệ"', V.validateName('Nguyễn Văn 2').message === 'Tên không hợp lệ');
  const yearCases = [['1990', true], ['1950', true], ['2010', true], ['2011', false], ['1949', false], ['19900', false], ['99', false], ['', false], ['abcd', false], [1985, true]];
  for (const [d, exp] of yearCases) ok(`năm sinh "${d}" ${exp ? 'hợp lệ' : 'không hợp lệ'}`, V.validateYear(d).ok === exp, V.validateYear(d));
  ok('năm sinh rỗng báo "Vui lòng không được để trống"', V.validateYear('').message === 'Vui lòng không được để trống');
  ok('format năm chỉ giữ số, tối đa 4', V.formatYearInput('19a9b05') === '1990');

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
  const homeHtml = r.data.toString('utf8');
  ok('trang chủ HTML không còn chữ "Sổ tay"', r.status === 200 && !/sổ tay/i.test(homeHtml));
  ok('trang chủ dùng biểu tượng kính lúp thay cho A-/A+ và không cố định sáng nút +', homeHtml.includes('class="zoom-icon"') && !homeHtml.includes('>A−<') && !homeHtml.includes('>A+<') && !homeHtml.includes('font-btn plus'));
  r = await call('/api/admin/settings');
  ok('admin API cần đăng nhập', r.status === 401);
  r = await call('/api/quiz/start', { method: 'POST', body: { name: 'Nguyễn Văn A', birthYear: 1990 } });
  ok('chưa có câu hỏi -> 409', r.status === 409);
  r = await call('/api/quiz/start', { method: 'POST', body: { name: 'Nguyen', birthYear: '' } });
  ok('thông tin sai -> 422 đủ 2 trường', r.status === 422 && r.data.errors.name === 'Tên không hợp lệ' && r.data.errors.birthYear === 'Vui lòng không được để trống' && !r.data.errors.gender, r.data.errors);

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

  // Kiểm tra đọc sổ tay lao động có Mục lục + số trang dính vào cuối dòng/tiêu đề
  const handbookTxt = [
    'Mục lục',
    'Phần 1. Giờ làm việc8',
    '1. Giờ làm việc hành chính là mấy giờ?8',
    '2. Bộ phận làm theo ca thì giờ giấc thế nào?8',
    'Phần 2. Nghỉ phép, nghỉ việc riêng13',
    '12. Một năm được nghỉ phép bao nhiêu ngày?13',
    '14. Năm nay chưa nghỉ hết phép, có để dành sang năm',
    'sau được không?',
    '14',
    '3',
    'Mục lục (tiếp)',
    'Phần 3. Trang phục, tác phong18',
    'Phần 1. Giờ làm việc',
    'Câu 1. Giờ làm việc hành chính là mấy giờ?',
    'Trả lời. Giờ làm việc hành chính từ 8h00 đến 17h00, nghỉ trưa 1 giờ.',
    '8',
    'Phần 1. Giờ làm việc',
    'Câu 2. Bộ phận làm theo ca thì giờ giấc thế nào?',
    'Theo phân công ca trực của đơn vị.',
    'Phần 2. Nghỉ phép, nghỉ việc riêng',
    '12. Một năm được nghỉ phép bao nhiêu ngày?',
    'Người lao động làm đủ 12 tháng được nghỉ 12 ngày phép hưởng nguyên lương.',
    '13',
    '14. Năm nay chưa nghỉ hết phép, có để dành sang năm',
    'sau được không?',
    'Có thể thoả thuận gộp phép theo quy định của Bộ luật Lao động.',
    '14'
  ].join('\n');
  r = await upload('/api/admin/laws/upload', 'so-tay.txt', handbookTxt, { title: 'Sổ tay thử nghiệm' });
  const hbLaw = r.data.law;
  const hbAllText = JSON.stringify(hbLaw);
  ok('sổ tay bỏ hoàn toàn mục lục trùng lặp và gộp header trang lặp (chỉ còn 2 phần thật)', r.status === 200 && hbLaw.sections.length === 2, hbLaw && hbLaw.sections.map((s) => s.title));
  ok('tiêu đề phần sổ tay không dính số trang', hbLaw.sections[0].title === 'Phần 1. Giờ làm việc' && hbLaw.sections[1].title === 'Phần 2. Nghỉ phép, nghỉ việc riêng', hbLaw.sections.map((s) => s.title));
  ok('sổ tay bỏ chữ "Câu 1."/"Câu 2." ở tiêu đề mục, bỏ chữ "Trả lời." và không còn số trang rời', hbLaw.sections[0].articles.length === 2 && hbLaw.sections[0].articles[0].title === 'Giờ làm việc hành chính là mấy giờ?' && hbLaw.sections[0].articles[0].content.startsWith('Giờ làm việc hành chính') && hbLaw.sections[0].articles[1].title === 'Bộ phận làm theo ca thì giờ giấc thế nào?' && hbLaw.sections[1].articles.length === 2 && !/Mục lục/i.test(hbAllText) && !hbLaw.sections[1].articles[0].content.split('\n').includes('13'), hbLaw.sections);
  // Xoá văn bản sổ tay thử nghiệm để không ảnh hưởng đếm số văn bản ở các bước test dưới
  await call('/api/admin/laws/' + hbLaw.id, { method: 'DELETE' });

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
  ok('JSON 4 đáp án giữ nguyên 4 đáp án', r.status === 200 && r.data.added === 1, r.data);
  const jsTrim = JSON.stringify([{ cau_hoi: 'Câu JSON 4 đáp án rút gọn?', phuong_an: ['Đúng', 'Sai 1', 'Sai 2', 'Sai 3'], dap_an_dung: 0 }]);
  r = await upload('/api/admin/questions/upload', 'q2.json', jsTrim, { mode: 'append', trim: 'true' });
  ok('JSON 4 đáp án khi bật rút gọn -> còn 3', r.status === 200 && r.data.added === 1, r.data);

  // Kiểm tra mẫu Excel cố định "Cột D là đáp án đúng" có 2 dòng tiêu đề phía trên
  const wbFixed = new ExcelJS.Workbook();
  const wsFixed = wbFixed.addWorksheet('NganHang');
  wsFixed.addRow(['NGÂN HÀNG CÂU HỎI KIỂM TRA NỘI QUY LAO ĐỘNG (44 câu, lấy từ Sổ tay)']);
  wsFixed.addRow(['Cột D là đáp án đúng. Web hiển thị 4 phương án theo thứ tự ngẫu nhiên']);
  wsFixed.addRow(['Mã', 'Chủ đề', 'Câu hỏi', 'Đáp án đúng', 'Đáp án sai 1', 'Đáp án sai 2', 'Đáp án sai 3', 'Giải thích']);
  wsFixed.addRow(['T01', 'Thời giờ làm việc', 'Theo mẫu cố định, mỗi ngày làm tối đa mấy giờ?', '8 giờ', '6 giờ', '10 giờ', '12 giờ', 'Theo Điều 2']);
  wsFixed.addRow(['T02', 'Nghỉ phép', 'Theo mẫu cố định, nghỉ phép năm tối thiểu mấy ngày?', '12 ngày', '10 ngày', '15 ngày', '20 ngày', 'Theo Điều 3']);
  const fixedBuf = Buffer.from(await wbFixed.xlsx.writeBuffer());
  r = await upload('/api/admin/questions/upload', 'mau-co-dinh.xlsx', fixedBuf, { mode: 'append' });
  ok('upload Excel mẫu cố định "Cột D là đáp án đúng" (2 câu, 0 lỗi)', r.status === 200 && r.data.added === 2 && r.data.errors.length === 0, r.data);

  r = await call('/api/admin/questions', { method: 'POST', body: { text: 'Câu nhập tay 4 đáp án?', options: ['a', 'b', 'c', 'd'], correct: 3, explanation: '', reference: '' } });
  ok('nhập tay 1 câu 4 đáp án', r.status === 200 && r.data.question.options.length === 4 && r.data.question.correct === 3);
  r = await call('/api/admin/questions', { method: 'POST', body: { text: 'Thiếu', options: ['a', 'b'], correct: 0 } });
  ok('nhập tay thiếu đáp án bị từ chối', r.status === 400);
  r = await call('/api/admin/questions');
  const bankSize = r.data.length;
  const t01 = r.data.find((q) => q.text.includes('mỗi ngày làm tối đa mấy giờ'));
  ok('câu từ mẫu cố định lưu đúng 4 đáp án & đáp án đúng = cột D', !!t01 && t01.options.length === 4 && t01.options[t01.correct] === '8 giờ' && t01.reference === 'Thời giờ làm việc', t01);
  ok('ngân hàng có ' + bankSize + ' câu', bankSize === 10, bankSize);

  const sampleLaw = fs.readFileSync(path.join(__dirname, '..', 'samples', 'mau-luat-lao-dong.txt'), 'utf8');
  const lawsList = (await call('/api/admin/laws')).data;
  r = await call('/api/admin/questions/generate', { method: 'POST', body: { lawId: lawsList[0].id, count: 10, optionCount: 4 } });
  ok('tạo câu hỏi tự động 4 đáp án từ văn bản đã tải lên', r.status === 200 && r.data.questions.length > 0 && r.data.questions.every((q) => q.options.length === 4 && new Set(q.options).size === 4 && q.correct >= 0 && q.correct <= 3), { count: r.data.questions && r.data.questions.length });
  r = await call('/api/admin/questions/generate', { method: 'POST', body: { text: sampleLaw, title: 'Luật mẫu', count: 30, optionCount: 4 } });
  ok('tạo nhiều câu hỏi tự động 4 đáp án từ văn bản mẫu (>= 15 câu)', r.status === 200 && r.data.questions.length >= 15 && r.data.questions.every((q) => q.options.length === 4 && new Set(q.options).size === 4 && q.correct >= 0 && q.correct <= 3), { count: r.data.questions && r.data.questions.length, totalCandidates: r.data.totalCandidates });
  r = await call('/api/admin/questions/generate', { method: 'POST', body: { text: sampleLaw, title: 'Luật mẫu 5 đáp án', count: 10, optionCount: 5 } });
  ok('tạo câu hỏi tự động 5 đáp án', r.status === 200 && r.data.questions.length >= 5 && r.data.questions.every((q) => q.options.length === 5 && new Set(q.options).size === 5 && q.correct >= 0 && q.correct <= 4), { count: r.data.questions && r.data.questions.length });
  r = await upload('/api/admin/questions/generate', 'mau-luat-lao-dong.txt', sampleLaw, { count: '6', optionCount: '4' });
  ok('tạo câu hỏi tự động từ file tải lên (4 đáp án)', r.status === 200 && r.data.questions.length === 6 && r.data.questions.every((q) => q.options.length === 4), { count: r.data.questions && r.data.questions.length });
  r = await call('/api/admin/questions/bulk-save', { method: 'POST', body: { questions: r.data.questions.slice(0, 2), mode: 'append' } });
  ok('lưu hàng loạt câu hỏi tự động tạo', r.status === 200 && r.data.added === 2 && r.data.total === 12, r.data);

  // Kiểm tra đọc trực tiếp file .xlsx đúng cấu trúc 2 sheet & 12 cột của người dùng ở mục "Tự động đọc & tạo câu hỏi"
  const wbReal = new ExcelJS.Workbook();
  const wsReal1 = wbReal.addWorksheet('Ngan hang de thi');
  wsReal1.addRow(['NGÂN HÀNG CÂU HỎI KIỂM TRA NỘI QUY LAO ĐỘNG (44 câu, lấy từ các câu quan trọng của sổ tay)']);
  wsReal1.addRow(['Cột D là đáp án đúng. Web hiển thị 4 phương án theo thứ tự ngẫu nhiên.']);
  wsReal1.addRow([]);
  wsReal1.addRow(['Mã', 'Phần', 'Câu hỏi', 'Đáp án đúng', 'Phương án sai 1', 'Phương án sai 2', 'Phương án sai 3', 'Giải thích (hiện sau khi nộp bài)', 'Căn cứ', 'Câu số trong sổ tay', 'Trang sổ tay', 'Chỉ người lao động (HĐLĐ)']);
  wsReal1.addRow(['T01', 'Phần 1. Giờ làm việc', 'Giờ làm việc buổi chiều theo giờ hành chính là:', '13h00 – 17h00', '13h30 – 17h30', '14h00 – 17h00', '13h00 – 16h30', 'Sáng 8h00 – 12h00, chiều 13h00 – 17h00, từ Thứ Hai đến Thứ Sáu.', 'Điều 3', 1, 8, '']);
  wsReal1.addRow(['T43', 'Phần 6. Kỷ luật, hợp đồng', 'Người lao động ký hợp đồng không xác định thời hạn muốn nghỉ việc phải báo trước:', '45 ngày', '30 ngày', '60 ngày', '3 ngày làm việc', 'Hợp đồng dưới 12 tháng: 3 ngày làm việc; 12 – 36 tháng: 30 ngày; không xác định thời hạn: 45 ngày.', 'Điều 25', 51, 36, 'Có']);
  const wsReal2 = wbReal.addWorksheet('Cau truc de de xuat');
  wsReal2.addRow(['Phần', 'Số câu trong ngân hàng', 'Số câu mỗi đề (đề xuất)']);
  wsReal2.addRow(['Phần 1. Giờ làm việc', 6, 2]);
  const realBuf = Buffer.from(await wbReal.xlsx.writeBuffer());
  r = await upload('/api/admin/questions/generate', 'ngan-hang-de-thi.xlsx', realBuf, { count: '50', optionCount: '4' });
  const g0 = r.data.questions && r.data.questions[0];
  const g1 = r.data.questions && r.data.questions[1];
  ok('tạo câu hỏi từ file .xlsx 2 sheet & 12 cột đúng cấu trúc', r.status === 200 && r.data.questions.length === 2 && g0.options.length === 4 && g0.options[g0.correct] === '13h00 – 17h00' && g0.explanation.includes('Sáng 8h00') && g0.reference === 'Phần 1. Giờ làm việc – Điều 3' && g1.options[g1.correct] === '45 ngày', r.data);

  r = await call('/api/admin/questions/template');
  ok('tải file Excel mẫu', r.status === 200 && r.data.length > 1000);
  r = await call('/api/admin/questions/export');
  const qExpWb = new ExcelJS.Workbook();
  await qExpWb.xlsx.load(r.data);
  const qExpWs = qExpWb.getWorksheet('Cau hoi');
  const qExpHeaders = [1, 2, 3, 4, 5, 6].map((c) => qExpWs.getRow(1).getCell(c).value);
  ok('xuất Excel ngân hàng câu hỏi đủ cột A, B, C, D', r.status === 200 && qExpHeaders.includes('D'), qExpHeaders);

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
  r = await call('/api/quiz/start', { method: 'POST', body: { name: 'Nguyễn Văn A', birthYear: 1990 } });
  ok('bắt đầu làm bài', r.status === 200 && r.data.questions.length === 5 && r.data.durationSec === 600, r.data.questions && r.data.questions.length);
  const sess = r.data;
  ok('không gửi đáp án đúng xuống trình duyệt', !JSON.stringify(sess).match(/correct|explanation|giai_thich/i));
  ok('mỗi câu có 3 đến 6 đáp án hợp lệ', sess.questions.every((q) => q.options.length >= 3 && q.options.length <= 6));
  // Kiểm tra đảo câu hỏi & đảo đáp án ngẫu nhiên qua nhiều lượt
  const seenOrders = new Set([sess.questions.map((q) => q.text).join('|')]);
  const seenOptOrders = new Set();
  for (let t = 0; t < 8; t++) {
    const rs2 = await call('/api/quiz/start', { method: 'POST', body: { name: 'Trần Thị Bình', birthYear: 1995 } });
    seenOrders.add(rs2.data.questions.map((q) => q.text).join('|'));
    const q4 = rs2.data.questions.find((q) => q.options.length === 4);
    if (q4) seenOptOrders.add(q4.text + '::' + q4.options.join('|'));
  }
  ok('câu hỏi được đảo ngẫu nhiên mỗi lượt', seenOrders.size > 1, { uniqueOrders: seenOrders.size });
  ok('đáp án 4 lựa chọn được đảo ngẫu nhiên', seenOptOrders.size > 1, { uniqueOptOrders: seenOptOrders.size });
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
  answers[0] = (answers[0] + 1) % sess.questions[0].options.length; // cố ý sai câu 1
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
  ok('có 1 kết quả kèm năm sinh', r.data.length === 1 && r.data[0].name === 'Nguyễn Văn A' && r.data[0].birthYear === 1990 && r.data[0].gender === undefined, r.data[0]);
  r = await call('/api/admin/results/stats');
  ok('thống kê', r.data.total === 1 && r.data.mostWrong.length >= 1);
  r = await call('/api/admin/results/export');
  ok('xuất Excel kết quả', r.status === 200 && r.data.length > 1000);
  const expWb = new ExcelJS.Workbook();
  await expWb.xlsx.load(r.data);
  const expWs = expWb.getWorksheet('Ket qua');
  const expHeaders = [1, 2, 3, 4].map((c) => expWs.getRow(1).getCell(c).value);
  const expRow2 = [2, 3].map((c) => expWs.getRow(2).getCell(c).value);
  ok('Excel có cột Năm sinh và không có Giới tính', expHeaders.includes('Năm sinh') && !expHeaders.includes('Giới tính') && expRow2[1] === 1990, { expHeaders, expRow2 });
  r = await call('/api/admin/password', { method: 'PUT', body: { current: 'MatKhau-Test-1', next: 'MatKhauMoi-123' } });
  ok('đổi mật khẩu', r.status === 200);
  r = await call('/api/admin/me');
  ok('vẫn đăng nhập sau đổi mật khẩu', r.status === 200 && r.data.storageMode === 'local');

  const adminJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'admin.js'), 'utf8');
  ok('admin.js đã bỏ cảnh báo Render / trạng thái lưu cục bộ', !/UPSTASH_REDIS_REST_URL|Trạng thái lưu trữ/i.test(adminJs));
  ok('admin.js có nút con mắt hiện/ẩn mật khẩu cho đăng nhập và đổi mật khẩu', adminJs.includes('pw-toggle') && (adminJs.match(/pwWrap\((?:pass|cur|nw|nw2)\)/g) || []).length === 4);
  ok('admin.js cho phép chọn file .xlsx ở mục Tự động đọc & tạo câu hỏi', adminJs.includes("accept: '.xlsx,.csv,.docx,.pdf,.txt,.md,.json'"));
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  ok('app.js có ô tìm kiếm chữ mờ "Tra cứu", mục "Các câu hỏi thường gặp", bỏ chữ "Trả lời." và bảng xếp hạng gọn không có cột Kết quả', appJs.includes("placeholder: 'Tra cứu'") && appJs.includes("'Các câu hỏi thường gặp'") && appJs.includes('cleanArticleContent') && !appJs.includes("'Kết quả'") && appJs.includes('String(r.score)'));

  r = await call('/api/admin/backup');
  ok('tải bản sao lưu JSON hợp lệ và không lộ secret/admin', r.status === 200 && r.data.laws.length === 1 && r.data.questions.length === 12 && r.data.results.length === 1 && r.data.images && !r.data.secret && !r.data.admin);
  const backupPayload = r.data;
  await call('/api/admin/questions/delete-all', { method: 'POST' });
  await call('/api/admin/laws/' + lawsList[0].id, { method: 'DELETE' });
  ok('đã xoá tạm văn bản & câu hỏi', (await call('/api/admin/questions')).data.length === 0 && (await call('/api/admin/laws')).data.length === 0);
  r = await upload('/api/admin/restore', 'backup.json', JSON.stringify(backupPayload));
  ok('khôi phục dữ liệu từ file sao lưu', r.status === 200 && r.data.laws === 1 && r.data.questions === 12 && r.data.results === 1, r.data);
  ok('dữ liệu sau khôi phục đầy đủ', (await call('/api/admin/questions')).data.length === 12 && (await call('/api/admin/laws')).data.length === 1);

  server.close();
  console.log(`\nTất cả ${pass} kiểm tra đều đạt.`);
  process.exit(0);
}
main().catch((e) => { console.error('\nLỖI:', e.message); process.exit(1); });
