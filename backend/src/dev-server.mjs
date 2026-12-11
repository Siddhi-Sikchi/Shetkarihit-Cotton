import http from 'node:http';
import crypto from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { answerPrice, isPriceQuestion } from './price-advisor.mjs';
import { listMaharashtraLocations } from './locations.mjs';
import { isCottonCrop, parseExpense } from './expense-ledger.mjs';
import { askGemini } from './gemini-advisor.mjs';
import { forecastCottonMarket, listCottonMarketPrices, refreshCottonMarket } from './cotton-market.mjs';
import { createJwt, readJwt, sessionCookie } from './jwt.mjs';

// Local-only test data. This server never connects to Supabase and is never
// selected by npm start. It makes the fixed-OTP onboarding flow runnable
// before a DATABASE_URL and SMS provider are configured.
if (process.env.NODE_ENV === 'production') throw new Error('Local test server is disabled in production');
const file = process.env.DEV_DATA_FILE === ':memory:' ? null : process.env.DEV_DATA_FILE ? resolve(process.env.DEV_DATA_FILE) : fileURLToPath(new URL('../.local-dev-data.json', import.meta.url));
let accounts = {};
let jwtSecret = crypto.randomBytes(32).toString('hex');
if (file) { try { const data = JSON.parse(readFileSync(file, 'utf8')); accounts = data.accounts || {}; jwtSecret = data.jwtSecret || jwtSecret; } catch { /* First run. */ } }
const save = () => { if (file) writeFileSync(file, JSON.stringify({ accounts, jwtSecret }, null, 2)); };
save();
const challenges = new Map();
const mobilePattern = /^\+91[6-9]\d{9}$/;
const allowedOrigin = /^http:\/\/(?:localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}):(?:5173|5174)$/;
const fail = (status, message) => Object.assign(new Error(message), { status });
const reply = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
const trim = (value, max = 120) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const hashPassword = password => { const salt = crypto.randomBytes(16).toString('hex'); return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`; };

async function body(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 32768) throw fail(413, 'Request too large'); }
  try { return JSON.parse(raw || '{}'); } catch { throw fail(400, 'Invalid JSON'); }
}
function session(req) {
  const claims = readJwt(sessionCookie(req), jwtSecret);
  const account = claims && accounts[claims.mobile];
  if (!account || account.id !== claims.sub || (account.sessionVersion || 0) !== claims.version) throw fail(401, 'Please sign in');
  return { claims, account };
}
function issue(res, mobile) {
  const account = accounts[mobile];
  const token = createJwt(account.id, jwtSecret, { mobile, version: account.sessionVersion || 0 });
  res.setHeader('Set-Cookie', `sh_session=${token}; HttpOnly; SameSite=Lax; Path=/api; Max-Age=2592000`);
}
async function handle(req, res) {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/api/health' && req.method === 'GET') return reply(res, 200, { ok: true, mode: 'local-development' });
  if (path === '/api/otp/start' && req.method === 'POST') {
    const { mobile, mode } = await body(req);
    if (!mobilePattern.test(mobile) || !['register', 'signin'].includes(mode)) throw fail(400, 'Enter a valid mobile number and mode');
    if (mode === 'register' && accounts[mobile]) throw fail(409, 'This number already has an account. Please sign in.');
    if (mode === 'signin' && !accounts[mobile]) throw fail(404, 'No account found. Choose new registration.');
    const previous = challenges.get(mobile);
    if (previous && previous.nextSend > Date.now()) throw fail(429, 'Wait before requesting another code');
    challenges.set(mobile, { mode, expires: Date.now() + 300000, nextSend: Date.now() + 60000, attempts: 0 });
    return reply(res, 200, { sent: false, developmentOtp: true });
  }
  if (path === '/api/otp/verify' && req.method === 'POST') {
    const { mobile, code } = await body(req);
    const challenge = challenges.get(mobile);
    if (!challenge || challenge.expires < Date.now() || challenge.attempts >= 5) throw fail(400, 'Code expired or too many attempts');
    challenge.attempts++;
    if (code !== '123456') throw fail(400, 'Incorrect code');
    challenges.delete(mobile);
    if (challenge.mode === 'register') {
      if (accounts[mobile]) throw fail(409, 'This number already has an account. Please sign in.');
      accounts[mobile] = { id: crypto.randomUUID(), mobile, email: null, passwordHash: null, profile: null, farm: null, plots: [] };
      save();
    } else if (!accounts[mobile]) throw fail(404, 'No account found. Choose new registration.');
    issue(res, mobile);
    return reply(res, 200, { verified: true });
  }
  if (path === '/api/login' && req.method === 'POST') {
    const { mobile, password } = await body(req);
    const record = accounts[mobile];
    if (!record?.passwordHash || typeof password !== 'string') throw fail(401, 'Invalid mobile or password');
    const [salt, expected] = record.passwordHash.split(':');
    const actual = crypto.scryptSync(password, salt, 64);
    if (!crypto.timingSafeEqual(actual, Buffer.from(expected, 'hex'))) throw fail(401, 'Invalid mobile or password');
    issue(res, mobile);
    return reply(res, 200, { signedIn: true });
  }
  if (path === '/api/logout' && req.method === 'POST') {
    try { const { account } = session(req); account.sessionVersion = (account.sessionVersion || 0) + 1; save(); } catch { /* Already signed out. */ }
    res.setHeader('Set-Cookie', 'sh_session=; HttpOnly; SameSite=Lax; Path=/api; Max-Age=0');
    return reply(res, 200, { signedOut: true });
  }
  const { account } = session(req);
  if (path === '/api/market/prices' && req.method === 'GET') {
    await refreshCottonMarket();
    return reply(res, 200, listCottonMarketPrices());
  }
  if (path === '/api/market/forecast' && req.method === 'GET') {
    const params = new URL(req.url, 'http://localhost').searchParams;
    const selection = { district: params.get('district'), market: params.get('market'), variety: params.get('variety') };
    if (Object.values(selection).some(value => !value || value.length > 100)) throw fail(400, 'Choose a valid district, market, and variety.');
    await refreshCottonMarket();
    try { return reply(res, 200, forecastCottonMarket(selection)); }
    catch (error) { throw fail(422, error.message || 'Forecast unavailable for this market.'); }
  }
  if (path === '/api/advisor' && req.method === 'DELETE') {
    const chatId = new URL(req.url, 'http://localhost').searchParams.get('chatId');
    if (!chatId || !/^(legacy|[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/i.test(chatId)) throw fail(400, 'Invalid chat');
    const previous = account.advisorMessages || [];
    account.advisorMessages = previous.filter(message => (message.chatId || 'legacy') !== chatId);
    if (account.advisorMessages.length === previous.length) throw fail(404, 'Chat not found');
    save();
    return reply(res, 200, { deleted: true });
  }
  if (path === '/api/advisor' && req.method === 'GET') {
    const used = (account.advisorUsage || []).filter(time => time > Date.now() - 3600000);
    const all = account.advisorMessages || [];
    const chats = [...new Set(all.map(message => message.chatId || 'legacy'))].map(id => {
      const messages = all.filter(message => (message.chatId || 'legacy') === id);
      return { id, title: messages.find(message => message.role === 'user')?.text || 'मागील गप्पा', updated_at: messages.at(-1)?.created_at };
    }).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))).slice(0, 50);
    const requested = new URL(req.url, 'http://localhost').searchParams.get('chatId');
    const chatId = requested === 'new' ? null : requested || chats[0]?.id || null;
    if (chatId && !chats.some(chat => chat.id === chatId)) throw fail(404, 'Chat not found');
    return reply(res, 200, { chats, chatId, messages: chatId ? all.filter(message => (message.chatId || 'legacy') === chatId).slice(-100) : [], remaining: Math.max(0, 10 - used.length), limit: 10, geminiAvailable: Boolean(process.env.GEMINI_API_KEY) });
  }
  if (path === '/api/advisor' && req.method === 'POST') {
    const { question, category, chatId: requestedChatId } = await body(req);
    if (typeof question !== 'string' || !question.trim() || question.trim().length > 1200) throw fail(400, 'Enter a question of up to 1200 characters.');
    if (category !== undefined && !['price', 'other'].includes(category)) throw fail(400, 'Select a question type.');
    const kind = category || (isPriceQuestion(question) ? 'price' : 'other');
    const all = account.advisorMessages || [];
    if (requestedChatId && !all.some(message => (message.chatId || 'legacy') === requestedChatId)) throw fail(404, 'Chat not found');
    const chatId = requestedChatId || crypto.randomUUID();
    account.advisorUsage = (account.advisorUsage || []).filter(time => time > Date.now() - 3600000);
    if (kind === 'other' && account.advisorUsage.length >= 10) throw fail(429, 'You have used 10 other-information questions in the last hour. Please try later.');
    const reservation = kind === 'other' ? Date.now() + Math.random() : null;
    if (reservation !== null) { account.advisorUsage.push(reservation); save(); }
    try {
      const history = all.filter(message => (message.chatId || 'legacy') === chatId).slice(-6);
      const answer = kind === 'price' ? answerPrice(question, account.profile?.district, history) : await askGemini({ question: question.trim(), history, profile: account.profile || {} });
      account.advisorMessages ||= [];
      account.advisorMessages.push({ chatId, role: 'user', text: question.trim(), source: 'farmer', created_at: new Date().toISOString() });
      account.advisorMessages.push({ chatId, role: 'model', text: answer.text, source: answer.source, created_at: new Date().toISOString() });
      save();
      return reply(res, 200, { answer, chatId, remaining: 10 - account.advisorUsage.length, limit: 10 });
    } catch (error) { if (reservation !== null) { account.advisorUsage = account.advisorUsage.filter(time => time !== reservation); save(); } throw error; }
  }
  if (path === '/api/me' && req.method === 'GET') return reply(res, 200, { user: { id: account.id, mobile: account.mobile, email: account.email }, profile: account.profile, farm: account.farm, plots: account.plots, expenses: (account.expenses || []).filter(expense => isCottonCrop(expense.crop_name)) });
  if (path === '/api/expenses' && req.method === 'POST') {
    const data = await body(req);
    const expense = parseExpense(data);
    const plot = account.plots.find(item => item.id === data.plotId);
    if (!plot || !isCottonCrop(plot.crop_name)) throw fail(400, 'Select an active cotton plot');
    const saved = { id: crypto.randomUUID(), ...expense, plot_id: plot.id, plot_name: plot.plot_name, crop_name: plot.crop_name };
    account.expenses ||= [];
    account.expenses.unshift(saved);
    save();
    return reply(res, 200, { id: saved.id });
  }
  if (path.startsWith('/api/expenses/') && req.method === 'PUT') {
    const id = path.slice('/api/expenses/'.length);
    const saved = (account.expenses || []).find(item => item.id === id);
    if (!saved) throw fail(404, 'Expense not found');
    Object.assign(saved, parseExpense(await body(req)));
    save();
    return reply(res, 200, { saved: true });
  }
  if (path === '/api/locations' && req.method === 'GET') {
    const params = new URL(req.url, 'http://localhost').searchParams;
    const level = params.get('level');
    const parent = params.get('parent');
    if (!['DISTRICT', 'SUBDISTRICT', 'VILLAGE'].includes(level) || (level !== 'DISTRICT' && !/^\d+$/.test(parent || ''))) throw fail(400, 'Invalid location');
    return reply(res, 200, listMaharashtraLocations(level, Number(parent)));
  }
  if (path === '/api/profile' && req.method === 'PUT') {
    const data = await body(req);
    const name = trim(data.name, 100);
    const district = trim(data.district), taluka = trim(data.taluka), village = trim(data.village);
    if (!name || !district || !taluka || !village) throw fail(400, 'Name and location are required');
    const password = typeof data.password === 'string' ? data.password : '';
    if ((!account.passwordHash && !password) || (password && (password.length < 8 || password.length > 128))) throw fail(400, 'Password must be 8–128 characters');
    const email = trim(data.email, 254) || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400, 'Invalid email');
    account.email = email;
    if (password) account.passwordHash = hashPassword(password);
    account.profile = { id: account.id, full_name: name, village, taluka, district, state: 'Maharashtra', preferred_language: data.language === 'en' ? 'en' : 'mr' };
    save();
    return reply(res, 200, { saved: true });
  }
  if (path === '/api/farm' && req.method === 'PUT') {
    const data = await body(req);
    const area = Number(data.area);
    const plots = Array.isArray(data.plots) ? data.plots : [];
    if (!account.profile) throw fail(400, 'Complete your profile first');
    if (account.farm) throw fail(409, 'Farm already exists');
    if (!trim(data.name) || !Number.isFinite(area) || area <= 0 || !plots.length || plots.length > 20) throw fail(400, 'Complete farm and plot details');
    if (plots.some(p => !trim(p.name) || !trim(p.crop) || !Number.isFinite(Number(p.area)) || Number(p.area) <= 0) || plots.reduce((n, p) => n + Number(p.area), 0) > area + .001) throw fail(400, 'Plot areas must fit within the farm');
    account.farm = { farm_name: trim(data.name), total_area_acres: area, primary_water_source: trim(data.water), irrigation_type: trim(data.irrigation), soil_type: trim(data.soil) };
    account.plots = plots.map((p, i) => ({ id: crypto.randomUUID(), plot_number: i + 1, plot_name: trim(p.name), area_acres: Number(p.area), crop_name: trim(p.crop), variety: trim(p.variety) || null, soil_type: trim(p.soil) }));
    save();
    return reply(res, 200, { saved: true });
  }
  if (path === '/api/farm' && req.method === 'PATCH') {
    const data = await body(req);
    const area = Number(data.area);
    const plots = Array.isArray(data.plots) ? data.plots : [];
    if (!account.farm) throw fail(404, 'Farm not found');
    if (!trim(data.name) || !Number.isFinite(area) || area <= 0 || plots.length < account.plots.length || plots.length > 20) throw fail(400, 'Edit the existing farm and plots');
    if (plots.some(p => !trim(p.name) || !trim(p.crop) || !Number.isFinite(Number(p.area)) || Number(p.area) <= 0) || plots.reduce((n, p) => n + Number(p.area), 0) > area + .001) throw fail(400, 'Plot areas must fit within the farm');
    if (plots.some((plot, index) => index < account.plots.length ? plot.id && plot.id !== account.plots[index].id : plot.id)) throw fail(400, 'Invalid plot order');
    account.farm = { ...account.farm, farm_name: trim(data.name), total_area_acres: area, primary_water_source: trim(data.water), irrigation_type: trim(data.irrigation), soil_type: trim(data.soil) };
    const savedCount = account.plots.length;
    account.plots = plots.map((plot, i) => ({ ...(i < savedCount ? account.plots[i] : { id: crypto.randomUUID(), plot_number: i + 1 }), plot_name: trim(plot.name), area_acres: Number(plot.area), crop_name: trim(plot.crop), variety: trim(plot.variety) || null, soil_type: trim(plot.soil) }));
    for (const expense of account.expenses || []) expense.plot_name = account.plots.find(plot => plot.id === expense.plot_id)?.plot_name || expense.plot_name;
    save();
    return reply(res, 200, { saved: true });
  }
  throw fail(404, 'Not found');
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.headers.origin && !allowedOrigin.test(req.headers.origin)) throw fail(403, 'Origin denied');
    if (req.method !== 'GET' && !req.headers.origin) throw fail(403, 'Origin required');
    await handle(req, res);
  } catch (error) {
    if (!error.status) console.error(error);
    reply(res, error.status || 500, { error: error.status ? error.message : 'Local API error' });
  }
});
export { server };
server.listen(Number(process.env.PORT || 3001), '127.0.0.1', () => console.log(`Local development API listening on 127.0.0.1:${server.address().port}; OTP is 123456; data is ${file ? 'stored in backend/.local-dev-data.json' : 'in memory'}`));
