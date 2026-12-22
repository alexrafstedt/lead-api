#!/usr/bin/env node
/**
 * Import new industries: trucking, legal, insurance, accountants, pest control, more realtors.
 * Writes directly to local D1 SQLite file.
 *
 * Usage: node scripts/import-new-industries.mjs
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

// Load existing phone digits to skip dupes
console.log('Loading existing phone digits for dedup...');
const existingPhones = new Set();
const phoneRows = db.prepare('SELECT phone_digits FROM leads WHERE phone_digits IS NOT NULL AND phone_digits != \'\'').all();
for (const r of phoneRows) existingPhones.add(r.phone_digits);
console.log(`  ${existingPhones.size.toLocaleString()} existing phones loaded\n`);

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
  if (!existsSync(filePath)) { console.log(`  NOT FOUND: ${filePath}`); return null; }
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
    console.log(`  Parse error: ${e.message.slice(0, 100)}`);
    return null;
  }
}

function processRows(records, mapFn, source, industry, country) {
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
    }

    batch.push({
      name: mapped.name || '',
      first_name: mapped.first_name || '',
      last_name: mapped.last_name || '',
      phone: mapped.phone || '',
      phone_digits: digits,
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

    if (batch.length >= 5000) {
      insertMany(batch);
      imported += batch.length;
      totalImported += batch.length;
      process.stdout.write(`    ${totalImported.toLocaleString()} total imported...\r`);
      batch.length = 0;
    }
  }

  if (batch.length > 0) {
    insertMany(batch);
    imported += batch.length;
    totalImported += batch.length;
  }
  totalSkipped += skipped;
  return imported;
}

console.log('=== LeadAPI — New Industries Import ===\n');

// ——————— 1. TRUCKING ———————
console.log('[1/8] Trucking — Owner Operators:');
const truckingDir = join(HOME, 'Downloads', 'Trucking Leads');
const ownerOps = readCSV(join(truckingDir, 'owner_operators_MOBILE_ONLY.csv'));
if (ownerOps) {
  const n = processRows(ownerOps, (r) => ({
    name: r.legal_name || r.dba_name || '',
    first_name: (r.officer_1 || '').split(/\s+/)[0] || '',
    last_name: (r.officer_1 || '').split(/\s+/).slice(1).join(' ') || '',
    phone: r.cell_phone || r.phone || '',
    phone_digits: (r.cell_phone || r.phone || '').replace(/\D/g, ''),
    email: r.email || '',
    website: '',
    business_name: r.legal_name || '',
    category: 'Owner-operator',
    address: r.street || '',
    city: r.city || '',
    state: r.state || '',
    rating: null,
    reviews: null,
    employees: r.total_drivers || '',
    revenue: '',
    source_url: '',
  }), 'fmcsa', 'trucking', 'US');
  console.log(`  owner_operators_MOBILE_ONLY.csv: +${n.toLocaleString()}`);
}

console.log('[2/8] Trucking — Fleet Companies:');
const fleets = readCSV(join(truckingDir, 'trucking_MOBILE_ONLY.csv'));
if (fleets) {
  const n = processRows(fleets, (r) => ({
    name: r.legal_name || r.dba_name || '',
    first_name: (r.officer_1 || '').split(/\s+/)[0] || '',
    last_name: (r.officer_1 || '').split(/\s+/).slice(1).join(' ') || '',
    phone: r.cell_phone || r.phone || '',
    phone_digits: (r.cell_phone || r.phone || '').replace(/\D/g, ''),
    email: r.email || '',
    website: '',
    business_name: r.legal_name || '',
    category: 'Trucking company',
    address: r.street || '',
    city: r.city || '',
    state: r.state || '',
    rating: null,
    reviews: null,
    employees: r.total_drivers || '',
    revenue: '',
    source_url: '',
  }), 'fmcsa', 'trucking', 'US');
  console.log(`  trucking_MOBILE_ONLY.csv: +${n.toLocaleString()}`);
}

// ——————— 2. ATTORNEYS ———————
console.log('\n[3/8] Attorneys — NY Bar:');
const nyAttorneys = readCSV(join(HOME, 'lead-finder/downloads/ny-attorneys/ny_attorneys.csv'));
if (nyAttorneys) {
  const n = processRows(nyAttorneys, (r) => ({
    name: `${r['First Name'] || ''} ${r['Last Name'] || ''}`.trim(),
    first_name: r['First Name'] || '',
    last_name: r['Last Name'] || '',
    phone: r['Phone Number'] || '',
    phone_digits: (r['Phone Number'] || '').replace(/\D/g, ''),
    email: '',
    website: '',
    business_name: r['Company Name'] || '',
    category: 'Attorney',
    address: r['Street 1'] || '',
    city: r['City'] || '',
    state: r['State'] || '',
    rating: null,
    reviews: null,
    source_url: '',
  }), 'ny_bar', 'legal', 'US');
  console.log(`  ny_attorneys.csv: +${n.toLocaleString()}`);
}

console.log('[3b/8] Attorneys — Overture specialty lawyers:');
const lawyerDir = join(HOME, 'lead-finder/downloads/lawyers');
for (const file of ['overture_personal-injury-lawyers.csv', 'overture_family-law-lawyers.csv', 'overture_estate-planning-lawyers.csv', 'overture_ssdi-lawyers.csv']) {
  const records = readCSV(join(lawyerDir, file));
  if (!records) continue;
  const cat = file.replace('overture_', '').replace('.csv', '').replace(/-/g, ' ').replace(/^\w/, c => c.toUpperCase());
  const n = processRows(records, (r) => ({
    name: r.business_name || '',
    first_name: '',
    last_name: '',
    phone: r.phone || '',
    phone_digits: (r.phone || '').replace(/\D/g, ''),
    email: r.email || '',
    website: r.website || '',
    business_name: r.business_name || '',
    category: cat,
    address: '',
    city: r.city || '',
    state: r.state || '',
    rating: null,
    reviews: null,
    source_url: '',
  }), 'overture_maps', 'legal', 'US');
  console.log(`  ${file}: +${n.toLocaleString()}`);
}

// ——————— 3. INSURANCE AGENTS ———————
console.log('\n[4/8] Insurance Agents — National (wave2):');
const insDir = join(HOME, 'lead-pipeline/insurance-agents');
const nationalIns = readCSV(join(insDir, 'wave2/US_life_agents_ALL_MOBILE_2026-11.csv'));
if (nationalIns) {
  const n = processRows(nationalIns, (r) => ({
    name: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
    first_name: r.first_name || '',
    last_name: r.last_name || '',
    phone: r.phone || '',
    phone_digits: (r.phone || '').replace(/\D/g, ''),
    email: r.email || '',
    website: '',
    business_name: r.business_name || '',
    category: 'Life insurance agent',
    address: '',
    city: r.city || '',
    state: r.state || '',
    rating: null,
    reviews: null,
    source_url: '',
  }), 'state_doi', 'insurance', 'US');
  console.log(`  US_life_agents_ALL_MOBILE_2026-11.csv: +${n.toLocaleString()}`);
}

console.log('[4b/8] Insurance Agents — FL:');
const flIns = readCSV(join(insDir, 'fl_agents_MOBILE_ONLY.csv'));
if (flIns) {
  const n = processRows(flIns, (r) => ({
    name: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
    first_name: r.first_name || '',
    last_name: r.last_name || '',
    phone: r.phone || '',
    phone_digits: (r.phone || '').replace(/\D/g, ''),
    email: r.email || '',
    website: '',
    business_name: r.business_name || '',
    category: 'Insurance agent',
    address: '',
    city: r.city || '',
    state: r.state || '',
    rating: null,
    reviews: null,
    source_url: '',
  }), 'state_doi', 'insurance', 'US');
  console.log(`  fl_agents_MOBILE_ONLY.csv: +${n.toLocaleString()}`);
}

console.log('[4c/8] Insurance Agents — FL Medicare:');
const flMedicare = readCSV(join(insDir, 'fl_medicare_MOBILE_ONLY.csv'));
if (flMedicare) {
  const n = processRows(flMedicare, (r) => ({
    name: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
    first_name: r.first_name || '',
    last_name: r.last_name || '',
    phone: r.phone || '',
    phone_digits: (r.phone || '').replace(/\D/g, ''),
    email: r.email || '',
    website: '',
    business_name: r.business_name || '',
    category: 'Medicare agent',
    address: '',
    city: r.city || '',
    state: r.state || '',
    rating: null,
    reviews: null,
    source_url: '',
  }), 'state_doi', 'insurance', 'US');
  console.log(`  fl_medicare_MOBILE_ONLY.csv: +${n.toLocaleString()}`);
}

console.log('[4d/8] Insurance Agents — Mississippi Life:');
const msLife = readCSV(join(HOME, 'lead-finder/mississippi-life-2026-12-01.csv'));
if (msLife) {
  const n = processRows(msLife, (r) => ({
    name: `${r['First Name'] || ''} ${r['Last Name'] || ''}`.trim(),
    first_name: r['First Name'] || '',
    last_name: r['Last Name'] || '',
    phone: r['Phone'] || '',
    phone_digits: (r['Phone'] || '').replace(/\D/g, ''),
    email: '',
    website: '',
    business_name: '',
    category: 'Life insurance agent',
    address: r['Address 1'] || '',
    city: r['City'] || '',
    state: r['State'] || '',
    rating: null,
    reviews: null,
    source_url: '',
  }), 'state_doi', 'insurance', 'US');
  console.log(`  mississippi-life-2026-12-01.csv: +${n.toLocaleString()}`);
}

// ——————— 4. ACCOUNTANTS ———————
console.log('\n[5/8] Accountants:');
const accFile = join(HOME, 'lead-pipeline/accountants/us_accountants_directory/us_accountants_ALL.csv');
const accountants = readCSV(accFile);
if (accountants) {
  const n = processRows(accountants, (r) => ({
    name: r['Business Name'] || '',
    first_name: '',
    last_name: '',
    phone: r['Phone'] || '',
    phone_digits: (r['Phone'] || '').replace(/\D/g, ''),
    email: r['Email'] || '',
    website: r['Website'] || '',
    business_name: r['Business Name'] || '',
    category: r['Directory Category'] || 'Accountant',
    address: r['Address'] || '',
    city: r['City'] || '',
    state: r['State'] || '',
    rating: null,
    reviews: null,
    source_url: '',
  }), 'overture_maps', 'accountants', 'US');
  console.log(`  us_accountants_ALL.csv: +${n.toLocaleString()}`);
}

// ——————— 5. PEST CONTROL ———————
console.log('\n[6/8] Pest Control:');
const pestDir = join(HOME, 'lead-pipeline/pest-control');
for (const file of ['fl_pest_control_ALL_with_linetype.csv', 'tx_pest_control_ALL_with_linetype.csv']) {
  const records = readCSV(join(pestDir, file));
  if (!records) continue;
  const n = processRows(records, (r) => ({
    name: r.business_name || '',
    first_name: '',
    last_name: '',
    phone: r.phone || '',
    phone_digits: (r.phone || '').replace(/\D/g, ''),
    email: r.email || '',
    website: r.website || '',
    business_name: r.business_name || '',
    category: 'Pest control',
    address: r.street || '',
    city: r.city || '',
    state: r.state || '',
    rating: null,
    reviews: null,
    source_url: '',
  }), 'state_license', 'home_services', 'US');
  console.log(`  ${file}: +${n.toLocaleString()}`);
}

// ——————— 6. MORE REALTORS (lead-pipeline) ———————
console.log('\n[7/8] Realtors — Brokerage new agents:');
const brokerNew = readCSV(join(HOME, 'lead-pipeline/real-estate-agents/BROKERAGE_NEW_MOBILE_ONLY.csv'));
if (brokerNew) {
  const n = processRows(brokerNew, (r) => ({
    name: r.full_name || `${r.first_name || ''} ${r.last_name || ''}`.trim(),
    first_name: r.first_name || '',
    last_name: r.last_name || '',
    phone: r.mobile || '',
    phone_digits: (r.mobile || '').replace(/\D/g, ''),
    email: r.email || '',
    website: r.profile_url || '',
    business_name: r.brokerage || '',
    category: 'Real estate agent',
    address: '',
    city: r.office_city || '',
    state: r.state || r.office_state || '',
    rating: null,
    reviews: null,
    source_url: r.profile_url || '',
  }), 'brokerage_scrape', 'realtors', 'US');
  console.log(`  BROKERAGE_NEW_MOBILE_ONLY.csv: +${n.toLocaleString()}`);
}

console.log('[7b/8] Realtors — State agents:');
const stateAgents = readCSV(join(HOME, 'lead-pipeline/real-estate-agents/ALL_agents_MOBILE_ONLY.csv'));
if (stateAgents) {
  const n = processRows(stateAgents, (r) => ({
    name: r.full_name || `${r.first_name || ''} ${r.last_name || ''}`.trim(),
    first_name: r.first_name || '',
    last_name: r.last_name || '',
    phone: r.mobile || '',
    phone_digits: (r.mobile || '').replace(/\D/g, ''),
    email: r.email || '',
    website: r.profile_url || '',
    business_name: r.brokerage || '',
    category: 'Real estate agent',
    address: '',
    city: r.office_city || '',
    state: r.state || r.office_state || '',
    rating: null,
    reviews: null,
    source_url: r.profile_url || '',
  }), 'state_license', 'realtors', 'US');
  console.log(`  ALL_agents_MOBILE_ONLY.csv: +${n.toLocaleString()}`);
}

// ——————— 7. FL NEW LLCs (accountant prospects) ———————
console.log('\n[8/8] FL New LLC Owners:');
const llcFile = join(HOME, 'lead-pipeline/accountants/fl_new_llcs_WITH_CONTACT.csv');
const llcs = readCSV(llcFile);
if (llcs) {
  const n = processRows(llcs, (r) => ({
    name: r.owner_name || r.business_name || '',
    first_name: r.owner_first || '',
    last_name: '',
    phone: r.phone || '',
    phone_digits: (r.phone || '').replace(/\D/g, ''),
    email: r.email || '',
    website: r.website || '',
    business_name: r.business_name || '',
    category: 'New LLC owner',
    address: r.owner_address || r.business_address || '',
    city: r.owner_city || r.business_city || '',
    state: r.owner_state || 'FL',
    rating: null,
    reviews: null,
    source_url: r.sunbiz_url || '',
  }), 'sunbiz', 'small_business', 'US');
  console.log(`  fl_new_llcs_WITH_CONTACT.csv: +${n.toLocaleString()}`);
}

// ——————— FINAL STATS ———————
console.log(`\n=== Import Complete ===`);
console.log(`New records imported: ${totalImported.toLocaleString()}`);
console.log(`Skipped (dupes/invalid): ${totalSkipped.toLocaleString()}`);
console.log(`Total unique phones: ${existingPhones.size.toLocaleString()}`);

const count = db.prepare('SELECT COUNT(*) as c FROM leads').get();
const industries = db.prepare('SELECT industry, COUNT(*) as c FROM leads GROUP BY industry ORDER BY c DESC').all();
console.log(`\nDB verification:`);
console.log(`  Total rows in DB: ${count.c.toLocaleString()}`);
console.log(`  By industry:`);
industries.forEach(r => console.log(`    ${r.industry}: ${r.c.toLocaleString()}`));

db.close();
