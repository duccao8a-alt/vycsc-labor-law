'use strict';
// Đặt lại mật khẩu quản trị:  node scripts/reset-admin.js [mat_khau_moi] [ten_dang_nhap]
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db, saveSync } = require('../server/store');

const password = process.argv[2] || crypto.randomBytes(9).toString('base64url');
const username = process.argv[3] || (db.admin && db.admin.username) || 'admin';
db.admin = { username, hash: bcrypt.hashSync(password, 10), mustChange: !process.argv[2] };
saveSync();
console.log('Đã đặt lại tài khoản quản trị.');
console.log('Tên đăng nhập:', username);
console.log('Mật khẩu     :', password);
