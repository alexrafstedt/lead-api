#!/usr/bin/env node
/**
 * Import homeowner data from ScrubbedData/Phantom Data CSV exports.
 * Handles both lpp-export format and Phantom direct format.
 *
 * Usage: node scripts/import-homeowners.mjs
 *   or:  node scripts/import-homeowners.mjs /path/to/specific.csv
 */

import Database from 'better-sqlite3';
import { readFileSync, existsSync } from 'fs';
import { parse } from 'csv-parse/sync';
import { join } from 'path';
import { homedir } from 'os';

const HOME = homedir();
const DB_PATH = join(HOME, 'data-api/.wrangler/state/v3/d1/miniflare-D1DatabaseObject/f91f5bcc853caa39660c1ed87a6886a4f5e78eb8809f81644941e82ce7c3a4ec.sqlite');

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = OFF');

// Load existing phones for dedup
console.log('Loading existing phone digits...');
const existingPhones = new Set();
const phoneRows = db.prepare("SELECT phone_digits FROM leads WHERE phone_digits IS NOT NULL AND phone_digits != ''").all();
for (const r of phoneRows) existingPhones.add(r.phone_digits);
console.log(`  ${existingPhones.size.toLocaleString()} existing phones\n`);

let totalImported = 0;
let totalSkipped = 0;

const insert = db.prepare(`
  INSERT INTO leads (name, first_name, last_name, phone, phone_digits, email, website,
    business_name, category, industry, address, city, state, country,
    rating, reviews, employees, revenue, source, source_url)
  VALUES (@name, @first_name, @last_name, @phone, @phone_digits, @email, @website,
    @business_name, @category, @industry, @address, @city, @state, @country,
    @rating, @reviews, @employees, @revenue, @source, @source_url)
`);

const insertMany = db.transaction((rows) => {
  for (const row of rows) insert.run(row);
});

function readCSV(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    let content = readFileSync(filePath, 'utf-8');
    // Strip BOM
    if (content.charCodeAt(0) === 0xFEFF) content = content.slice(1);
    return parse(content, {
      columns: true,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
      relax_quotes: true,
    });
  } catch (e) {
    console.log(`  Parse error: ${e.message.slice(0, 100)}`);
    return null;
  }
}

function importFile(filePath, mapFn, source, category) {
  const records = readCSV(filePath);
  if (!records || records.length === 0) {
    console.log(`  SKIP: ${filePath} (empty or not found)`);
    return 0;
  }

  const batch = [];
  let skipped = 0;
  let imported = 0;

  for (const row of records) {
    const mapped = mapFn(row);
    if (!mapped.name || mapped.name.length < 2) { skipped++; continue; }

    const digits = mapped.phone_digits || '';
    if (digits.length >= 7) {
      if (existingPhones.has(digits)) { skipped++; continue; }
      existingPhones.add(digits);
    } else {
      skipped++; continue; // Skip records without phone
    }

    batch.push({
      name: mapped.name,
      first_name: mapped.first_name || '',
      last_name: mapped.last_name || '',
      phone: mapped.phone || '',
      phone_digits: digits,
      email: mapped.email || '',
      website: mapped.website || '',
      business_name: mapped.business_name || '',
      category: category,
      industry: 'homeowners',
      address: mapped.address || '',
      city: mapped.city || '',
      state: mapped.state || '',
      country: 'US',
      rating: null,
      reviews: null,
      employees: mapped.employees || '',
      revenue: mapped.revenue || '',
      source: source,
      source_url: '',
    });

    if (batch.length >= 5000) {
      insertMany(batch);
      imported += batch.length;
      totalImported += batch.length;
      batch.length = 0;
    }
  }

  if (batch.length > 0) {
    insertMany(batch);
    imported += batch.length;
    totalImported += batch.length;
  }
  totalSkipped += skipped;
  console.log(`  ${filePath.split('/').pop()}: +${imported.toLocaleString()} (skipped ${skipped.toLocaleString()})`);
  return imported;
}

