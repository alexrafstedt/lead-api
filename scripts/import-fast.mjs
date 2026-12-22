#!/usr/bin/env node
/**
 * Fast import — writes directly to local D1 SQLite file.
 * For remote D1, use import-data.mjs with --remote flag.
 *
 * Usage: node scripts/import-fast.mjs
 */

import Database from 'better-sqlite3';
import { readFileSync, existsSync } from 'fs';
import { parse } from 'csv-parse/sync';
import { join } from 'path';
import { homedir } from 'os';
import { globSync } from 'fs';

const HOME = homedir();
const DB_PATH = join(HOME, 'data-api/.wrangler/state/v3/d1/miniflare-D1DatabaseObject/f91f5bcc853caa39660c1ed87a6886a4f5e78eb8809f81644941e82ce7c3a4ec.sqlite');

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = OFF'); // Speed over safety for bulk import

const seenPhones = new Set();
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

function inferCategory(filename) {
  const f = filename.toLowerCase();
  if (f.includes('roofing')) return 'Roofing contractor';
  if (f.includes('elec')) return 'Electrician';
  if (f.includes('plumb')) return 'Plumber';
  if (f.includes('paint')) return 'Painting contractor';
  if (f.includes('landscape')) return 'Landscaping';
  if (f.includes('window')) return 'Window installer';
  if (f.includes('pm') || f.includes('pool')) return 'Pool maintenance';
  if (f.includes('hvac')) return 'HVAC';
  if (f.includes('carpet')) return 'Carpet installer';
  if (f.includes('mow')) return 'Lawn care';
  if (f.includes('kitchen') || f.includes('bath')) return 'Kitchen & bath remodeling';
  if (f.includes('clean')) return 'Cleaning service';
  if (f.includes('tree')) return 'Tree service';
  return 'General contractor';
}

function readCSV(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    const content = readFileSync(filePath, 'utf-8');
    return parse(content, {
      columns: true,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
      relax_quotes: true,
    });
  } catch (e) {
    console.log(`    Parse error: ${e.message.slice(0, 100)}`);
    return null;
  }
}

function processRows(records, mapFn, source, industry, country) {
  const batch = [];
  let skipped = 0;

  for (const row of records) {
    const mapped = mapFn(row);
    if (!mapped.name || mapped.name.length < 2) { skipped++; continue; }

    // Dedup by phone
    if (mapped.phone_digits && mapped.phone_digits.length >= 7) {
      if (seenPhones.has(mapped.phone_digits)) { skipped++; continue; }
      seenPhones.add(mapped.phone_digits);
    }

    batch.push({
      name: mapped.name || '',
      first_name: mapped.first_name || '',
      last_name: mapped.last_name || '',
      phone: mapped.phone || '',
      phone_digits: mapped.phone_digits || '',
      email: mapped.email || '',
      website: mapped.website || '',
      business_name: mapped.business_name || '',
      category: mapped.category || '',
      industry,
      address: mapped.address || '',
      city: mapped.city || '',
      state: mapped.state || '',
      country,
      rating: mapped.rating || null,
      reviews: mapped.reviews || null,
      employees: mapped.employees || '',
      revenue: mapped.revenue || '',
      source,
      source_url: mapped.source_url || '',
    });

    // Insert in chunks of 5000
    if (batch.length >= 5000) {
      insertMany(batch);
      totalImported += batch.length;
      process.stdout.write(`    ${totalImported.toLocaleString()} total imported...\r`);
      batch.length = 0;
    }
  }

  // Final chunk
  if (batch.length > 0) {
    insertMany(batch);
    totalImported += batch.length;
  }

  totalSkipped += skipped;
  return { imported: batch.length, skipped };
}

// ——— Contractor map function (Google Maps / Yellow Pages schema) ———
function mapContractor(row) {
  return {
    name: row.name || '',
    first_name: '',
    last_name: '',
    phone: row.phone || '',
    phone_digits: row.phone_digits || (row.phone || '').replace(/\D/g, ''),
    email: row.email || '',
    website: row.website || '',
    business_name: row.name || '',
    category: row.category || '',
    address: row.address || '',
    city: row.city || '',
    state: row.state || '',
    rating: parseFloat(row.rating) || null,
    reviews: parseInt(row.reviews) || null,
    source_url: row.place_url || '',
  };
}

// ——— Main ———
console.log('\n=== LeadAPI Fast Import ===\n');

// 1. Roofing-scrape files
const roofingDir = join(HOME, 'roofing-scrape');
const roofingFiles = [
  'roofing_leads.csv', 'elec_leads.csv', 'plumb_leads.csv', 'paint_leads.csv',
  'landscape_leads.csv', 'windows_v2_leads.csv', 'pm_leads.csv',
  'yp_paint_leads.csv', 'clean_elec_ALL.csv', 'clean_plumb_ALL.csv',
  'clean_paint_ALL.csv',
];

