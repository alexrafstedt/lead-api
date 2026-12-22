#!/usr/bin/env node
/**
 * Export local D1 data as SQL chunks for remote import.
 * Creates files: data-chunk-001.sql, data-chunk-002.sql, etc.
 */

import Database from 'better-sqlite3';
import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';

const HOME = homedir();
const DB_PATH = join(HOME, 'data-api/.wrangler/state/v3/d1/miniflare-D1DatabaseObject/f91f5bcc853caa39660c1ed87a6886a4f5e78eb8809f81644941e82ce7c3a4ec.sqlite');
const OUTPUT_DIR = join(HOME, 'data-api/chunks');
const ROWS_PER_CHUNK = 20000; // Smaller chunks for D1 remote import

mkdirSync(OUTPUT_DIR, { recursive: true });

const db = new Database(DB_PATH, { readonly: true });
const total = db.prepare('SELECT COUNT(*) as c FROM leads').get().c;
console.log(`Total rows: ${total.toLocaleString()}`);
console.log(`Chunks of ${ROWS_PER_CHUNK.toLocaleString()} rows each\n`);

const cols = 'name,first_name,last_name,phone,phone_digits,email,website,business_name,category,industry,address,city,state,country,rating,reviews,employees,revenue,source,source_url';

let offset = 0;
let chunkNum = 1;

while (offset < total) {
  const rows = db.prepare(
    `SELECT ${cols} FROM leads LIMIT ? OFFSET ?`
  ).all(ROWS_PER_CHUNK, offset);

  if (rows.length === 0) break;

  const values = rows.map(r => {
    const esc = (v) => v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`;
    return `(${esc(r.name)},${esc(r.first_name)},${esc(r.last_name)},${esc(r.phone)},${esc(r.phone_digits)},${esc(r.email)},${esc(r.website)},${esc(r.business_name)},${esc(r.category)},${esc(r.industry)},${esc(r.address)},${esc(r.city)},${esc(r.state)},${esc(r.country)},${r.rating || 'NULL'},${r.reviews || 'NULL'},${esc(r.employees)},${esc(r.revenue)},${esc(r.source)},${esc(r.source_url)})`;
  });

  // Split values into groups of 50 (D1 has strict statement size limits)
  const inserts = [];
  for (let i = 0; i < values.length; i += 50) {
    const batch = values.slice(i, i + 50);
    inserts.push(`INSERT INTO leads (${cols}) VALUES\n${batch.join(',\n')};`);
  }

  const filename = `data-chunk-${String(chunkNum).padStart(3, '0')}.sql`;
  const filepath = join(OUTPUT_DIR, filename);
  writeFileSync(filepath, inserts.join('\n\n'));

  const sizeMB = (Buffer.byteLength(inserts.join('\n\n')) / 1024 / 1024).toFixed(1);
  console.log(`  ${filename}: ${rows.length.toLocaleString()} rows (${sizeMB} MB)`);

  offset += ROWS_PER_CHUNK;
  chunkNum++;
}

console.log(`\nDone! ${chunkNum - 1} chunks created in ${OUTPUT_DIR}`);
console.log(`\nTo import to remote D1:`);
console.log(`  for f in chunks/data-chunk-*.sql; do`);
console.log(`    echo "Importing $f..."`);
console.log(`    npx wrangler d1 execute lead-db --remote --file="$f"`);
console.log(`  done`);

db.close();