// Map function for lpp-export format (ScrubbedData homeowner exports)
function mapLppExport(row) {
  const firstName = row.FirstName || '';
  const lastName = row.LastName || '';
  const phone = row.Contact1Phone_1 || '';
  return {
    name: `${firstName} ${lastName}`.trim(),
    first_name: firstName,
    last_name: lastName,
    phone: phone,
    phone_digits: phone.replace(/\D/g, ''),
    email: row.Contact1Email_1 || '',
    website: '',
    business_name: '',
    address: row.PropertyAddress || row.RecipientAddress || '',
    city: row.PropertyCity || row.RecipientCity || '',
    state: row.PropertyState || row.RecipientState || '',
    employees: '',
    revenue: row.LastSalesPrice || '',
  };
}

// Map function for Phantom direct format
function mapPhantomDirect(row) {
  const firstName = row.first_name || '';
  const lastName = row.last_name || '';
  const phone = row.best_mobile || '';
  return {
    name: `${firstName} ${lastName}`.trim(),
    first_name: firstName,
    last_name: lastName,
    phone: phone,
    phone_digits: phone.replace(/\D/g, ''),
    email: row.email || '',
    website: '',
    business_name: '',
    address: row.street_address || '',
    city: row.city || '',
    state: row.state || '',
    employees: '',
    revenue: '',
  };
}

// Map function for real estate developers (B2B Phantom format)
function mapRealEstateDev(row) {
  const phone = (row['Best Mobile Number'] || row['Business Phone (Office)'] || '').replace(/[()\\s-]/g, '');
  return {
    name: row['Business Name'] || row['Owner Name'] || '',
    first_name: '',
    last_name: '',
    phone: phone,
    phone_digits: phone.replace(/\D/g, ''),
    email: row['Best Email'] || '',
    website: row['Website'] || '',
    business_name: row['Business Name'] || '',
    address: row['Street'] || '',
    city: row['City'] || '',
    state: row['State'] || '',
    employees: '',
    revenue: '',
  };
}

console.log('=== LeadAPI — Homeowner Data Import ===\n');

// If specific file passed as argument
if (process.argv[2]) {
  const file = process.argv[2];
  const records = readCSV(file);
  if (records && records[0]) {
    // Auto-detect format
    if (records[0].FirstName !== undefined) {
      importFile(file, mapLppExport, 'scrubbeddata', 'Homeowner');
    } else if (records[0].first_name !== undefined) {
      importFile(file, mapPhantomDirect, 'phantom_data', 'Homeowner');
    } else if (records[0]['Business Name'] !== undefined) {
      importFile(file, mapRealEstateDev, 'phantom_data', 'Real estate developer');
    }
  }
} else {
  // Import all known files

  // 1. ScrubbedData lpp-exports
  console.log('[1/3] ScrubbedData homeowner exports:');
  const lppFiles = [
    'lpp-export-481afff0-50e9-4b08-9102-9178fd63ba49.csv',
    'lpp-export-b31d4dde-b04f-4e2e-b19d-761097eeaede.csv',
    'lpp-export-9596801f-2aee-4c37-b9d2-83b4c0126843.csv',
    'lpp-export-ff82c470-2db1-4c0b-b266-c72bdcd954a9.csv',
    'lpp-export-d15600c1-984a-44fb-bccc-b9482a62bbfd.csv',
    'lpp-export-d812c0cd-0474-4cbc-a739-5b20cb4d1086.csv',
    'lpp-export-148cc4d9-7d37-485b-9156-1cd7b79a8939.csv',
  ];
  for (const file of lppFiles) {
    importFile(join(HOME, 'Documents', file), mapLppExport, 'scrubbeddata', 'Homeowner');
  }

  // 2. Phantom direct homeowner export
  console.log('\n[2/3] Phantom direct homeowner exports:');
  importFile(
    join(HOME, 'Documents', 'Philip Ramos - 01826 Phantom 5.8k homeowner list 4.csv'),
    mapPhantomDirect, 'phantom_data', 'Homeowner'
  );

  // 3. Real estate developers
  console.log('\n[3/3] Real estate developers:');
  importFile(
    join(HOME, 'Documents', 'phantom_data_real_estate_developers_north_carolina.csv'),
    mapRealEstateDev, 'phantom_data', 'Real estate developer'
  );
}

console.log(`\n=== Import Complete ===`);
console.log(`New records imported: ${totalImported.toLocaleString()}`);
console.log(`Skipped: ${totalSkipped.toLocaleString()}`);

const count = db.prepare('SELECT COUNT(*) as c FROM leads WHERE industry = \'homeowners\'').get();
console.log(`Total homeowner records in DB: ${count.c.toLocaleString()}`);

db.close();
