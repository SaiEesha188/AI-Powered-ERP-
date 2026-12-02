// Nightly database backup with pg_dump (custom format, restorable with pg_restore), keeping the
// last N days. Usage: node scripts/backup.mjs [--keep 14] [--dir <folder>]
// Reads ADMIN_DATABASE_URL (or DATABASE_URL) from .env; needs pg_dump on PATH.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

for (const path of ['.env', '../.env']) {
  if (existsSync(path)) {
    process.loadEnvFile(path);
    break;
  }
}
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const keepDays = Number(opt('keep', 14));
const dir = opt('dir', join(process.env.LOCALAPPDATA ?? process.env.HOME ?? '.', 'erp-dev', 'backups'));
const url = new URL(process.env.DATABASE_URL ?? process.env.ADMIN_DATABASE_URL);
const admin = process.env.ADMIN_DATABASE_URL ? new URL(process.env.ADMIN_DATABASE_URL) : url;
// Dump the app database with the admin credentials so every table is included regardless of RLS.
admin.pathname = url.pathname;

mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const file = join(dir, `erp-${stamp}.dump`);
execFileSync('pg_dump', ['--format=custom', '--no-owner', `--file=${file}`, admin.toString()], { stdio: 'inherit' });
console.log(`Backup written: ${file} (${Math.round(statSync(file).size / 1024)} KB)`);

const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
for (const name of readdirSync(dir)) {
  const path = join(dir, name);
  if (name.startsWith('erp-') && name.endsWith('.dump') && statSync(path).mtimeMs < cutoff) {
    unlinkSync(path);
    console.log(`Removed old backup: ${name}`);
  }
}
console.log(`Restore with: pg_restore --clean --if-exists --no-owner --dbname=<url> ${file}`);
