import { createClient } from '@supabase/supabase-js';

// Run locally with SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the process
// environment. Never put the service role key in a Vite environment file.
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const apply = process.argv.includes('--apply');
if (!url || !key) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the process environment.');
}

const client = createClient(url, key, { auth: { persistSession: false } });
const users = [];
for (let page = 1; ; page += 1) {
  const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  users.push(...data.users);
  if (data.users.length < 1000) break;
}

const { data: profiles, error: profilesError } = await client
  .from('profiles').select('id,mobile').not('mobile', 'is', null);
if (profilesError) throw profilesError;

const userById = new Map(users.map((user) => [user.id, user]));
const ownerByMobile = new Map();
for (const user of users) {
  if (user.phone) ownerByMobile.set(user.phone, user.id);
}

const pending = [];
let skipped = 0;
for (const profile of profiles ?? []) {
  const user = userById.get(profile.id);
  const mobile = profile.mobile;
  if (!user || !mobile || !/^\+91[6-9]\d{9}$/.test(mobile)) { skipped += 1; continue; }
  if (user.phone === mobile) continue;
  // Only existing email/password accounts need this migration. Google-only
  // accounts do not have a password to use with phone sign-in.
  if (!user.app_metadata?.providers?.includes('email')) { skipped += 1; continue; }
  if (user.phone && user.phone !== mobile) {
    throw new Error(`User ${user.id} already has a different Auth phone. Resolve it manually.`);
  }
  const owner = ownerByMobile.get(mobile);
  if (owner && owner !== user.id) {
    throw new Error(`A mobile number belongs to multiple users (${owner}, ${user.id}). Resolve it manually.`);
  }
  ownerByMobile.set(mobile, user.id);
  pending.push({ id: user.id, mobile });
}

console.log(`${pending.length} email accounts need mobile linking; ${skipped} profiles skipped.`);
if (!apply) {
  console.log('Dry run only. Run again with --apply after checking duplicate numbers.');
} else {
  for (const { id, mobile } of pending) {
    const { error } = await client.auth.admin.updateUserById(id, {
      phone: mobile,
      phone_confirm: true,
    });
    if (error) throw new Error(`Could not link mobile for user ${id}: ${error.message}`);
  }
  console.log(`Linked ${pending.length} accounts.`);
}
