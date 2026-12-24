import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = path.join(here, '..', 'migrations');

/** Fresh Postgres (WASM) with a minimal Supabase shim: roles, auth.users, auth.uid(), then the real migration. */
export async function makeDb() {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text unique);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  `);
  for (const f of fs.readdirSync(MIGRATIONS).filter((x) => x.endsWith('.sql')).sort()) await db.exec(fs.readFileSync(path.join(MIGRATIONS, f), 'utf8'));
  return db;
}

export async function newUser(db, email) {
  const r = await db.query('insert into auth.users (email) values ($1) returning id', [email]);
  return r.rows[0].id;
}

/** Run SQL inside one transaction as `role` with JWT subject `uid` (null = no JWT). */
export async function as(db, uid, sql, params = [], role = 'authenticated') {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid ?? '']);
    await tx.exec(`set local role ${role}`);
    return tx.query(sql, params);
  });
}
export const svc = (db, sql, params = []) => as(db, null, sql, params, 'service_role');
export const admin = (db, sql, params = []) => db.query(sql, params); // superuser, bypasses RLS: seeding/inspection only

/** Two businesses: A (ownerA, empA, empA2) and B (ownerB, empB). */
export async function seedWorld(db) {
  const w = {};
  for (const n of ['ownerA', 'empA', 'empA2', 'ownerB', 'empB']) w[n] = await newUser(db, `${n}@t.test`);
  w.bizA = (await as(db, w.ownerA, `select public.create_business('Sharma Kirana', 'Asha', 'Asia/Kolkata') id`)).rows[0].id;
  w.bizB = (await as(db, w.ownerB, `select public.create_business('Patel Mart', 'Bhavin', 'Asia/Kolkata') id`)).rows[0].id;
  w.codeA = (await as(db, w.ownerA, `select public.get_join_code() c`)).rows[0].c;
  w.codeB = (await as(db, w.ownerB, `select public.get_join_code() c`)).rows[0].c;
  await as(db, w.empA, `select public.join_business($1, 'Ravi')`, [w.codeA]);
  await as(db, w.empA2, `select public.join_business($1, 'Sunita')`, [w.codeA]);
  await as(db, w.empB, `select public.join_business($1, 'Kiran')`, [w.codeB]);
  return w;
}

export const today = (tz = 'Asia/Kolkata') => `((now() at time zone '${tz}')::date)`;

export async function addProduct(db, uid, f = {}) {
  const r = await as(db, uid, `insert into public.products (name, expiry_date, quantity, low_stock_threshold, barcode, unit)
     values ($1, ${today()} + $2::int, $3, $4, $5, 'units') returning *`,
    [f.name ?? 'Item', f.days ?? 30, f.qty ?? 50, f.threshold ?? 10, f.barcode ?? null]);
  return r.rows[0];
}
