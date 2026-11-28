// Database ki poori copy JSON me: node scripts/backup.js  ->  backups/gamearena-<date>.json
// DATABASE_URL + DATABASE_TOKEN set ho to Turso se, warna DB_FILE (local file) se.
const { createClient } = require('@libsql/client'), path = require('path'), fs = require('fs');
const url = process.env.DATABASE_URL || 'file:' + (process.env.DB_FILE || path.join(__dirname, '..', 'data.db'));
const c = createClient({ url, authToken: process.env.DATABASE_TOKEN || undefined });
(async () => {
  const tabs = (await c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream%'")).rows.map(r => r[0]);
  const out = {};
  for (const t of tabs) { const rs = await c.execute('SELECT * FROM "' + t + '"'); out[t] = rs.rows.map(r => Object.fromEntries(rs.columns.map((k, i) => [k, r[i]]))); }
  const dir = process.env.BACKUP_DIR || path.join(__dirname, '..', 'backups'); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'gamearena-' + new Date().toISOString().slice(0, 10) + '.json');
  fs.writeFileSync(f, JSON.stringify(out)); console.log('Backup ho gaya:', f, '(' + tabs.length + ' tables)'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
