'use strict';
const express = require('express');
const { createClient } = require('@libsql/client');
const { AsyncLocalStorage } = require('async_hooks');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const crypto = require('crypto');
const nodemailer = require('nodemailer');

const PORT = process.env.PORT || 3000;
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data.db');
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@gamearena.in').toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 24) { console.error('JWT_SECRET (min 24 chars) set karo.'); process.exit(1); }
if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 8) { console.error('ADMIN_PASSWORD (min 8 chars) set karo.'); process.exit(1); }

/* ---------- database ---------- */
const DB_URL = process.env.DATABASE_URL || ('file:' + DB_FILE);
const client = createClient({ url: DB_URL, authToken: process.env.DATABASE_TOKEN || undefined });
const als = new AsyncLocalStorage(); // transaction ke andar saari queries usi transaction me chalti hain
const IS_FILE = DB_URL.startsWith('file:');
let chain = Promise.resolve(); // ek waqt me ek hi transaction (double-spend aur lock ki dikkat se bachne ke liye)
const withLock = fn => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };
const exec = a => { const t = als.getStore(); if (t) return t.execute(a); return IS_FILE ? withLock(() => client.execute(a)) : client.execute(a); };
const rowObj = (rs, r) => { const o = {}; rs.columns.forEach((c, i) => { o[c] = r[i]; }); return o; };
const db = {
  prepare: sql => ({
    get: async (...a) => { const rs = await exec({ sql, args: a }); return rs.rows[0] ? rowObj(rs, rs.rows[0]) : undefined; },
    all: async (...a) => { const rs = await exec({ sql, args: a }); return rs.rows.map(r => rowObj(rs, r)); },
    run: async (...a) => { const rs = await exec({ sql, args: a }); return { changes: rs.rowsAffected, lastInsertRowid: Number(rs.lastInsertRowid) }; }
  }),
  exec: sql => client.executeMultiple(sql)
};
async function initDb() {
await db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pw TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', coins INTEGER NOT NULL DEFAULT 0 CHECK(coins>=0), created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS contests(id INTEGER PRIMARY KEY, game TEXT, mode TEXT, fee INTEGER, prize INTEGER, time TEXT, rid TEXT DEFAULT '', rpw TEXT DEFAULT '', st TEXT DEFAULT 'open', win TEXT DEFAULT '', rounds INTEGER DEFAULT 1, cur INTEGER DEFAULT 0, rw TEXT DEFAULT '[]', created INTEGER);
CREATE TABLE IF NOT EXISTS joins(id INTEGER PRIMARY KEY, contest_id INTEGER NOT NULL REFERENCES contests(id), user_id INTEGER NOT NULL REFERENCES users(id), team TEXT NOT NULL, nm TEXT, gid TEXT, ts INTEGER, UNIQUE(contest_id,user_id));
CREATE TABLE IF NOT EXISTS deposits(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, amount INTEGER, method TEXT, utr TEXT NOT NULL, st TEXT DEFAULT 'pending', ts INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS dep_utr ON deposits(lower(utr));
CREATE TABLE IF NOT EXISTS withdrawals(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, amount INTEGER, details TEXT, st TEXT DEFAULT 'pending', utr TEXT DEFAULT '', ts INTEGER);
CREATE TABLE IF NOT EXISTS txs(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, text TEXT, amount INTEGER, ts INTEGER);
CREATE TABLE IF NOT EXISTS pms(id INTEGER PRIMARY KEY, name TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS banners(id INTEGER PRIMARY KEY, t TEXT, d TEXT, th TEXT, link TEXT, img TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS popups(id INTEGER PRIMARY KEY, t TEXT, m TEXT, b TEXT, link TEXT, fq TEXT, img TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS offers(id INTEGER PRIMARY KEY, t TEXT, d TEXT, code TEXT, bonus INTEGER, exp TEXT, img TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS claims(offer_id INTEGER, user_id INTEGER, PRIMARY KEY(offer_id,user_id));
CREATE TABLE IF NOT EXISTS popup_seen(popup_id INTEGER, user_id INTEGER, PRIMARY KEY(popup_id,user_id));
CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, category TEXT, status TEXT DEFAULT 'open', created INTEGER, updated INTEGER, user_unread INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS faq(id INTEGER PRIMARY KEY, q TEXT, kw TEXT, a TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS ticket_msgs(id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL, sender TEXT, text TEXT, ts INTEGER);
`);
for (const c of ['blocked INTEGER DEFAULT 0', 'verified INTEGER DEFAULT 1', 'vtok TEXT', 'vexp INTEGER', 'rtok TEXT', 'rexp INTEGER']) { try { await db.exec('ALTER TABLE users ADD COLUMN ' + c); } catch (e) { /* already there */ } }
await db.exec('CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, ts INTEGER, action TEXT, detail TEXT)');
for (const [t, c] of [['pms', "type TEXT DEFAULT 'upi'"], ['pms', 'holder TEXT'], ['pms', 'acc TEXT'], ['pms', 'ifsc TEXT'], ['pms', 'bank TEXT'], ['pms', 'active INTEGER DEFAULT 1'],
  ['deposits', 'mid INTEGER'], ['deposits', 'mode TEXT'], ['deposits', 'done INTEGER'], ['withdrawals', 'mode TEXT'], ['withdrawals', 'channel INTEGER'], ['withdrawals', 'done INTEGER']]) {
  try { await db.exec('ALTER TABLE ' + t + ' ADD COLUMN ' + c); } catch (e) { /* already there */ }
}
if (!(await db.prepare('SELECT COUNT(*) n FROM faq').get()).n) { // bot ke shuruati jawab (admin badal sakta hai)
  const F = [
    ['Contest me kaise join karun?', 'join, contest, kaise, entry, shamil, team', 'Contests tab me contest chuno, Team A ya B chuno, apna game name aur game ID daalo aur Join dabao. Entry fee coins se kat jaati hai aur contest My Matches me aa jaata hai.'],
    ['Room ID aur Password kahan milega?', 'room, password, code, custom', 'Contest live hone par Room ID aur Password My Matches me aapke match ke andar dikhta hai. Admin Room save karke contest LIVE karta hai, tabhi dikhega.'],
    ['Deposit kaise karein?', 'deposit, coins kaise, paisa daalna, add coins, recharge', 'Wallet me deposit section kholo. Wahan dikhne wale payment method par payment karo, phir amount, method aur Transaction/UTR ID daalkar request bhejo. Admin check karke coins jod deta hai.'],
    ['UTR kya hota hai?', 'utr, transaction id, reference, pehle use, already used', 'UTR payment ka transaction/reference number hota hai (UPI app me payment details me milta hai). Ek UTR sirf ek baar use ho sakta hai, galat ya pehle use hua UTR reject ho jaata hai.'],
    ['Withdrawal kaise karein?', 'withdraw, withdrawal, nikalna, paise nikalna, cash out', 'Wallet me withdrawal section me amount aur UPI/Bank details daalo. Admin check karke payment karta hai aur Wallet history me Payment UTR dikhta hai. Isme kuch ghante lag sakte hain.'],
    ['Password bhool gaya ya badalna hai', 'password, bhool, forgot, reset, badalna, login', 'Login page par "Password bhool gaye?" dabao, Gmail par reset link aayega. Password badalne ke liye Account tab kholo.'],
    ['Match ka result kaun decide karta hai?', 'result, winner, round, score, jeeta, haara', 'Har round aur match ka result sirf admin decide karta hai. Winner ke baad prize winning team ke members me barabar baant diya jaata hai.'],
    ['Prize kab milta hai?', 'prize, inaam, jeet, winning', 'Admin winner declare karte hi prize coins wallet me aa jaate hain (Wallet history me dikhta hai). Match abhi live ho to result ka wait karo.'],
    ['Contest cancel ho gaya, fee ka kya?', 'cancel, refund, fee wapas, wapas', 'Contest cancel hone par entry fee apne aap wapas wallet me aa jaati hai (history me Refund dikhta hai).'],
    ['Offer ya bonus kaise milta hai?', 'offer, bonus, promo, code, free coins', 'Offers tab me active offers dikhte hain. Claim dabane par bonus coins mil jaate hain, ek offer ek hi baar.']
  ];
  for (const f of F) await (await db.prepare('INSERT INTO faq(q,kw,a) VALUES(?,?,?)').run(...f));
}
{ // admin account (single admin) - password env se sync hota hai
  const hash = bcrypt.hashSync(ADMIN_PASSWORD, 10);
  const a = (await db.prepare("SELECT id FROM users WHERE role='admin'").get());
  if (a) (await db.prepare('UPDATE users SET email=?, pw=? WHERE id=?').run(ADMIN_EMAIL, hash, a.id));
  else (await db.prepare("INSERT INTO users(email,name,pw,role,coins,created) VALUES(?,?,?,?,0,?)").run(ADMIN_EMAIL, 'Admin', hash, 'admin', Date.now()));
}

}

/* ---------- helpers ---------- */
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m, s = 400) => { throw new HttpError(s, m); };
const wrap = fn => async (req, res) => {
  try { res.json((await fn(req, res)) || { ok: true }); }
  catch (e) {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    console.error(e); res.status(500).json({ error: 'Server error' });
  }
};
const int = (v, min, max, label) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) bad(label + ' galat hai'); return n; };
const str = (v, max, label, req = true) => { const s = String(v == null ? '' : v).trim(); if (req && !s) bad(label + ' daalo'); if (s.length > max) bad(label + ' bahut lamba hai'); return s; };
const link = v => { const s = str(v, 300, 'Link', false); if (s && !/^https:\/\//i.test(s)) bad('Link https:// se shuru hona chahiye'); return s; };
const image = v => { const s = String(v || ''); if (!s) return ''; if (!/^data:image\/(jpeg|png|webp|gif);base64,/.test(s) || s.length > 450000) bad('Image galat ya bahut badi hai'); return s; };
const addTx = async (uid, text, amount) => (await db.prepare('INSERT INTO txs(user_id,text,amount,ts) VALUES(?,?,?,?)').run(uid, text, amount, Date.now()));
const credit = async (uid, amt) => (await db.prepare('UPDATE users SET coins=coins+? WHERE id=?').run(amt, uid));
const size = m => parseInt(m, 10);
const contestRow = r => ({ id: r.id, game: r.game, mode: r.mode, fee: r.fee, prize: r.prize, time: r.time, rid: r.rid, rpw: r.rpw, st: r.st, win: r.win, rounds: r.rounds, cur: r.cur, rw: JSON.parse(r.rw) });
const getContest = async id => { const r = (await db.prepare('SELECT * FROM contests WHERE id=?').get(id)); if (!r) bad('Contest nahi mila', 404); return r; };
const tx = fn => (...args) => withLock(async () => { // db transaction (rollback agar error aaye)
  const t = await client.transaction('write');
  try { const r = await als.run(t, () => fn(...args)); await t.commit(); return r; }
  catch (e) { try { await t.rollback(); } catch (_) { /* ignore */ } throw e; }
  finally { t.close(); }
});
const ADMIN_HOST = (process.env.ADMIN_HOST || '').toLowerCase();
const onAdminHost = req => !!ADMIN_HOST && req.hostname.toLowerCase() === ADMIN_HOST;
// ADMIN_HOST set ho to admin sirf us address par, aur baaki users us address par nahi chalte
const hostOk = (req, role) => !ADMIN_HOST || ((role === 'admin') === onAdminHost(req));
const UPI_RE = /^[a-zA-Z0-9._-]{1,64}@[a-zA-Z][a-zA-Z0-9]{1,30}$/;
const vName = (v, l) => { const s = str(v, 60, l); if (!/^[A-Za-z][A-Za-z .'-]{1,59}$/.test(s)) bad(l + ' sahi likho (sirf letters)'); return s; };
const acctNo = v => { const s = str(v, 30, 'Account number'); if (!/^\d{6,20}$/.test(s)) bad('Account number sirf 6-20 ank ka hona chahiye'); return s; };
const ifscF = v => { const s = str(v, 20, 'IFSC').toUpperCase(); if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(s)) bad('IFSC sahi format me daalo (jaise SBIN0001234)'); return s; };
const bankName = v => { const s = str(v, 60, 'Bank ka naam'); if (!/^[A-Za-z0-9 .&-]{2,60}$/.test(s)) bad('Bank ka naam sahi likho'); return s; };
const hashTok = t => crypto.createHash('sha256').update(t).digest('hex');
const BASE_URL = (process.env.BASE_URL || ('http://localhost:' + PORT)).replace(/\/$/, '');
const MAIL_MODE = process.env.SMTP_HOST ? 'smtp' : (process.env.EMAIL_MODE === 'console' ? 'console' : 'off');
const mailer = MAIL_MODE === 'smtp' ? nodemailer.createTransport({ host: process.env.SMTP_HOST, port: +(process.env.SMTP_PORT || 587), secure: process.env.SMTP_PORT === '465', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }) : null;
const REQUIRE_VERIFY = process.env.REQUIRE_EMAIL_VERIFY === '1' && MAIL_MODE !== 'off';
const MIN_DEPOSIT = +process.env.MIN_DEPOSIT || 1, MIN_WITHDRAW = +process.env.MIN_WITHDRAW || 1;
async function sendMail(to, subject, text) {
  if (MAIL_MODE === 'smtp') await mailer.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, text });
  else if (MAIL_MODE === 'console') console.log('[MAIL] to=' + to + ' | ' + subject + ' | ' + text);
  else bad('Email setup nahi hai', 503);
}
async function sendVerify(uid, email) {
  const t = crypto.randomBytes(24).toString('base64url');
  (await db.prepare('UPDATE users SET vtok=?,vexp=? WHERE id=?').run(hashTok(t), Date.now() + 24 * 3600 * 1000, uid));
  await sendMail(email, 'GameArena - Gmail verify karo', 'Gmail verify karne ke liye ye link kholo (24 ghante valid): ' + BASE_URL + '/#verify=' + t);
}

/* ---------- app ---------- */
const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'", "'unsafe-inline'"], scriptSrcAttr: ["'unsafe-inline'"],
  styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'], fontSrc: ['https://fonts.gstatic.com'],
  imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], objectSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
app.use(express.json({ limit: '1mb' }));
app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false }));
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Bahut attempts, thodi der baad try karo' } });

const sign = u => jwt.sign({ id: u.id, role: u.role }, JWT_SECRET, { expiresIn: '7d' });
async function auth(req, res, next) {
  const h = req.headers.authorization || '';
  try {
    const p = jwt.verify(h.replace(/^Bearer /, ''), JWT_SECRET);
    const u = (await db.prepare('SELECT id,email,name,role,coins,created,blocked FROM users WHERE id=?').get(p.id));
    if (!u) throw new Error('no user');
    if (u.blocked && u.role !== 'admin') return res.status(403).json({ error: 'Aapka account block hai' });
    if (!hostOk(req, u.role)) throw new Error('wrong host');
    req.user = u; next();
  } catch (e) { res.status(401).json({ error: 'Login dobara karo' }); }
}
const adminOnly = (req, res, next) => req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Sirf admin' });

/* ---------- auth ---------- */
app.post('/api/register', authLimit, wrap(async req => {
  if (onAdminHost(req)) bad('Not found', 404);
  const email = str(req.body.email, 120, 'Gmail').toLowerCase();
  const pw = String(req.body.password || '');
  const name = str(req.body.name, 40, 'Naam', false) || email.split('@')[0];
  if (!/^[^@\s]+@gmail\.com$/.test(email)) bad('Valid Gmail daalo (example@gmail.com)');
  if (pw.length < 6 || pw.length > 72) bad('Password 6 se 72 character ka ho');
  if (email === ADMIN_EMAIL || (await db.prepare('SELECT 1 FROM users WHERE email=?').get(email))) bad('Ye Gmail pehle se registered hai', 409);
  const r = (await db.prepare('INSERT INTO users(email,name,pw,role,coins,created,verified) VALUES(?,?,?,?,0,?,?)').run(email, name, bcrypt.hashSync(pw, 10), 'user', Date.now(), REQUIRE_VERIFY ? 0 : 1));
  if (REQUIRE_VERIFY) { await sendVerify(r.lastInsertRowid, email); return { pending: true, msg: 'Verification link ' + email + ' par bhej diya gaya. Link kholo, phir login karo.' }; }
  return { token: sign({ id: r.lastInsertRowid, role: 'user' }), role: 'user', email };
}));
app.post('/api/login', authLimit, wrap(async req => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const u = (await db.prepare('SELECT * FROM users WHERE email=?').get(email));
  if (u && !hostOk(req, u.role)) bad('Gmail ya password galat hai', 401);
  if (!u || !bcrypt.compareSync(String(req.body.password || ''), u.pw)) bad('Gmail ya password galat hai', 401);
  if (u.blocked && u.role !== 'admin') bad('Aapka account block hai', 403);
  if (u.role === 'user' && u.verified === 0) { await sendVerify(u.id, u.email); bad('Gmail verify nahi hui - naya verification link bhej diya gaya', 403); }
  return { token: sign(u), role: u.role, email: u.email };
}));
app.post('/api/forgot', authLimit, wrap(async req => {
  if (MAIL_MODE === 'off') bad('Email setup nahi hai - admin se contact karo', 503);
  const email = String(req.body.email || '').trim().toLowerCase();
  const u = (await db.prepare("SELECT id FROM users WHERE email=? AND role='user'").get(email));
  if (u) {
    const t = crypto.randomBytes(24).toString('base64url');
    (await db.prepare('UPDATE users SET rtok=?,rexp=? WHERE id=?').run(hashTok(t), Date.now() + 30 * 60 * 1000, u.id));
    await sendMail(email, 'GameArena - password reset', 'Password badalne ke liye ye link kholo (30 minute valid): ' + BASE_URL + '/#reset=' + t);
  }
  return { msg: 'Agar ye Gmail registered hai to reset link bhej diya gaya hai' };
}));
app.post('/api/reset', authLimit, wrap(async req => {
  const pw = String(req.body.password || ''); if (pw.length < 6 || pw.length > 72) bad('Password 6 se 72 character ka ho');
  const u = (await db.prepare("SELECT id FROM users WHERE rtok=? AND rexp>? AND role='user'").get(hashTok(String(req.body.token || '')), Date.now()));
  if (!u) bad('Reset link galat ya expire ho gaya');
  (await db.prepare('UPDATE users SET pw=?,rtok=NULL,rexp=NULL WHERE id=?').run(bcrypt.hashSync(pw, 10), u.id));
  return { msg: 'Password badal gaya, ab login karo' };
}));
app.post('/api/verify', authLimit, wrap(async req => {
  const u = (await db.prepare('SELECT id FROM users WHERE vtok=? AND vexp>?').get(hashTok(String(req.body.token || '')), Date.now()));
  if (!u) bad('Verification link galat ya expire ho gaya');
  (await db.prepare('UPDATE users SET verified=1,vtok=NULL,vexp=NULL WHERE id=?').run(u.id));
  return { msg: 'Gmail verify ho gaya, ab login karo' };
}));
app.post('/api/change-password', auth, wrap(async req => {
  const u = (await db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id));
  if (u.role === 'admin') bad('Admin password hosting ke ADMIN_PASSWORD setting se badlo');
  if (!bcrypt.compareSync(String(req.body.old || ''), u.pw)) bad('Purana password galat hai', 401);
  const pw = String(req.body.password || ''); if (pw.length < 6 || pw.length > 72) bad('Naya password 6 se 72 character ka ho');
  (await db.prepare('UPDATE users SET pw=? WHERE id=?').run(bcrypt.hashSync(pw, 10), u.id));
  return { msg: 'Password badal gaya' };
}));

app.get('/api/config', (req, res) => res.json({ admin: onAdminHost(req) }));

/* ---------- state (role ke hisaab se) ---------- */
const promoOut = {
  banners: async () => (await db.prepare('SELECT id,t,d,th,link,img,active "on" FROM banners ORDER BY id DESC').all()),
  popups: async () => (await db.prepare('SELECT id,t,m,b,link,fq,img,active "on" FROM popups ORDER BY id DESC').all()),
  offers: async () => (await db.prepare('SELECT id,t,d,code,bonus,exp,img,active "on" FROM offers ORDER BY id DESC').all())
};
async function loadTickets(where, params, withEmail) {
  const rows = (await db.prepare('SELECT t.id,t.category cat,t.status st,t.created ts,t.updated upd,t.user_unread uu,u.email e FROM tickets t JOIN users u ON u.id=t.user_id ' + where + ' ORDER BY t.id DESC LIMIT 300').all(...params));
  if (!rows.length) return rows;
  const ids = rows.map(r => r.id);
  const by = {};
  (await db.prepare('SELECT ticket_id,sender s,text t,ts FROM ticket_msgs WHERE ticket_id IN (' + ids.map(() => '?').join(',') + ') ORDER BY id').all(...ids))
    .forEach(m => (by[m.ticket_id] = by[m.ticket_id] || []).push({ s: m.s, t: m.t, ts: m.ts }));
  rows.forEach(r => { r.msgs = by[r.id] || []; if (!withEmail) delete r.e; });
  return rows;
}
app.get('/api/state', auth, wrap(async req => {
  const u = req.user, S = {};
  S.pms = (await db.prepare('SELECT id,name,type,detail,holder,acc,ifsc,bank,active "on" FROM pms').all());
  S.faq = (await db.prepare('SELECT id,q,kw,a,active "on" FROM faq ORDER BY id').all());
  S.banners = await promoOut.banners(); S.popups = await promoOut.popups(); S.offers = await promoOut.offers();
  if (u.role === 'admin') {
    S.users = (await db.prepare("SELECT id,email e,name n,coins,created ts,blocked FROM users WHERE role='user' ORDER BY id DESC").all());
    S.contests = (await db.prepare('SELECT * FROM contests ORDER BY id DESC').all()).map(contestRow);
    S.joins = (await db.prepare('SELECT j.contest_id c,u.email e,j.team t,j.nm,j.gid,j.ts FROM joins j JOIN users u ON u.id=j.user_id ORDER BY j.id').all());
    S.deps = (await db.prepare('SELECT d.id,u.email e,d.amount a,d.method m,d.mid,d.mode,d.utr r,d.st,d.ts,d.done FROM deposits d JOIN users u ON u.id=d.user_id ORDER BY d.id DESC').all());
    S.wds = (await db.prepare('SELECT w.id,u.email e,w.amount a,w.details d,w.mode,w.channel,w.st,w.utr,w.ts,w.done FROM withdrawals w JOIN users u ON u.id=w.user_id ORDER BY w.id DESC').all());
    S.tx = (await db.prepare('SELECT u.email e,t.text t,t.amount a,t.ts FROM txs t JOIN users u ON u.id=t.user_id ORDER BY t.id DESC LIMIT 3000').all());
    S.tickets = await loadTickets('', [], true);
    S.audit = (await db.prepare('SELECT ts,action,detail FROM audit ORDER BY id DESC LIMIT 300').all());
    const cl = (await db.prepare('SELECT c.offer_id,u.email FROM claims c JOIN users u ON u.id=c.user_id').all());
    S.offers.forEach(o => { o.claimed = cl.filter(c => c.offer_id === o.id).map(c => c.email); });
    return { me: 'admin', S };
  }
  const mine = new Set((await db.prepare('SELECT contest_id FROM joins WHERE user_id=?').all(u.id)).map(r => r.contest_id));
  S.contests = (await db.prepare('SELECT * FROM contests ORDER BY id DESC LIMIT 300').all()).map(r => {
    const c = contestRow(r); if (!(mine.has(r.id) && r.st === 'live')) { c.rid = ''; c.rpw = ''; } return c; });
  const minId = S.contests.length ? S.contests[S.contests.length - 1].id : 0;
  S.joins = (await db.prepare('SELECT contest_id c,user_id uid,team t,nm,gid,ts FROM joins WHERE contest_id>=?').all(minId))
    .map(j => j.uid === u.id ? { c: j.c, e: u.email, t: j.t, nm: j.nm, gid: j.gid, ts: j.ts } : { c: j.c, e: '', t: j.t, nm: j.nm, gid: '', ts: j.ts });
  S.deps = (await db.prepare('SELECT id,amount a,method m,mode,utr r,st,ts,done FROM deposits WHERE user_id=? ORDER BY id DESC').all(u.id)).map(d => ({ ...d, e: u.email }));
  S.wds = (await db.prepare('SELECT id,amount a,details d,mode,st,utr,ts,done FROM withdrawals WHERE user_id=? ORDER BY id DESC').all(u.id)).map(d => ({ ...d, e: u.email }));
  S.tx = (await db.prepare('SELECT text t,amount a,ts FROM txs WHERE user_id=? ORDER BY id DESC LIMIT 500').all(u.id)).map(t => ({ ...t, e: u.email }));
  S.pms = S.pms.filter(x => x.on); S.faq = S.faq.filter(x => x.on); S.banners = S.banners.filter(x => x.on); S.popups = S.popups.filter(x => x.on); S.offers = S.offers.filter(x => x.on);
  const got = new Set((await db.prepare('SELECT offer_id FROM claims WHERE user_id=?').all(u.id)).map(r => r.offer_id));
  S.offers.forEach(o => { o.claimed = got.has(o.id) ? [u.email] : []; });
  const seen = (await db.prepare('SELECT popup_id FROM popup_seen WHERE user_id=?').all(u.id)).map(r => r.popup_id);
  S.users = [{ e: u.email, n: u.name, coins: u.coins, ts: u.created, seen }];
  S.tickets = await loadTickets('WHERE t.user_id=?', [u.id], false);
  return { me: u.email, S };
}));

/* ---------- user actions ---------- */
app.post('/api/join', auth, wrap(tx(async req => {
  const u = req.user, c = await getContest(int(req.body.contestId, 1, 1e9, 'Contest'));
  const team = req.body.team; if (team !== 'A' && team !== 'B') bad('Team chuno');
  const nm = str(req.body.nm, 40, 'Game name'), gid = str(req.body.gid, 40, 'Game ID');
  if (c.st !== 'open') bad('Is contest me ab join nahi ho sakta');
  if ((await db.prepare('SELECT 1 FROM joins WHERE contest_id=? AND user_id=?').get(c.id, u.id))) bad('Aap pehle se join ho', 409);
  if ((await db.prepare('SELECT COUNT(*) n FROM joins WHERE contest_id=? AND team=?').get(c.id, team)).n >= size(c.mode)) bad('Team ' + team + ' full hai', 409);
  if ((await db.prepare('UPDATE users SET coins=coins-? WHERE id=? AND coins>=?').run(c.fee, u.id, c.fee)).changes === 0) bad('Coins kam hain - pehle deposit karo');
  (await db.prepare('INSERT INTO joins(contest_id,user_id,team,nm,gid,ts) VALUES(?,?,?,?,?,?)').run(c.id, u.id, team, nm, gid, Date.now()));
  await addTx(u.id, 'Join fee - ' + c.game + ' ' + c.mode, -c.fee);
  return { msg: 'Team ' + team + ' me join ho gaye!' };
})));
app.post('/api/deposit', auth, wrap(async req => {
  const amount = int(req.body.amount, MIN_DEPOSIT, 1000000, 'Amount');
  const mode = ['upi', 'qr', 'bank'].includes(req.body.mode) ? req.body.mode : bad('Deposit ka tareeka chuno');
  const pm = (await db.prepare('SELECT * FROM pms WHERE id=? AND active=1').get(Number(req.body.method) || 0));
  if (!pm || (mode === 'bank') !== (pm.type === 'bank')) bad('Payment method galat hai');
  const utr = str(req.body.utr, 40, 'UTR');
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(utr)) bad('UTR sahi format me daalo (6-40 letters/numbers)');
  try { (await db.prepare('INSERT INTO deposits(user_id,amount,method,mid,mode,utr,ts) VALUES(?,?,?,?,?,?,?)').run(req.user.id, amount, pm.name, pm.id, mode, utr, Date.now())); }
  catch (e) { if (String(e.message).includes('UNIQUE')) bad('Ye UTR pehle se use ho chuka hai - sahi aur naya UTR daalo', 409); throw e; }
  return { msg: 'Deposit request admin ko bhej di gayi' };
}));
app.post('/api/withdraw', auth, wrap(tx(async req => {
  const b = req.body, amount = int(b.amount, MIN_WITHDRAW, 1000000, 'Amount'), mode = b.mode === 'bank' ? 'bank' : 'upi';
  let details;
  if (mode === 'upi') { const u = str(b.upi, 80, 'UPI ID'); if (!UPI_RE.test(u)) bad('UPI ID sahi format me daalo (jaise name@bank)'); details = 'UPI: ' + u; }
  else details = 'Bank: ' + vName(b.holder, 'Account holder') + ' | A/C ' + acctNo(b.acc) + ' | IFSC ' + ifscF(b.ifsc) + ' | ' + bankName(b.bank);
  if ((await db.prepare('UPDATE users SET coins=coins-? WHERE id=? AND coins>=?').run(amount, req.user.id, amount)).changes === 0) bad('Itne coins nahi hain');
  (await db.prepare('INSERT INTO withdrawals(user_id,amount,details,mode,ts) VALUES(?,?,?,?,?)').run(req.user.id, amount, details, mode, Date.now()));
  await addTx(req.user.id, 'Withdrawal request', -amount);
  return { msg: 'Withdrawal request bhej di gayi' };
})));
app.post('/api/claim/:id', auth, wrap(tx(async req => {
  const o = (await db.prepare('SELECT * FROM offers WHERE id=?').get(req.params.id));
  if (!o || !o.active || o.bonus <= 0 || (o.exp && new Date(o.exp + 'T23:59:59').getTime() < Date.now())) bad('Ye offer ab available nahi hai');
  try { (await db.prepare('INSERT INTO claims(offer_id,user_id) VALUES(?,?)').run(o.id, req.user.id)); } catch (e) { bad('Ye offer aap pehle claim kar chuke ho', 409); }
  await credit(req.user.id, o.bonus); await addTx(req.user.id, 'Offer bonus - ' + o.t, o.bonus);
  return { msg: o.bonus + ' coins mil gaye!' };
})));
app.post('/api/popup-seen/:id', auth, wrap(async req => {
  (await db.prepare('INSERT OR IGNORE INTO popup_seen(popup_id,user_id) VALUES(?,?)').run(Number(req.params.id) || 0, req.user.id));
}));

/* ---------- admin: contests ---------- */
const A = [auth, adminOnly];
app.use('/api/admin', ...A, (req, res, next) => { // har safal admin action ka log
  const oj = res.json.bind(res);
  res.json = b => { if (res.statusCode < 400 && !req.originalUrl.endsWith('/read-all')) { const d = { ...req.body }; delete d.img; db.prepare('INSERT INTO audit(ts,action,detail) VALUES(?,?,?)').run(Date.now(), req.method + ' ' + req.originalUrl.replace('/api/admin/', ''), JSON.stringify(d).slice(0, 300)).catch(() => {}); } return oj(b); };
  next();
});
app.post('/api/admin/contests', ...A, wrap(async req => {
  const b = req.body;
  if (!['Free Fire', 'BGMI', 'PUBG'].includes(b.game)) bad('Game galat hai');
  if (!['1v1', '2v2', '4v4'].includes(b.mode)) bad('Mode galat hai');
  await db.prepare('INSERT INTO contests(game,mode,fee,prize,time,rounds,created) VALUES(?,?,?,?,?,?,?)')
    .run(b.game, b.mode, int(b.fee, 0, 100000, 'Fee'), int(b.prize, 1, 10000000, 'Prize'), str(b.time, 40, 'Time', false) || 'TBA', int(b.rounds || 1, 1, 15, 'Rounds'), Date.now());
  return { msg: 'Contest ban gaya' };
}));
app.post('/api/admin/contests/:id/room', ...A, wrap(async req => {
  const c = await getContest(req.params.id); if (c.st !== 'open' && c.st !== 'live') bad('Ye contest khatam ho chuka hai');
  const cur = c.cur || JSON.parse(c.rw).length + 1;
  (await db.prepare("UPDATE contests SET rid=?,rpw=?,st='live',cur=? WHERE id=?").run(str(req.body.rid, 40, 'Room ID'), str(req.body.rpw, 40, 'Password', false), cur, c.id));
  return { msg: 'Room details save - contest LIVE' };
}));
app.post('/api/admin/contests/:id/rounds', ...A, wrap(async req => {
  const c = await getContest(req.params.id), rw = JSON.parse(c.rw);
  if (c.st === 'done' || c.st === 'cancelled') bad('Contest khatam ho chuka hai');
  const n = int(req.body.rounds, 1, 15, 'Rounds'); if (n < rw.length) bad('Itne rounds to ho chuke hain (' + rw.length + ')');
  (await db.prepare('UPDATE contests SET rounds=?,cur=? WHERE id=?').run(n, c.st === 'live' && rw.length < n ? rw.length + 1 : c.cur, c.id));
  return { msg: 'Total rounds ' + n + ' set ho gaye' };
}));
const finish = async (c, team) => {
  const m = (await db.prepare('SELECT user_id FROM joins WHERE contest_id=? AND team=?').all(c.id, team));
  if (!m.length) bad('Us team me koi member nahi');
  const each = Math.floor(c.prize / m.length);
  for (const x of m) { await credit(x.user_id, each); await addTx(x.user_id, 'Prize - ' + c.game + ' ' + c.mode, each); }
  (await db.prepare("UPDATE contests SET st='done',win=? WHERE id=?").run(team, c.id));
  return 'Team ' + team + ' winner - har member ko ' + each + ' coins mile';
};
app.post('/api/admin/contests/:id/round', ...A, wrap(tx(async req => {
  const c = await getContest(req.params.id), rw = JSON.parse(c.rw), team = req.body.team;
  if (c.st !== 'live') bad('Contest live nahi hai'); if (team !== 'A' && team !== 'B') bad('Team chuno');
  if (rw.length >= c.rounds) bad('Saare rounds ho chuke hain');
  rw.push(team);
  const a = rw.filter(x => x === 'A').length, b = rw.length - a;
  (await db.prepare('UPDATE contests SET rw=?,cur=? WHERE id=?').run(JSON.stringify(rw), rw.length >= c.rounds ? rw.length : rw.length + 1, c.id));
  if (rw.length >= c.rounds) {
    if (a !== b) return { msg: await finish(c, a > b ? 'A' : 'B') };
    return { msg: 'Rounds tie hain (A ' + a + ' - B ' + b + '). Rounds badhao ya winner khud chuno' };
  }
  return { msg: 'Round ' + rw.length + ' ka winner Team ' + team };
})));
app.post('/api/admin/contests/:id/winner', ...A, wrap(tx(async req => {
  const c = await getContest(req.params.id); if (c.st !== 'live') bad('Contest live nahi hai');
  if (req.body.team !== 'A' && req.body.team !== 'B') bad('Team chuno');
  return { msg: await finish(c, req.body.team) };
})));
app.post('/api/admin/contests/:id/cancel', ...A, wrap(tx(async req => {
  const c = await getContest(req.params.id); if (c.st !== 'open' && c.st !== 'live') bad('Ye contest cancel nahi ho sakta');
  for (const j of (await db.prepare('SELECT user_id FROM joins WHERE contest_id=?').all(c.id))) { await credit(j.user_id, c.fee); await addTx(j.user_id, 'Refund - contest cancelled', c.fee); }
  (await db.prepare("UPDATE contests SET st='cancelled' WHERE id=?").run(c.id));
  return { msg: 'Contest cancel, fees refund' };
})));

/* ---------- admin: money ---------- */
app.post('/api/admin/deposits/:id/:act', ...A, wrap(tx(async req => {
  const d = (await db.prepare('SELECT * FROM deposits WHERE id=?').get(req.params.id));
  if (!d) bad('Request nahi mili', 404); if (d.st !== 'pending') bad('Ye request pehle hi process ho chuki hai', 409);
  if (req.params.act === 'approve') { await credit(d.user_id, d.amount); await addTx(d.user_id, 'Deposit approved', d.amount); (await db.prepare("UPDATE deposits SET st='approved',done=? WHERE id=?").run(Date.now(), d.id)); }
  else if (req.params.act === 'reject') (await db.prepare("UPDATE deposits SET st='rejected',done=? WHERE id=?").run(Date.now(), d.id));
  else bad('Galat action');
})));
app.post('/api/admin/withdrawals/:id/:act', ...A, wrap(tx(async req => {
  const w = (await db.prepare('SELECT * FROM withdrawals WHERE id=?').get(req.params.id));
  if (!w) bad('Request nahi mili', 404); if (w.st !== 'pending') bad('Ye request pehle hi process ho chuki hai', 409);
  if (req.params.act === 'approve') {
    const ch = (await db.prepare('SELECT id FROM pms WHERE id=?').get(Number(req.body.channel) || 0)); if (!ch) bad('Payment channel chuno (kahan se pay kiya)');
    (await db.prepare("UPDATE withdrawals SET st='approved',utr=?,channel=?,done=? WHERE id=?").run(str(req.body.utr, 40, 'Payment UTR'), ch.id, Date.now(), w.id));
  }
  else if (req.params.act === 'reject') { await credit(w.user_id, w.amount); await addTx(w.user_id, 'Withdrawal rejected - refund', w.amount); (await db.prepare("UPDATE withdrawals SET st='rejected',done=? WHERE id=?").run(Date.now(), w.id)); }
  else bad('Galat action');
})));
app.post('/api/admin/pms', ...A, wrap(async req => {
  const b = req.body, name = str(b.name, 60, 'Label');
  if (b.type === 'bank') {
    (await db.prepare("INSERT INTO pms(name,type,detail,holder,acc,ifsc,bank) VALUES(?,'bank','',?,?,?,?)").run(name, vName(b.holder, 'Account holder'), acctNo(b.acc), ifscF(b.ifsc), bankName(b.bank)));
  } else {
    const upi = str(b.detail, 80, 'UPI ID'); if (!UPI_RE.test(upi)) bad('UPI ID sahi format me daalo (jaise shop@upi)');
    const holder = str(b.holder, 60, 'Naam', false); if (!/^[A-Za-z0-9 .&'-]{0,60}$/.test(holder)) bad('Naam me sirf letters aur numbers rakho');
    (await db.prepare("INSERT INTO pms(name,type,detail,holder) VALUES(?,'upi',?,?)").run(name, upi, holder));
  }
  return { msg: 'Payment method add ho gaya' };
}));
app.post('/api/admin/pms/:id/toggle', ...A, wrap(async req => { (await db.prepare('UPDATE pms SET active=1-active WHERE id=?').run(req.params.id)); }));
app.delete('/api/admin/pms/:id', ...A, wrap(async req => { (await db.prepare('DELETE FROM pms WHERE id=?').run(req.params.id)); }));

/* ---------- admin: banners / popups / offers ---------- */
const KINDS = {
  banners: b => ['INSERT INTO banners(t,d,th,link,img) VALUES(?,?,?,?,?)', [str(b.t, 80, 'Title'), str(b.d, 200, 'Text', false), ['Orange', 'Purple', 'Blue', 'Green', 'Red'].includes(b.th) ? b.th : 'Orange', link(b.link), image(b.img)]],
  popups: b => ['INSERT INTO popups(t,m,b,link,fq,img) VALUES(?,?,?,?,?,?)', [str(b.t, 80, 'Title'), str(b.m, 400, 'Message'), str(b.b, 30, 'Button', false), link(b.link), b.fq === 'once' ? 'once' : 'session', image(b.img)]],
  offers: b => ['INSERT INTO offers(t,d,code,bonus,exp,img) VALUES(?,?,?,?,?,?)', [str(b.t, 80, 'Title'), str(b.d, 300, 'Details', false), str(b.code, 30, 'Code').toUpperCase(), int(b.bonus || 0, 0, 100000, 'Bonus'), /^\d{4}-\d{2}-\d{2}$/.test(b.exp || '') ? b.exp : '', image(b.img)]]
};
const kind = req => KINDS[req.params.kind] ? req.params.kind : bad('Galat type', 404);
app.post('/api/admin/promo/:kind', ...A, wrap(async req => { const [sql, p] = KINDS[kind(req)](req.body); (await db.prepare(sql).run(...p)); return { msg: 'Add ho gaya' }; }));
app.post('/api/admin/promo/:kind/:id/toggle', ...A, wrap(async req => { (await db.prepare(`UPDATE ${kind(req)} SET active=1-active WHERE id=?`).run(req.params.id)); }));
app.delete('/api/admin/promo/:kind/:id', ...A, wrap(async req => { (await db.prepare(`DELETE FROM ${kind(req)} WHERE id=?`).run(req.params.id)); }));

app.post('/api/admin/users/:id/block', ...A, wrap(async req => { (await db.prepare("UPDATE users SET blocked=? WHERE id=? AND role='user'").run(req.body.blocked ? 1 : 0, req.params.id)); return { msg: req.body.blocked ? 'User block ho gaya' : 'User unblock ho gaya' }; }));
app.post('/api/admin/contests/:id/undo', ...A, wrap(tx(async req => {
  const c = await getContest(req.params.id), rw = JSON.parse(c.rw);
  if (c.st !== 'live') bad('Sirf live contest me undo ho sakta hai'); if (!rw.length) bad('Koi round record nahi hai');
  const last = rw.pop();
  (await db.prepare('UPDATE contests SET rw=?,cur=? WHERE id=?').run(JSON.stringify(rw), rw.length + 1, c.id));
  return { msg: 'Round ' + (rw.length + 1) + ' (Team ' + last + ') ka result hata diya' };
})));

/* ---------- customer support tickets ---------- */
const TCAT = ['Deposit pending', 'Withdrawal nahi mila', 'Match / Result', 'Other'];
const ago = ts => { const m = Math.round((Date.now() - ts) / 60000); return m < 60 ? m + ' minute' : m < 1440 ? Math.round(m / 60) + ' ghante' : Math.round(m / 1440) + ' din'; };
async function botNote(cat, uid) {
  const head = 'Aapki request admin ko mil gayi hai. ';
  if (cat === 'Deposit pending') {
    const d = (await db.prepare('SELECT amount,utr,st,ts FROM deposits WHERE user_id=? ORDER BY id DESC LIMIT 3').all(uid));
    return head + 'Bot ne aapke last deposits check kiye: ' + (d.length ? d.map(x => x.amount + ' coins, UTR ' + x.utr + ', ' + x.st + ' (' + ago(x.ts) + ' pehle)').join(' | ') : 'koi deposit request nahi mili') + '.';
  }
  if (cat === 'Withdrawal nahi mila') {
    const w = (await db.prepare('SELECT amount,st,utr,ts FROM withdrawals WHERE user_id=? ORDER BY id DESC LIMIT 3').all(uid));
    return head + 'Bot ne aapke last withdrawals check kiye: ' + (w.length ? w.map(x => x.amount + ' coins, ' + x.st + (x.utr ? ', UTR ' + x.utr : '') + ' (' + ago(x.ts) + ' pehle)').join(' | ') : 'koi withdrawal request nahi mili') + '.';
  }
  if (cat === 'Match / Result') {
    const m = (await db.prepare('SELECT c.game,c.mode,c.st,j.team FROM joins j JOIN contests c ON c.id=j.contest_id WHERE j.user_id=? ORDER BY j.id DESC LIMIT 3').all(uid));
    return head + 'Bot ne aapke last matches check kiye: ' + (m.length ? m.map(x => x.game + ' ' + x.mode + ' Team ' + x.team + ' (' + x.st + ')').join(' | ') : 'koi match nahi mila') + '.';
  }
  return head + 'Jaldi hi reply aayega.';
}
const myTicket = async req => { const t = (await db.prepare('SELECT * FROM tickets WHERE id=?').get(req.params.id)); return t || bad('Ticket nahi mila', 404); };
const addMsg = async (tid, sender, text, ts = Date.now()) => (await db.prepare('INSERT INTO ticket_msgs(ticket_id,sender,text,ts) VALUES(?,?,?,?)').run(tid, sender, text, ts));
app.post('/api/tickets', auth, wrap(tx(async req => {
  const cat = TCAT.includes(req.body.cat) ? req.body.cat : bad('Issue ka type chuno');
  const text = str(req.body.message, 1000, 'Message');
  if ((await db.prepare("SELECT COUNT(*) n FROM tickets WHERE user_id=? AND status!='closed'").get(req.user.id)).n >= 5) bad('Aapke 5 ticket pehle se khule hain. Unke band hone ke baad naya banao.');
  const now = Date.now();
  const id = (await db.prepare("INSERT INTO tickets(user_id,category,status,created,updated,user_unread) VALUES(?,?,'open',?,?,0)").run(req.user.id, cat, now, now)).lastInsertRowid;
  await addMsg(id, 'user', text, now); await addMsg(id, 'bot', await botNote(cat, req.user.id), now + 1);
  return { msg: 'Aapki request admin ko bhej di gayi (Ticket #' + id + ')' };
})));
app.post('/api/tickets/read-all', auth, wrap(async req => { (await db.prepare('UPDATE tickets SET user_unread=0 WHERE user_id=?').run(req.user.id)); }));
app.post('/api/tickets/:id/reply', auth, wrap(tx(async req => {
  const t = await myTicket(req); if (t.user_id !== req.user.id) bad('Ticket nahi mila', 404);
  if (t.status === 'closed') bad('Ye ticket band hai, naya ticket banao');
  const text = str(req.body.text, 1000, 'Message');
  if ((await db.prepare('SELECT COUNT(*) n FROM ticket_msgs WHERE ticket_id=?').get(t.id)).n >= 100) bad('Is ticket me bahut messages ho gaye, naya ticket banao');
  await addMsg(t.id, 'user', text);
  (await db.prepare("UPDATE tickets SET status='open',updated=? WHERE id=?").run(Date.now(), t.id));
  return { msg: 'Message bhej diya' };
})));
app.post('/api/admin/tickets/:id/reply', ...A, wrap(tx(async req => {
  const t = await myTicket(req); if (t.status === 'closed') bad('Ye ticket band hai');
  await addMsg(t.id, 'admin', str(req.body.text, 1000, 'Reply'));
  (await db.prepare("UPDATE tickets SET status='answered',user_unread=1,updated=? WHERE id=?").run(Date.now(), t.id));
  return { msg: 'Reply bhej diya' };
})));
app.post('/api/admin/tickets/:id/close', ...A, wrap(async req => {
  const t = await myTicket(req);
  (await db.prepare("UPDATE tickets SET status='closed',user_unread=1,updated=? WHERE id=?").run(Date.now(), t.id));
  return { msg: 'Ticket band ho gaya' };
}));

app.post('/api/admin/faq', ...A, wrap(async req => { (await db.prepare('INSERT INTO faq(q,kw,a) VALUES(?,?,?)').run(str(req.body.q, 150, 'Sawal'), str(req.body.kw, 300, 'Keywords'), str(req.body.a, 800, 'Jawab'))); return { msg: 'Bot ka jawab add ho gaya' }; }));
app.post('/api/admin/faq/:id/toggle', ...A, wrap(async req => { (await db.prepare('UPDATE faq SET active=1-active WHERE id=?').run(req.params.id)); }));
app.delete('/api/admin/faq/:id', ...A, wrap(async req => { (await db.prepare('DELETE FROM faq WHERE id=?').run(req.params.id)); }));

/* ---------- user ko sirf app me chalana (optional: APP_ONLY=1) ---------- */
const APP_ONLY = process.env.APP_ONLY === '1';
const APK_URL = /^(\/[\w.-]+|https:\/\/\S+)$/.test(process.env.APK_URL || '') ? process.env.APK_URL : '/GameArena.apk';
const escH = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hasApk = require('fs').existsSync(path.join(__dirname, 'public', 'GameArena.apk')) || /^https:/.test(APK_URL);
app.use((req, res, next) => {
  if (APP_ONLY && !onAdminHost(req) && req.method === 'GET' && (req.path === '/' || req.path === '/index.html') && !/GameArenaApp/.test(req.headers['user-agent'] || '')) {
    return res.type('html').send('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GameArena App</title><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09061a;color:#f1ecff;font-family:system-ui,sans-serif;text-align:center;padding:20px"><div><h1 style="margin:0 0 8px">GameArena</h1><p style="color:#9b92c4">Ye platform sirf hamari Android app me chalta hai.</p>' +
      (hasApk ? '<a href="' + escH(APK_URL) + '" style="display:inline-block;padding:12px 22px;border-radius:10px;background:linear-gradient(135deg,#ffb02e,#ff6a1f);color:#1a0b00;font-weight:700;text-decoration:none">App download karo</a><p style="color:#9b92c4;font-size:13px;margin-top:14px">Install karte time "Unknown source" ki permission allow karni pad sakti hai.</p>' : '<p>App jald hi available hogi.</p>') + '</div>');
  }
  next();
});

/* ---------- static frontend ---------- */
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
initDb().then(() => app.listen(PORT, () => console.log('GameArena chal raha hai: http://localhost:' + PORT + ' (database: ' + (process.env.DATABASE_URL ? 'Turso/libSQL' : 'local file ' + DB_FILE) + ')'))).catch(e => { console.error('Database start nahi hua:', e.message); process.exit(1); });