// Also find any other *_leads.csv files we haven't listed
const allRoofingCSVs = new Set(roofingFiles);
try {
  const { readdirSync } = await import('fs');
  const files = readdirSync(roofingDir).filter(f =>
    f.endsWith('_leads.csv') || f.startsWith('clean_')
  );
  files.forEach(f => allRoofingCSVs.add(f));
} catch {}

console.log(`[1/5] Roofing-scrape contractors (${allRoofingCSVs.size} files):`);
for (const file of allRoofingCSVs) {
  const filePath = join(roofingDir, file);
  const records = readCSV(filePath);
  if (!records) { console.log(`  SKIP: ${file}`); continue; }
  const cat = inferCategory(file);
  const src = file.startsWith('yp_') ? 'yellowpages' : 'google_maps';
  const before = totalImported;
  processRows(records, (row) => ({ ...mapContractor(row), category: row.category || cat }), src, 'contractors', 'US');
  console.log(`  ${file}: +${(totalImported - before).toLocaleString()}`);
}

// 2. Realtors
console.log('\n[2/5] Realtors:');
const realtorFile = join(HOME, 'contractor-leads', 'all-realtors-mobile.csv');
const realtorRecords = readCSV(realtorFile);
if (realtorRecords) {
  const before = totalImported;
  processRows(realtorRecords, (row) => ({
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
  }), 'brokerage_scrape', 'realtors', 'US');
  console.log(`  all-realtors-mobile.csv: +${(totalImported - before).toLocaleString()}`);
}

// Also small realtor file
const realtorFile2 = join(HOME, 'realtor-leads', 'leads.csv');
const realtorRecords2 = readCSV(realtorFile2);
if (realtorRecords2) {
  const before = totalImported;
  processRows(realtorRecords2, (row) => ({
    name: row['Agent Name'] || '',
    first_name: '',
    last_name: '',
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
  }), 'realtor_scrape', 'realtors', 'US');
  console.log(`  realtor-leads/leads.csv: +${(totalImported - before).toLocaleString()}`);
}

// 3. Facebook leads
console.log('\n[3/5] Facebook leads:');
const fbFile = join(HOME, 'contractor-leads', 'Tree trimming fb leads - All FB Roofers (90k).csv');
const fbRecords = readCSV(fbFile);
if (fbRecords) {
  const before = totalImported;
  processRows(fbRecords, (row) => ({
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
  }), 'facebook', 'contractors', 'US');
  console.log(`  FB Roofers: +${(totalImported - before).toLocaleString()}`);
}

// 4. Swedish leads
console.log('\n[4/5] Swedish businesses:');
const seFile = join(HOME, 'swedish-leads', 'leads.csv');
const seRecords = readCSV(seFile);
if (seRecords) {
  const before = totalImported;
  processRows(seRecords, (row) => ({
    name: row['Company Name'] || '',
    first_name: '',
    last_name: '',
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
  }), 'allabolag', 'swedish_businesses', 'SE');
  console.log(`  Swedish leads: +${(totalImported - before).toLocaleString()}`);
}

// 5. Contractor-leads originals
console.log('\n[5/5] Contractor-leads originals:');
const clFile = join(HOME, 'contractor-leads', 'leads.csv');
const clRecords = readCSV(clFile);
if (clRecords) {
  const before = totalImported;
  processRows(clRecords, (row) => ({
    name: row['Business Name'] || row.name || '',
    first_name: '',
    last_name: '',
    phone: row['Phone'] || row.phone || '',
    phone_digits: (row['Phone'] || row.phone || '').replace(/\D/g, ''),
    email: '',
    website: row['Website'] || row.website || '',
    business_name: row['Business Name'] || row.name || '',
    category: row['Search Term'] || row.category || 'contractor',
    address: row['Address'] || row.address || '',
    city: row['City'] || row.city || '',
    state: row['State'] || row.state || '',
    rating: parseFloat(row['Rating'] || row.rating) || null,
    reviews: parseInt(row['Review Count'] || row.reviews) || null,
    source_url: '',
  }), 'google_maps', 'contractors', 'US');
  console.log(`  contractor-leads/leads.csv: +${(totalImported - before).toLocaleString()}`);
}

// Final stats
console.log(`\n=== Import Complete ===`);
console.log(`Total imported: ${totalImported.toLocaleString()}`);
console.log(`Total skipped:  ${totalSkipped.toLocaleString()}`);
console.log(`Unique phones:  ${seenPhones.size.toLocaleString()}`);

// Verify
const count = db.prepare('SELECT COUNT(*) as c FROM leads').get();
const industries = db.prepare('SELECT industry, COUNT(*) as c FROM leads GROUP BY industry').all();
console.log(`\nDB verification:`);
console.log(`  Total rows in DB: ${count.c.toLocaleString()}`);
console.log(`  By industry:`);
industries.forEach(r => console.log(`    ${r.industry}: ${r.c.toLocaleString()}`));

db.close();
