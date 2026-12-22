#!/usr/bin/env node
/**
 * Import all lead data from CSV files into D1 (local or remote).
 *
 * Usage:
 *   node scripts/import-data.mjs              # Import to local D1
 *   node scripts/import-data.mjs --remote     # Import to remote D1
 *
 * This script reads all CSV files from the known data directories,
 * normalizes them into the unified leads schema, deduplicates by phone,
 * and bulk-inserts into D1.
 */

import { createReadStream, existsSync, readFileSync } from 'fs';
import { parse } from 'csv-parse/sync';
import { execSync } from 'child_process';
import { join } from 'path';
import { homedir } from 'os';

const HOME = homedir();
const BATCH_SIZE = 500; // D1 batch limit
const isRemote = process.argv.includes('--remote');

// Track dedup by phone digits
const seenPhones = new Set();
let totalImported = 0;
let totalSkipped = 0;

// ——— Data source definitions ———

const SOURCES = [
  // ——— Roofing-scrape contractors ———
  ...['roofing_leads.csv', 'elec_leads.csv', 'plumb_leads.csv', 'paint_leads.csv',
      'landscape_leads.csv', 'windows_v2_leads.csv', 'pm_leads.csv',
      'clean_elec_ALL.csv', 'clean_plumb_ALL.csv', 'clean_paint_ALL.csv',
  ].map(file => ({
    file: join(HOME, 'roofing-scrape', file),
    industry: 'contractors',
    source: 'google_maps',
    country: 'US',
    mapRow: (row) => ({
      name: row.name || '',
      phone: row.phone || '',
      phone_digits: row.phone_digits || (row.phone || '').replace(/\D/g, ''),
      email: '',
      website: row.website || '',
      category: row.category || inferCategory(file),
      address: row.address || '',
      city: row.city || '',
      state: row.state || '',
      rating: parseFloat(row.rating) || null,
      reviews: parseInt(row.reviews) || null,
      source_url: row.place_url || '',
    }),
  })),

  // ——— Yellow Pages contractors ———
  ...['yp_paint_leads.csv'].map(file => ({
    file: join(HOME, 'roofing-scrape', file),
    industry: 'contractors',
    source: 'yellowpages',
    country: 'US',
    mapRow: (row) => ({
      name: row.name || '',
      phone: row.phone || '',
      phone_digits: row.phone_digits || (row.phone || '').replace(/\D/g, ''),
      email: '',
      website: row.website || '',
      category: row.category || 'Painting contractor',
      address: row.address || '',
      city: row.city || '',
      state: row.state || '',
      rating: parseFloat(row.rating) || null,
      reviews: parseInt(row.reviews) || null,
      source_url: row.place_url || '',
    }),
  })),

  // ——— Realtors ———
  {
    file: join(HOME, 'contractor-leads', 'all-realtors-mobile.csv'),
    industry: 'realtors',
    source: 'brokerage_scrape',
    country: 'US',
    mapRow: (row) => ({
      name: row.full_name || `${row.first_name || ''} ${row.last_name || ''}`.trim(),
      first_name: row.first_name || '',
      last_name: row.last_name || '',
      phone: row.mobile || '',
      phone_digits: (row.mobile || '').replace(/\D/g, ''),
      email: row.email || '',
      website: row.profile_url || '',
      business_name: row.brokerage || '',
      category: 'Real estate agent',
      address: '',
      city: row.office_city || '',
      state: row.state || '',
      rating: null,
      reviews: null,
      source_url: row.profile_url || '',
    }),
  },

  // ——— Facebook roofing leads ———
  {
    file: join(HOME, 'contractor-leads', 'Tree trimming fb leads - All FB Roofers (90k).csv'),
    industry: 'contractors',
    source: 'facebook',
    country: 'US',
    mapRow: (row) => ({
      name: `${row['First Name'] || ''} ${row['Last Name'] || ''}`.trim(),
      first_name: row['First Name'] || '',
      last_name: row['Last Name'] || '',
      phone: row['Phone'] || '',
      phone_digits: (row['Phone'] || '').replace(/\D/g, ''),
      email: row['Email'] || '',
      website: '',
      business_name: row['Business Name'] || '',
      category: 'Roofing contractor',
      address: '',
      city: '',
      state: '',
      rating: null,
      reviews: null,
      source_url: '',
    }),
  },

  // ——— Realtor leads (dedicated scraper) ———
  {
    file: join(HOME, 'realtor-leads', 'leads.csv'),
    industry: 'realtors',
    source: 'realtor_scrape',
    country: 'US',
    mapRow: (row) => ({
      name: row['Agent Name'] || '',
      phone: row['Phone'] || '',
      phone_digits: (row['Phone'] || '').replace(/\D/g, ''),
      email: row['Email'] || '',
      website: '',
      business_name: row['Office'] || '',
      category: 'Real estate agent',
      address: '',
      city: row['City'] || '',
      state: row['State'] || '',
      rating: null,
      reviews: null,
      source_url: '',
    }),
  },

  // ——— Swedish businesses ———
  {
    file: join(HOME, 'swedish-leads', 'leads.csv'),
    industry: 'swedish_businesses',
    source: 'allabolag',
    country: 'SE',
    mapRow: (row) => ({
      name: row['Company Name'] || '',
      phone: row['Phone'] || '',
      phone_digits: (row['Phone'] || '').replace(/\D/g, ''),
      email: row['Email'] || '',
      website: row['Website'] || '',
      business_name: row['Company Name'] || '',
      category: 'Swedish AB',
      address: row['Address'] || '',
      city: '',
      state: '',
      rating: null,
      reviews: null,
      employees: row['Employees'] || '',
      revenue: row['Revenue'] || '',
      source_url: '',
    }),
  },

  // ——— Contractor-leads originals ———
  {
    file: join(HOME, 'contractor-leads', 'leads.csv'),
    industry: 'contractors',
    source: 'google_maps',
    country: 'US',
    mapRow: (row) => ({
      name: row['Business Name'] || row.name || '',
      phone: row['Phone'] || row.phone || '',
      phone_digits: (row['Phone'] || row.phone || '').replace(/\D/g, ''),
      email: '',
      website: row['Website'] || row.website || '',
      category: row['Search Term'] || row.category || 'contractor',
      address: row['Address'] || row.address || '',
      city: row['City'] || row.city || '',
      state: row['State'] || row.state || '',
      rating: parseFloat(row['Rating'] || row.rating) || null,
      reviews: parseInt(row['Review Count'] || row.reviews) || null,
      source_url: '',
    }),
  },
];

