import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { PlanId, UserRecord } from './types.ts';
import { normalizePlanId } from './plans.ts';

const WORKSPACE_ROOT = process.cwd();
export const DATA_DIR = path.join(WORKSPACE_ROOT, 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const CLEANED_DIR = path.join(DATA_DIR, 'cleaned');

export const SUPER_ADMIN_ID = 'usr_super_admin_01';
export const SUPER_ADMIN_EMAIL = 'mohammadraju061@gmail.com';
export const SUPER_ADMIN_NAME = 'Mohammad Raj (Super Admin)';
export const SUPER_ADMIN_DEFAULT_PASS = 'Ilovemylife061';

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(CLEANED_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'metapurge.db'));

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    plan TEXT NOT NULL DEFAULT 'free',
    billing_cycle TEXT NOT NULL DEFAULT 'monthly',
    subscription_status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS invoices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    plan TEXT NOT NULL,
    billing_cycle TEXT NOT NULL,
    amount_usd REAL NOT NULL,
    status TEXT NOT NULL,
    card_last4 TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    original_name TEXT NOT NULL,
    source_type TEXT NOT NULL,
    source_url TEXT,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    error_message TEXT,
    input_path TEXT NOT NULL,
    output_path TEXT,
    output_name TEXT,
    before_report TEXT NOT NULL,
    after_report TEXT,
    cleaning_options TEXT,
    created_at TEXT NOT NULL,
    cleaned_at TEXT,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS usage_logs (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    action TEXT NOT NULL,
    markers_removed INTEGER NOT NULL DEFAULT 0,
    bytes_processed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS saas_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  DROP TABLE IF EXISTS api_keys;
`);

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(key, 'hex'), Buffer.from(derived, 'hex'));
}

function seedAndMigrateData(): void {
  const now = new Date().toISOString();

  // Normalize plans & enforce SINGLE Super Admin with user-specified credentials
  db.exec(`
    UPDATE users SET plan = 'pro' WHERE plan NOT IN ('free', 'pro');
    UPDATE invoices SET plan = 'pro', amount_usd = CASE WHEN billing_cycle = 'yearly' THEN 59.99 ELSE 7.99 END
      WHERE plan NOT IN ('free', 'pro') OR amount_usd NOT IN (0, 7.99, 59.99);
  `);

  // Ensure Super Admin exists with exact requested credentials
  const superAdminRow = db
    .prepare('SELECT id FROM users WHERE email = ? OR id = ? OR role = ? LIMIT 1')
    .get(SUPER_ADMIN_EMAIL, SUPER_ADMIN_ID, 'superadmin') as { id: string } | undefined;

  if (superAdminRow) {
    db.prepare(`
      UPDATE users 
      SET id = ?, email = ?, name = ?, password_hash = ?, role = 'superadmin', plan = 'pro', subscription_status = 'active'
      WHERE id = ? OR email = ? OR role = 'superadmin'
    `).run(
      SUPER_ADMIN_ID,
      SUPER_ADMIN_EMAIL,
      SUPER_ADMIN_NAME,
      hashPassword(SUPER_ADMIN_DEFAULT_PASS),
      superAdminRow.id,
      SUPER_ADMIN_EMAIL
    );
  } else {
    db.prepare(`
      INSERT INTO users (id, email, name, password_hash, role, plan, billing_cycle, subscription_status, created_at)
      VALUES (?, ?, ?, ?, 'superadmin', 'pro', 'yearly', 'active', ?)
    `).run(
      SUPER_ADMIN_ID,
      SUPER_ADMIN_EMAIL,
      SUPER_ADMIN_NAME,
      hashPassword(SUPER_ADMIN_DEFAULT_PASS),
      now
    );
  }

  // Ensure no other user holds superadmin role
  db.prepare(`UPDATE users SET role = 'user' WHERE id != ? AND role = 'superadmin'`).run(SUPER_ADMIN_ID);

  // Seed demo customer accounts if empty
  const regularCount = db.prepare(`SELECT COUNT(*) as cnt FROM users WHERE role = 'user'`).get() as { cnt: number };
  if (regularCount.cnt === 0) {
    const demoUsers: Array<{
      id: string;
      email: string;
      name: string;
      plan: PlanId;
      cycle: 'monthly' | 'yearly';
      amount: number;
    }> = [
      { id: 'usr_creator_1', email: 'rafiq.creator@studio.io', name: 'Rafiq Ahmed', plan: 'pro', cycle: 'yearly', amount: 59.99 },
      { id: 'usr_agency_1', email: 'sarah@viralscale.co', name: 'Sarah Lin', plan: 'pro', cycle: 'yearly', amount: 59.99 },
      { id: 'usr_pro_2', email: 'tanvir.media@gmail.com', name: 'Tanvir Hasan', plan: 'pro', cycle: 'monthly', amount: 7.99 },
      { id: 'usr_free_1', email: 'nusrat.design@gmail.com', name: 'Nusrat Jahan', plan: 'free', cycle: 'monthly', amount: 0 },
    ];

    for (const u of demoUsers) {
      db.prepare(
        `INSERT OR IGNORE INTO users (id, email, name, password_hash, role, plan, billing_cycle, subscription_status, created_at)
         VALUES (?, ?, ?, ?, 'user', ?, ?, 'active', ?)`
      ).run(u.id, u.email, u.name, hashPassword('demo1234'), u.plan, u.cycle, now);

      if (u.amount > 0) {
        db.prepare(
          `INSERT INTO invoices (id, user_id, plan, billing_cycle, amount_usd, status, card_last4, created_at)
           VALUES (?, ?, ?, ?, ?, 'paid', '4242', ?)`
        ).run(`inv_${crypto.randomBytes(6).toString('hex')}`, u.id, u.plan, u.cycle, u.amount, now);
      }
    }
  }

  const defaultSettings: Record<string, string> = {
    brandName: 'CLENORA AI',
    stripeMode: 'test',
    stripePublishableKey: 'pk_test_51MetaPurgeReadyForLiveDeployment',
    autoDeleteMinutes: '30',
    guestFreeEnabled: 'true',
    sslCommerzReady: 'true',
  };
  for (const [k, v] of Object.entries(defaultSettings)) {
    db.prepare('INSERT OR IGNORE INTO saas_settings (key, value) VALUES (?, ?)').run(k, v);
  }
}

seedAndMigrateData();

export function rowToUser(row: Record<string, unknown>): UserRecord {
  const rawStatus = String(row.subscription_status || 'active');
  const subscriptionStatus: UserRecord['subscriptionStatus'] =
    rawStatus === 'paused' ? 'paused' : rawStatus === 'canceled' ? 'canceled' : 'active';

  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: row.role === 'superadmin' ? 'superadmin' : 'user',
    plan: normalizePlanId(row.plan),
    billingCycle: row.billing_cycle === 'yearly' ? 'yearly' : 'monthly',
    subscriptionStatus,
    createdAt: String(row.createdAt || row.created_at || new Date().toISOString()),
  };
}
