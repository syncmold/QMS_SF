// ════════════════════════════════════════════════════════════════════
// oms-login：QMS_SF 測試環境的登入後端（只部署在測試專案 qms-sf-test，verify_jwt=false）
//   網頁把「工號或 Email＋SyncHub 密碼」交給這支：
//   ① 原封不動轉給正式 QMS 的代驗後端 qms-sso-login-v3：它驗密碼，並在登入當下判斷 OMS 有沒有勾 QMS。
//      不准進就把原因照回網頁；連不上一律擋下，不放行。
//   ② 准進：用本人的正式通行證讀本人那一列 qms_profiles（廠區、角色、跨廠範圍），讀完就登出那張通行證。
//   ③ 把這份權限覆蓋到測試庫（每次登入都以正式為準），再簽「測試專案」的通行證回去。
//      之後網頁讀寫的資料全部在測試專案；正式通行證不回給網頁。
//   對正式 QMS 只做「登入、讀自己的權限、登出」，不寫任何 QMS 資料表。
// ════════════════════════════════════════════════════════════════════
import { createClient } from 'npm:@supabase/supabase-js@2';

const PROD_URL = 'https://vwusebvvsqyjydddupit.supabase.co';
const PROD_KEY = 'sb_publishable_Ju-c9cuXYJil7PEJ1-NspA_ASzfIzi5';   // 正式 QMS 公開金鑰（網頁裡本來就有）
const PROD_LOGIN_FN = 'qms-sso-login-v3';
const TIMEOUT_MS = 15000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const prodFetch = (path: string, init: RequestInit = {}) =>
  fetch(PROD_URL + path, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });

type Login = { mode?: string; reason?: string; access_token?: string; user_id?: string; email?: string; must_change?: boolean };
type Profile = Record<string, unknown>;

// 用本人的正式通行證讀本人的權限。回 null＝正式 QMS 沒有這個人的權限列；讀取失敗會丟例外
async function readProdProfile(token: string, uid: string): Promise<Profile | null> {
  const r = await prodFetch('/rest/v1/qms_profiles?id=eq.' + encodeURIComponent(uid) + '&select=*&limit=1',
    { headers: { apikey: PROD_KEY, Authorization: 'Bearer ' + token } });
  if (!r.ok) throw new Error('prod profile http_' + r.status);
  const rows = await r.json();
  return (Array.isArray(rows) && rows[0]) || null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, reason: 'method' }, 405);
  let body: { identifier?: string; password?: string } = {};
  try { body = await req.json(); } catch (_) { /* 空的 */ }
  const identifier = String(body?.identifier || '').trim();
  const password = String(body?.password || '');
  if (!identifier || !password) return json({ ok: false, reason: 'no_input' }, 400);

  // ① 正式 QMS 代驗：密碼＋QMS 授權
  let login: Login;
  try {
    const r = await prodFetch('/functions/v1/' + PROD_LOGIN_FN, {
      method: 'POST', headers: { apikey: PROD_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password, system: 'QMS' }),
    });
    if (!r.ok) { console.error('prod login http_' + r.status); return json({ ok: false, reason: 'down' }, 502); }
    login = (await r.json()) || {};
  } catch (e) {
    console.error('prod login failed', (e as Error).name);
    return json({ ok: false, reason: 'down' }, 502);
  }
  if (login.mode === 'deny') return json({ ok: false, reason: String(login.reason || 'down') });
  if (login.mode !== 'sso' || !login.access_token || !login.user_id) {
    // local＝不歸代驗管（供應商、管理員虛擬帳號、查無此人）
    return json({ ok: false, reason: login.reason === 'down' ? 'down' : 'not_internal' });
  }

  // ② 讀本人的正式權限；不管成不成功，正式通行證用完就登出（只登出這一張，不影響他在正式 QMS 的登入）
  let prof: Profile | null;
  try {
    if (login.must_change === true) return json({ ok: false, reason: 'must_change' });
    prof = await readProdProfile(login.access_token, login.user_id);
  } catch (e) {
    console.error('read prod profile failed', (e as Error).message);
    return json({ ok: false, reason: 'down' }, 502);
  } finally {
    await prodFetch('/auth/v1/logout?scope=local', {
      method: 'POST', headers: { apikey: PROD_KEY, Authorization: 'Bearer ' + login.access_token },
    }).catch(() => {});
  }
  if (!prof) return json({ ok: false, reason: 'no_account' });
  if (prof.account_type === 'supplier' || prof.account_type === 'admin') return json({ ok: false, reason: 'not_internal' });
  if (prof.active === false) return json({ ok: false, reason: 'profile_inactive' });
  if (prof.can_access_qms === false) return json({ ok: false, reason: 'profile_no_access' });
  const email = String(prof.email || login.email || '').trim().toLowerCase();
  if (!email) return json({ ok: false, reason: 'no_email' });

  // ③ 測試專案：沒有這個 Email 就建（密碼亂數，沒人知道；只能經這支登入）
  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const fail = (step: string, msg?: string) => { console.error(step, msg); return json({ ok: false, reason: step }, 500); };
  const name = String(prof.name || email);
  const created = await admin.auth.admin.createUser({
    email, email_confirm: true, password: crypto.randomUUID() + 'Aa1!', user_metadata: { via: 'prod-qms', name },
  });
  if (created.error && !/already|registered|exists/i.test(created.error.message)) return fail('create_failed', created.error.message);
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  const uid = link.data?.user?.id;
  if (link.error || !link.data?.properties?.hashed_token || !uid) return fail('link_failed', link.error?.message);

  // 權限先寫好才簽通行證；寫不進去就不放行（否則會拿到測試庫裡的舊權限）
  const up = await admin.from('qms_profiles').upsert({
    id: uid, email, name, emp_id: prof.emp_id ?? null, site_code: prof.site_code ?? null,
    account_type: prof.account_type || 'site', qms_role: prof.qms_role || 'inspector',
    supplier_code: prof.supplier_code ?? null, active: true, can_access_qms: true,
    view_sites: prof.view_sites ?? [], view_sups: prof.view_sups ?? null, view_bus: prof.view_bus ?? null,
  }, { onConflict: 'id' });
  if (up.error) return fail('profile_failed', up.error.message);

  // 簽測試專案的通行證（magic link 的 token 直接在後端兌換）
  const pub = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });
  const ver = await pub.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: 'magiclink' });
  if (ver.error || !ver.data.session) return fail('session_failed', ver.error?.message);
  return json({
    ok: true, mode: 'sso', email, user_id: uid,
    access_token: ver.data.session.access_token, refresh_token: ver.data.session.refresh_token,
  });
});
