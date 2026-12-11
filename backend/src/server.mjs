import http from 'node:http';
import crypto from 'node:crypto';
import { Pool } from 'pg';
import { answerPrice, isPriceQuestion } from './price-advisor.mjs';
import { forecastCottonMarket, listCottonMarketPrices, refreshCottonMarket } from './cotton-market.mjs';
import { listMaharashtraLocations } from './locations.mjs';
import { isCottonCrop, parseExpense } from './expense-ledger.mjs';
import { askGemini } from './gemini-advisor.mjs';
import { createJwt, readJwt, sessionCookie } from './jwt.mjs';

const { DATABASE_URL, OTP_PEPPER, SMS_WEBHOOK_URL, SMS_WEBHOOK_TOKEN, DEV_FIXED_OTP, FRONTEND_ORIGIN = 'http://localhost:5173' } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL is required');
if (!OTP_PEPPER || OTP_PEPPER.length < 32 || OTP_PEPPER.includes('replace-with')) throw new Error('OTP_PEPPER must be a unique secret of at least 32 characters');
if (process.env.JWT_SECRET && process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
const jwtSecret = process.env.JWT_SECRET || crypto.createHmac('sha256', OTP_PEPPER).update('shetkarihit-jwt-v1').digest('hex');
const localDevelopmentOrigin = /^http:\/\/(?:localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}):\d+$/;
if (DEV_FIXED_OTP && (DEV_FIXED_OTP !== '123456' || process.env.NODE_ENV === 'production' || !localDevelopmentOrigin.test(FRONTEND_ORIGIN))) {
  throw new Error('DEV_FIXED_OTP=123456 is allowed only with a local or private-LAN frontend in development');
}
const fixedOtp = DEV_FIXED_OTP === '123456';
const db = new Pool({ connectionString: DATABASE_URL, ssl: DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: true } });
const secure = process.env.COOKIE_SECURE !== 'false';
const mobilePattern = /^\+91[6-9]\d{9}$/;
const rate = new Map();
function throttle(key, limit, windowMs) {
  const now = Date.now();
  const entry = rate.get(key);
  if (!entry || entry.until < now) { rate.set(key, { count: 1, until: now + windowMs }); return; }
  if (++entry.count > limit) throw fail(429, 'Too many attempts. Try again later');
}
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const otpHash = (mobile, code) => crypto.createHmac('sha256', OTP_PEPPER).update(`${mobile}:${code}`).digest('hex');
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
const fail = (status, message) => Object.assign(new Error(message), { status });
const text = (value, max = 120) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const cookie = (res, token, age) => res.setHeader('Set-Cookie', `sh_session=${token}; HttpOnly; SameSite=Lax; Path=/api; Max-Age=${age}${secure ? '; Secure' : ''}`);