function inferCategory(filename) {
  if (filename.includes('roofing')) return 'Roofing contractor';
  if (filename.includes('elec')) return 'Electrician';
  if (filename.includes('plumb')) return 'Plumber';
  if (filename.includes('paint')) return 'Painting contractor';
  if (filename.includes('landscape')) return 'Landscaping';
  if (filename.includes('window')) return 'Window installer';
  if (filename.includes('pm') || filename.includes('pool')) return 'Pool maintenance';
  if (filename.includes('hvac') || filename.includes('HVAC')) return 'HVAC';
  if (filename.includes('carpet')) return 'Carpet installer';
  if (filename.includes('mow')) return 'Lawn care';
  if (filename.includes('kitchen') || filename.includes('bath')) return 'Kitchen & bath';
  return 'General contractor';
}

function runD1(sql, remote = false) {
  const flag = remote ? '--remote' : '--local';
  // Escape the SQL for shell
  const escaped = sql.replace(/'/g, "'\\''");
  try {
    execSync(
      `cd ${HOME}/data-api && npx wrangler d1 execute lead-db ${flag} --command='${escaped}'`,
      { stdio: 'pipe', maxBuffer: 50 * 1024 * 1024 }
    );
  } catch (e) {
    console.error('D1 error:', e.stderr?.toString()?.slice(0, 200));
    throw e;
  }
}

async function importSource(source) {
  if (!existsSync(source.file)) {
    console.log(`  SKIP (not found): ${source.file}`);
    return;
  }

  console.log(`  Reading: ${source.file}`);
  const content = readFileSync(source.file, 'utf-8');
  let records;
  try {
    records = parse(content, {
      columns: true,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
    });
  } catch (e) {
    console.log(`  ERROR parsing: ${e.message}`);
    return;
  }

  console.log(`  Parsed ${records.length} rows`);
  let imported = 0;
  let skipped = 0;
  let batch = [];

  for (const row of records) {
    const mapped = source.mapRow(row);

    // Skip if no name
    if (!mapped.name || mapped.name.length < 2) { skipped++; continue; }

    // Dedup by phone digits
    if (mapped.phone_digits && mapped.phone_digits.length >= 7) {
      if (seenPhones.has(mapped.phone_digits)) { skipped++; continue; }
      seenPhones.add(mapped.phone_digits);
    }

    batch.push(mapped);

    if (batch.length >= BATCH_SIZE) {
      insertBatch(batch, source);
      imported += batch.length;
      batch = [];
      if (imported % 10000 === 0) {
        process.stdout.write(`    ${imported} imported...\r`);
      }
    }
  }

  // Final batch
  if (batch.length > 0) {
    insertBatch(batch, source);
    imported += batch.length;
  }

  console.log(`  Done: ${imported} imported, ${skipped} skipped (dupes/empty)`);
  totalImported += imported;
  totalSkipped += skipped;
}

function insertBatch(batch, source) {
  const values = batch.map(r => {
    const esc = (s) => (s || '').replace(/'/g, "''");
    return `('${esc(r.name)}','${esc(r.first_name || '')}','${esc(r.last_name || '')}','${esc(r.phone)}','${esc(r.phone_digits)}','${esc(r.email)}','${esc(r.website)}','${esc(r.business_name || '')}','${esc(r.category)}','${source.industry}','${esc(r.address)}','${esc(r.city)}','${esc(r.state)}','${source.country}',${r.rating || 'NULL'},${r.reviews || 'NULL'},'${esc(r.employees || '')}','${esc(r.revenue || '')}','${source.source}','${esc(r.source_url || '')}')`;
  }).join(',');

  const sql = `INSERT INTO leads (name,first_name,last_name,phone,phone_digits,email,website,business_name,category,industry,address,city,state,country,rating,reviews,employees,revenue,source,source_url) VALUES ${values}`;

  runD1(sql, isRemote);
}

// ——— Main ———
async function main() {
  console.log(`\n=== LeadAPI Data Import ===`);
  console.log(`Target: ${isRemote ? 'REMOTE' : 'LOCAL'} D1`);
  console.log(`Sources: ${SOURCES.length} files\n`);

  // Run migration first
  console.log('Running migration...');
  try {
    const flag = isRemote ? '--remote' : '--local';
    execSync(`cd ${HOME}/data-api && npx wrangler d1 execute lead-db ${flag} --file=migrations/0001_schema.sql`, {
      stdio: 'inherit',
    });
  } catch (e) {
    console.log('Migration may already be applied, continuing...');
  }

  console.log('\nImporting data sources:\n');

  for (const source of SOURCES) {
    await importSource(source);
  }

  console.log(`\n=== Import Complete ===`);
  console.log(`Total imported: ${totalImported.toLocaleString()}`);
  console.log(`Total skipped:  ${totalSkipped.toLocaleString()}`);
  console.log(`Unique phones:  ${seenPhones.size.toLocaleString()}`);
}

main().catch(console.error);
