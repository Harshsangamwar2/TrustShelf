// TrustShelf `signup` edge function: creates an account that is already confirmed, so signing up never depends on email.
//   POST {"email","password"} -> 200 {ok:true} | 409 {error:"exists"} | 400 {error}
// The app then signs in with the same email and password. Uses the service role key that Supabase injects; it never leaves the server.
import { createClient } from 'npm:@supabase/supabase-js@2';

const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false, autoRefreshToken: false },
});
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let body: { email?: unknown; password?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) return json({ error: 'Enter a valid email address.' }, 400);
  if (password.length < 6 || password.length > 72) return json({ error: 'Password must be 6 to 72 characters.' }, 400);
  const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) {
    if (/already|registered|exists/i.test(error.message)) return json({ error: 'exists' }, 409);
    console.error('createUser failed', error.message);
    return json({ error: 'Could not create the account. Try again.' }, 400);
  }
  return json({ ok: true });
});