async function body(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 32768) throw fail(413, 'Request too large'); }
  try { return JSON.parse(raw || '{}'); } catch { throw fail(400, 'Invalid JSON'); }
}
async function account(req) {
  const claims = readJwt(sessionCookie(req), jwtSecret);
  if (!claims) throw fail(401, 'Please sign in');
  const { rows } = await db.query(`select a.id, a.mobile, a.email from public.app_sessions s join public.app_accounts a on a.id=s.account_id where s.token_hash=$1 and s.account_id=$2 and s.expires_at>now()`, [hash(claims.jti), claims.sub]);
  if (!rows[0]) throw fail(401, 'Session expired');
  return rows[0];
}
async function issueSession(res, id) {
  const token = createJwt(id, jwtSecret);
  const claims = readJwt(token, jwtSecret);
  await db.query(`insert into public.app_sessions(token_hash,account_id,expires_at) values($1,$2,to_timestamp($3))`, [hash(claims.jti), id, claims.exp]);
  cookie(res, token, 30 * 86400);
}
async function sendOtp(payload) {
  if (!SMS_WEBHOOK_URL) throw fail(503, 'SMS delivery is not configured');
  const response = await fetch(SMS_WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${SMS_WEBHOOK_TOKEN}` } : {}) }, body: JSON.stringify(payload), signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw fail(502, 'SMS delivery failed');
}
async function advisorRemaining(accountId) {
  const result = await db.query("select count(*)::int as used from public.advisor_prompts where account_id=$1 and created_at>now()-interval '1 hour'", [accountId]);
  return Math.max(0, 10 - result.rows[0].used);
}
async function reserveAdvisorPrompt(accountId) {
  const client = await db.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock(hashtext($1))', [accountId]);
    await client.query("delete from public.advisor_prompts where account_id=$1 and created_at<=now()-interval '1 hour'", [accountId]);
    const count = await client.query("select count(*)::int as used from public.advisor_prompts where account_id=$1 and created_at>now()-interval '1 hour'", [accountId]);
    if (count.rows[0].used >= 10) throw fail(429, 'You have used 10 advisor prompts in the last hour. Please try later.');
    const reserved = await client.query('insert into public.advisor_prompts(account_id) values($1) returning id', [accountId]);
    await client.query('commit');
    return reserved.rows[0].id;
  } catch (error) { await client.query('rollback').catch(() => {}); throw error; }
  finally { client.release(); }
}
async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/health' && req.method === 'GET') return json(res, 200, { ok: true });
  if (url.pathname === '/api/otp/start' && req.method === 'POST') {
    const { mobile, mode } = await body(req);
    if (!mobilePattern.test(mobile)) throw fail(400, 'Enter a valid Indian mobile number');
    if (!['register', 'signin'].includes(mode)) throw fail(400, 'Invalid verification mode');
    throttle(`otp:${mobile}`, 12, 60 * 60 * 1000);
    const useFixedCode = fixedOtp;
    if (useFixedCode) {
      const [accountMatch, profileMatch] = await Promise.all([
        db.query('select id from public.app_accounts where mobile=$1 limit 1', [mobile]),
        db.query('select id from public.profiles where mobile=$1 limit 1', [mobile]),
      ]);
      const exists = Boolean(accountMatch.rowCount || profileMatch.rowCount);
      if (mode === 'register' && exists) throw fail(409, 'This number already has an account. Please sign in.');
      if (mode === 'signin' && !exists) throw fail(404, 'No account found for this mobile number. Choose new registration.');
    } else if (!SMS_WEBHOOK_URL) throw fail(503, 'SMS delivery is not configured');
    const code = useFixedCode ? '123456' : String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const result = await db.query(`insert into public.app_otp_challenges(mobile,code_hash,purpose,expires_at,next_send_at,attempts)
      values($1,$2,$3,now()+interval '5 minutes',now()+interval '60 seconds',0)
      on conflict(mobile) do update set code_hash=excluded.code_hash,purpose=excluded.purpose,expires_at=excluded.expires_at,next_send_at=excluded.next_send_at,attempts=0
      where app_otp_challenges.next_send_at<=now() returning mobile`, [mobile, otpHash(mobile, code), mode]);
    if (!result.rowCount) throw fail(429, 'Wait before requesting another code');
    if (!useFixedCode) {
      try { await sendOtp({ mobile, message: `ShetkariHit verification code: ${code}. It expires in 5 minutes.` }); }
      catch (error) { await db.query('delete from public.app_otp_challenges where mobile=$1', [mobile]); throw error; }
    }
    return json(res, 200, { sent: !useFixedCode, developmentOtp: useFixedCode });
  }
  if (url.pathname === '/api/otp/verify' && req.method === 'POST') {
    const { mobile, code } = await body(req);
    if (!mobilePattern.test(mobile) || !/^\d{6}$/.test(code || '')) throw fail(400, 'Invalid code');
    throttle(`verify:${mobile}`, 30, 60 * 60 * 1000);
    const client = await db.connect();
    try {
      await client.query('begin');
      const challenge = await client.query('select * from public.app_otp_challenges where mobile=$1 for update', [mobile]);
      const row = challenge.rows[0];
      if (!row || new Date(row.expires_at) <= new Date() || row.attempts >= 5) throw fail(400, 'Code expired or too many attempts');
      if (!crypto.timingSafeEqual(Buffer.from(row.code_hash, 'hex'), Buffer.from(otpHash(mobile, code), 'hex'))) {
        await client.query('update public.app_otp_challenges set attempts=attempts+1 where mobile=$1', [mobile]);
        await client.query('commit');
        throw fail(400, 'Incorrect code');
      }
      const existing = await client.query('select id from public.app_accounts where mobile=$1', [mobile]);
      let id = existing.rows[0]?.id;
      if (fixedOtp && row.purpose === 'register' && id) throw fail(409, 'This number already has an account. Please sign in.');
      if (!id) {
        // An OTP proves control of the mobile recorded on an old Supabase
        // profile. Reuse it only when the match is unambiguous, preserving
        // that farmer's existing farm and plots.
        const legacy = await client.query('select id from public.profiles where mobile=$1 limit 2', [mobile]);
        if (legacy.rowCount > 1) throw fail(409, 'More than one profile uses this mobile number. Contact support.');
        id = legacy.rows[0]?.id;
        if (fixedOtp && row.purpose === 'register' && id) throw fail(409, 'This number already has an account. Please sign in.');
        if (!id && row.purpose === 'signin') throw fail(404, 'No account found for this mobile number. Choose new registration.');
        if (id) {
          await client.query('insert into public.app_accounts(id,mobile) values($1,$2)', [id, mobile]);
        } else {
          const created = await client.query('insert into public.app_accounts(mobile) values($1) returning id', [mobile]);
          id = created.rows[0].id;
          await client.query('insert into public.profiles(id,mobile,preferred_language) values($1,$2,$3)', [id, mobile, 'mr']);
        }
      }
      await client.query('delete from public.app_otp_challenges where mobile=$1', [mobile]);
      await client.query('commit');
      await issueSession(res, id);
      return json(res, 200, { verified: true });
    } catch (error) { await client.query('rollback').catch(() => {}); throw error; }
    finally { client.release(); }
  }
  if (url.pathname === '/api/login' && req.method === 'POST') {
    const { mobile, password } = await body(req);
    if (!mobilePattern.test(mobile)) throw fail(401, 'Invalid mobile or password');
    throttle(`login:${mobile}`, 20, 15 * 60 * 1000);
    const result = await db.query('select id,password_hash from public.app_accounts where mobile=$1', [mobile]);
    const record = result.rows[0];
    if (!record?.password_hash || typeof password !== 'string') throw fail(401, 'Invalid mobile or password');
    const [salt, expected] = record.password_hash.split(':');
    const actual = crypto.scryptSync(password, salt, 64);
    if (!crypto.timingSafeEqual(actual, Buffer.from(expected, 'hex'))) throw fail(401, 'Invalid mobile or password');
    await issueSession(res, record.id);
    return json(res, 200, { signedIn: true });
  }
  if (url.pathname === '/api/logout' && req.method === 'POST') {
    const claims = readJwt(sessionCookie(req), jwtSecret);
    if (claims) await db.query('delete from public.app_sessions where token_hash=$1', [hash(claims.jti)]);
    cookie(res, '', 0);
    return json(res, 200, { signedOut: true });
  }
  const user = await account(req);
  if (url.pathname === '/api/market/prices' && req.method === 'GET') {
    await refreshCottonMarket();
    return json(res, 200, listCottonMarketPrices());
  }
  if (url.pathname === '/api/market/forecast' && req.method === 'GET') {
    const selection = { district: url.searchParams.get('district'), market: url.searchParams.get('market'), variety: url.searchParams.get('variety') };
    if (Object.values(selection).some(value => !value || value.length > 100)) throw fail(400, 'Choose a valid district, market, and variety.');
    await refreshCottonMarket();
    try { return json(res, 200, forecastCottonMarket(selection)); }
    catch (error) { throw fail(422, error.message || 'Forecast unavailable for this market.'); }
  }
  if (url.pathname === '/api/advisor' && req.method === 'DELETE') {
    const chatId = url.searchParams.get('chatId');
    if (chatId !== 'legacy' && !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(chatId || '')) throw fail(400, 'Invalid chat');
    const deleted = chatId === 'legacy'
      ? await db.query('delete from public.advisor_messages where account_id=$1 and chat_id is null', [user.id])
      : await db.query('delete from public.advisor_messages where account_id=$1 and chat_id=$2', [user.id, chatId]);
    if (!deleted.rowCount) throw fail(404, 'Chat not found');
    return json(res, 200, { deleted: true });
  }
  if (url.pathname === '/api/advisor' && req.method === 'GET') {
    const [chatRows, remaining] = await Promise.all([
      db.query(`select coalesce(chat_id::text,'legacy') as id,
        (array_agg(text order by created_at, id) filter (where role='user'))[1] as title,
        max(created_at) as updated_at from public.advisor_messages where account_id=$1
        group by chat_id order by max(created_at) desc limit 50`, [user.id]),
      advisorRemaining(user.id),
    ]);
    const chats = chatRows.rows;
    const requested = url.searchParams.get('chatId');
    const chatId = requested === 'new' ? null : requested || chats[0]?.id || null;
    if (chatId && !chats.some(chat => chat.id === chatId)) throw fail(404, 'Chat not found');
    const messages = chatId === 'legacy'
      ? await db.query('select role,text,source,created_at from public.advisor_messages where account_id=$1 and chat_id is null order by created_at desc limit 100', [user.id])
      : chatId ? await db.query('select role,text,source,created_at from public.advisor_messages where account_id=$1 and chat_id=$2 order by created_at desc limit 100', [user.id, chatId]) : { rows: [] };
    return json(res, 200, { chats, chatId, messages: messages.rows.reverse(), remaining, limit: 10, geminiAvailable: Boolean(process.env.GEMINI_API_KEY) });
  }
  if (url.pathname === '/api/advisor' && req.method === 'POST') {
    const { question, category, chatId: requestedChatId } = await body(req);
    if (typeof question !== 'string' || !question.trim() || question.trim().length > 1200) throw fail(400, 'Enter a question of up to 1200 characters.');
    if (category !== undefined && !['price', 'other'].includes(category)) throw fail(400, 'Select a question type.');
    const kind = category || (isPriceQuestion(question) ? 'price' : 'other');
    const chatId = requestedChatId === 'legacy' ? null : requestedChatId || crypto.randomUUID();
    if (requestedChatId && requestedChatId !== 'legacy') {
      if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestedChatId)) throw fail(400, 'Invalid chat');
      const owned = await db.query('select 1 from public.advisor_messages where account_id=$1 and chat_id=$2 limit 1', [user.id, requestedChatId]);
      if (!owned.rowCount) throw fail(404, 'Chat not found');
    }
    if (requestedChatId === 'legacy') {
      const owned = await db.query('select 1 from public.advisor_messages where account_id=$1 and chat_id is null limit 1', [user.id]);
      if (!owned.rowCount) throw fail(404, 'Chat not found');
    }
    const promptId = kind === 'other' ? await reserveAdvisorPrompt(user.id) : null;
    try {
      const profile = await db.query('select district,taluka,village from public.profiles where id=$1', [user.id]);
      const context = profile.rows[0] || {};
      const past = chatId === null
        ? await db.query('select role,text from public.advisor_messages where account_id=$1 and chat_id is null order by created_at desc limit 6', [user.id])
        : await db.query('select role,text from public.advisor_messages where account_id=$1 and chat_id=$2 order by created_at desc limit 6', [user.id, chatId]);
      const history = past.rows.reverse();
      const answer = kind === 'price'
        ? (await refreshCottonMarket(), answerPrice(question, context.district, history))
        : await askGemini({ question: question.trim(), history, profile: context });
      await db.query('insert into public.advisor_messages(account_id,chat_id,role,text,source) values($1,$2,$3,$4,$5),($1,$2,$6,$7,$8)',
        [user.id, chatId, 'user', question.trim(), 'farmer', 'model', answer.text, answer.source]);
      return json(res, 200, { answer, chatId: chatId || 'legacy', remaining: await advisorRemaining(user.id), limit: 10 });
    } catch (error) { if (promptId) await db.query('delete from public.advisor_prompts where id=$1', [promptId]).catch(() => {}); throw error; }
  }
  if (url.pathname === '/api/locations' && req.method === 'GET') {
    const level = url.searchParams.get('level');
    if (!['DISTRICT', 'SUBDISTRICT', 'VILLAGE'].includes(level)) throw fail(400, 'Invalid location level');
    const parent = url.searchParams.get('parent');
    if (level !== 'DISTRICT' && !/^\d+$/.test(parent || '')) throw fail(400, 'Invalid parent location');
    return json(res, 200, listMaharashtraLocations(level, Number(parent)));
  }
  if (url.pathname === '/api/me' && req.method === 'GET') {
    const [profile, farms] = await Promise.all([
      db.query('select * from public.profiles where id=$1', [user.id]),
      db.query('select * from public.farms where farmer_id=$1 and is_active=true order by created_at limit 1', [user.id]),
    ]);
    const farm = farms.rows[0] || null;
    const plots = farm ? (await db.query(`select p.*, c.crop_name,c.variety,c.actual_sowing_date from public.farm_plots p left join lateral
      (select crop_name,variety,actual_sowing_date from public.crop_cycles where plot_id=p.id and is_active=true order by created_at desc limit 1) c on true
      where p.farm_id=$1 and p.is_active=true order by p.plot_number`, [farm.id])).rows : [];
    const expenses = farm ? (await db.query(`select e.id,e.expense_category as category,e.amount::float8 as amount,to_char(e.expense_date,'YYYY-MM-DD') as date,e.description,
      p.id as plot_id,p.plot_name,c.crop_name from public.crop_expenses e join public.crop_cycles c on c.id=e.crop_cycle_id
      join public.farm_plots p on p.id=c.plot_id where p.farm_id=$1 order by e.expense_date desc,e.created_at desc`, [farm.id])).rows.filter(row => isCottonCrop(row.crop_name)) : [];
    return json(res, 200, { user, profile: profile.rows[0] || null, farm, plots, expenses });
  }
  if (url.pathname === '/api/expenses' && req.method === 'POST') {
    const data = await body(req);
    const expense = parseExpense(data);
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(data.plotId || '')) throw fail(400, 'Select a cotton plot');
    const cycle = await db.query(`select c.id,c.crop_name from public.crop_cycles c join public.farm_plots p on p.id=c.plot_id
      join public.farms f on f.id=p.farm_id where f.farmer_id=$1 and f.is_active=true and p.id=$2 and p.is_active=true and c.is_active=true
      order by c.created_at desc limit 1`, [user.id, data.plotId]);
    if (!cycle.rowCount || !isCottonCrop(cycle.rows[0].crop_name)) throw fail(400, 'Select an active cotton plot');
    const saved = await db.query(`insert into public.crop_expenses(crop_cycle_id,expense_category,amount,expense_date,description)
      values($1,$2,$3,$4,$5) returning id`, [cycle.rows[0].id, expense.category, expense.amount, expense.date, expense.description]);
    return json(res, 200, { id: saved.rows[0].id });
  }
  if (url.pathname.startsWith('/api/expenses/') && req.method === 'PUT') {
    const id = url.pathname.slice('/api/expenses/'.length);
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id)) throw fail(400, 'Invalid expense');
    const expense = parseExpense(await body(req));
    const saved = await db.query(`update public.crop_expenses e set expense_category=$1,amount=$2,expense_date=$3,description=$4
      where e.id=$5 and e.crop_cycle_id in (select c.id from public.crop_cycles c join public.farm_plots p on p.id=c.plot_id
      join public.farms f on f.id=p.farm_id where f.farmer_id=$6) returning e.id`,
      [expense.category, expense.amount, expense.date, expense.description, id, user.id]);
    if (!saved.rowCount) throw fail(404, 'Expense not found');
    return json(res, 200, { saved: true });
  }
  if (url.pathname === '/api/profile' && req.method === 'PUT') {
    const data = await body(req);
    const name = text(data.name, 100).split(/\s+/);
    const district = text(data.district), taluka = text(data.taluka), village = text(data.village);
    if (!name[0] || !district || !taluka || !village) throw fail(400, 'Name and location are required');
    const password = typeof data.password === 'string' ? data.password : '';
    if (password && (password.length < 8 || password.length > 128)) throw fail(400, 'Password must be 8–128 characters');
    const account = (await db.query('select password_hash from public.app_accounts where id=$1', [user.id])).rows[0];
    if (!account?.password_hash && !password) throw fail(400, 'Password must be 8–128 characters');
    const salt = password ? crypto.randomBytes(16).toString('hex') : '';
    const passwordHash = password ? `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}` : null;
    const email = text(data.email, 254) || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400, 'Invalid email');
    const client = await db.connect();
    try {
      await client.query('begin');
      await client.query('update public.app_accounts set email=$1,password_hash=coalesce($2,password_hash) where id=$3', [email, passwordHash, user.id]);
      await client.query(`update public.profiles set first_name=$1,last_name=$2,district=$3,taluka=$4,village=$5,state='Maharashtra',preferred_language=$6,is_profile_complete=true where id=$7`,
        [name[0], name.slice(1).join(' ') || null, district, taluka, village, data.language === 'en' ? 'en' : 'mr', user.id]);
      await client.query('commit');
    } catch (error) { await client.query('rollback'); throw error; } finally { client.release(); }
    return json(res, 200, { saved: true });
  }
  if (url.pathname === '/api/farm' && req.method === 'PUT') {
    const data = await body(req);
    const area = Number(data.area);
    const plots = Array.isArray(data.plots) ? data.plots : [];
    if (!text(data.name) || !Number.isFinite(area) || area <= 0 || !plots.length || plots.length > 20) throw fail(400, 'Complete farm and plot details');
    if (plots.some(p => !text(p.name) || !text(p.crop) || !Number.isFinite(Number(p.area)) || Number(p.area) <= 0) || plots.reduce((n,p) => n + Number(p.area), 0) > area + .001) throw fail(400, 'Plot areas must fit within the farm');
    const client = await db.connect();
    try {
      await client.query('begin');
      const owner = await client.query('select id from public.profiles where id=$1 and is_profile_complete=true', [user.id]);
      if (!owner.rowCount) throw fail(400, 'Complete your profile first');
      const previous = await client.query('select id from public.farms where farmer_id=$1 and is_active=true for update', [user.id]);
      if (previous.rowCount) throw fail(409, 'Farm already exists');
      const profile = await client.query('select village,taluka,district,state from public.profiles where id=$1', [user.id]);
      const place = profile.rows[0];
      const farm = await client.query(`insert into public.farms(farmer_id,farm_name,total_area_acres,primary_water_source,irrigation_type,soil_type,village,taluka,district,state,is_active)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true) returning id`, [user.id,text(data.name),area,text(data.water),text(data.irrigation),text(data.soil),place.village,place.taluka,place.district,place.state]);
      for (let i=0;i<plots.length;i++) {
        const p=plots[i];
        const plot=await client.query(`insert into public.farm_plots(farm_id,plot_name,plot_number,area_acres,soil_type,irrigation_type,is_active) values($1,$2,$3,$4,$5,$6,true) returning id`,
          [farm.rows[0].id,text(p.name),i+1,Number(p.area),text(p.soil),text(data.irrigation)]);
        await client.query(`insert into public.crop_cycles(plot_id,crop_name,variety,area_acres,status,current_stage,is_active) values($1,$2,$3,$4,'PLANNED','PLANNING',true)`,
          [plot.rows[0].id,text(p.crop),text(p.variety)||null,Number(p.area)]);
      }
      await client.query('commit');
    } catch(error) { await client.query('rollback'); throw error; } finally { client.release(); }
    return json(res, 200, { saved: true });
  }
  if (url.pathname === '/api/farm' && req.method === 'PATCH') {
    const data = await body(req);
    const area = Number(data.area);
    const plots = Array.isArray(data.plots) ? data.plots : [];
    if (!text(data.name) || !Number.isFinite(area) || area <= 0 || !plots.length || plots.length > 20) throw fail(400, 'Complete farm and plot details');
    if (plots.some(p => !text(p.name) || !text(p.crop) || !Number.isFinite(Number(p.area)) || Number(p.area) <= 0) || plots.reduce((n,p) => n + Number(p.area), 0) > area + .001) throw fail(400, 'Plot areas must fit within the farm');
    const client = await db.connect();
    try {
      await client.query('begin');
      const farm = await client.query('select id from public.farms where farmer_id=$1 and is_active=true order by created_at limit 1 for update', [user.id]);
      if (!farm.rowCount) throw fail(404, 'Farm not found');
      const savedPlots = await client.query('select id from public.farm_plots where farm_id=$1 and is_active=true order by plot_number for update', [farm.rows[0].id]);
      if (savedPlots.rowCount > plots.length) throw fail(400, 'Existing plots cannot be removed here');
      if (plots.some((plot, index) => index < savedPlots.rowCount ? plot.id && plot.id !== savedPlots.rows[index].id : plot.id)) throw fail(400, 'Invalid plot order');
      await client.query('update public.farms set farm_name=$1,total_area_acres=$2,primary_water_source=$3,irrigation_type=$4,soil_type=$5 where id=$6',
        [text(data.name), area, text(data.water), text(data.irrigation), text(data.soil), farm.rows[0].id]);
      for (let i = 0; i < savedPlots.rowCount; i += 1) {
        const plot = plots[i];
        const id = savedPlots.rows[i].id;
        await client.query('update public.farm_plots set plot_name=$1,area_acres=$2,soil_type=$3,irrigation_type=$4 where id=$5',
          [text(plot.name), Number(plot.area), text(plot.soil), text(data.irrigation), id]);
        const cycle = await client.query('select id,crop_name from public.crop_cycles where plot_id=$1 and is_active=true order by created_at desc limit 1 for update', [id]);
        if (cycle.rows[0]?.crop_name === text(plot.crop)) {
          await client.query('update public.crop_cycles set variety=$1,area_acres=$2 where id=$3', [text(plot.variety) || null, Number(plot.area), cycle.rows[0].id]);
        } else {
          if (cycle.rowCount) await client.query('update public.crop_cycles set is_active=false where id=$1', [cycle.rows[0].id]);
          await client.query(`insert into public.crop_cycles(plot_id,crop_name,variety,area_acres,status,current_stage,is_active) values($1,$2,$3,$4,'PLANNED','PLANNING',true)`,
            [id, text(plot.crop), text(plot.variety) || null, Number(plot.area)]);
        }
      }
      for (let i = savedPlots.rowCount; i < plots.length; i += 1) {
        const plot = plots[i];
        const added = await client.query(`insert into public.farm_plots(farm_id,plot_name,plot_number,area_acres,soil_type,irrigation_type,is_active)
          values($1,$2,$3,$4,$5,$6,true) returning id`, [farm.rows[0].id, text(plot.name), i + 1, Number(plot.area), text(plot.soil), text(data.irrigation)]);
        await client.query(`insert into public.crop_cycles(plot_id,crop_name,variety,area_acres,status,current_stage,is_active)
          values($1,$2,$3,$4,'PLANNED','PLANNING',true)`, [added.rows[0].id, text(plot.crop), text(plot.variety) || null, Number(plot.area)]);
      }
      await client.query('commit');
    } catch (error) { await client.query('rollback').catch(() => {}); throw error; } finally { client.release(); }
    return json(res, 200, { saved: true });
  }
  throw fail(404, 'Not found');
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.headers.origin && req.headers.origin !== FRONTEND_ORIGIN) throw fail(403, 'Origin denied');
    if (req.url?.startsWith('/api/') && req.method !== 'GET' && req.headers.origin !== FRONTEND_ORIGIN) throw fail(403, 'Origin required');
    await handle(req, res);
  } catch (error) {
    if (!error.status || error.status >= 500) console.error(error);
    json(res, error.status || (error.code === '23505' ? 409 : 500), { error: error.status ? error.message : error.code === '23505' ? 'Account already exists' : 'Server error' });
  }
});
server.listen(Number(process.env.PORT || 3001), fixedOtp ? '127.0.0.1' : '0.0.0.0', () => console.log(`API listening on ${process.env.PORT || 3001}`));
