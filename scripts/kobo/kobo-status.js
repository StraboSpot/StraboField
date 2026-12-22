#!/usr/bin/env node
/**
 * Compare the forms in src/assets/forms with their copies on KoboToolbox and say, for each, which side has
 * changed since the last sync. Nothing on KoboToolbox or in src/ is changed. Accounts, the form map and the
 * sync record are described in kobo-lib.js; a form whose two copies match is recorded as synced.
 *
 * Every form on every account is downloaded to kobo-downloads/<label>/<uid>.json (gitignored) as a
 * backup, and a report of what matches and what differs is written to kobo-downloads/report.md.
 *
 *   node scripts/kobo/kobo-status.js
 */

const fs = require('fs');
const path = require('path');

const {DOWNLOADS_DIR, SYNC_STATUS, compareForms, downloadAccount, getFingerprint, getKoboState, getSyncStatus,
  readAccounts, readFormMap, readLocalForms, readSyncState, writeSyncState} = require('./kobo-lib');

const describeComparison = (comparison) => {
  const lines = [];
  Object.entries(comparison).forEach(([part, {onlyLocal, onlyKobo, changed, isReordered}]) => {
    if (onlyLocal.length) lines.push(`- ${part}: only local (${onlyLocal.length}): ${onlyLocal.join(', ')}`);
    if (onlyKobo.length) lines.push(`- ${part}: only on Kobo (${onlyKobo.length}): ${onlyKobo.join(', ')}`);
    if (isReordered) lines.push(`- ${part}: same rows in a different order`);
    const byField = {};
    changed.forEach(change => (byField[change.field] = byField[change.field] || []).push(change));
    Object.entries(byField).forEach(([field, changes]) => {
      lines.push(`- ${part}: \`${field}\` differs on ${changes.length} row(s)`);
      changes.slice(0, 5).forEach(c => lines.push(
        `  - ${c.key}: local ${JSON.stringify(c.local)} / Kobo ${JSON.stringify(c.kobo)}`));
      if (changes.length > 5) lines.push(`  - …and ${changes.length - 5} more`);
    });
  });
  return lines;
};

const main = async () => {
  const accounts = readAccounts();
  const localForms = readLocalForms();
  const {forms: formMap} = readFormMap();
  const syncState = readSyncState();
  const koboForms = [];
  for (const account of accounts) {
    console.log(`Downloading forms from ${account.label} (${account.server})…`);
    const details = await downloadAccount(account);
    details.forEach(detail => koboForms.push({account: account.label, detail}));
    console.log(`  ${details.length} form(s)`);
  }

  const mappedUids = new Set();
  const report = ['# KoboToolbox form status', '', `Generated ${new Date().toISOString()}`, ''];
  const summary = Object.fromEntries([...Object.values(SYNC_STATUS), 'not on Kobo'].map(status => [status, 0]));

  localForms.forEach(({file, form}) => {
    const entry = formMap[file];
    const match = entry?.uid && koboForms.find(({account, detail}) => account === entry.account
      && detail.uid === entry.uid);
    if (entry?.uid && !match) console.warn(`form-map.json: ${file} → ${entry.account} ${entry.uid} was not downloaded`);
    report.push(`## ${file}`, '');
    if (!match) {
      summary['not on Kobo']++;
      report.push(entry ? `Not on Kobo yet (to be created on ${entry.account}).` : 'Not in form-map.json.', '');
      return;
    }
    const {account, detail} = match;
    mappedUids.add(detail.uid);
    const status = getSyncStatus(form, detail.content || {}, syncState[file]);
    if (status === SYNC_STATUS.IN_SYNC) syncState[file] = getFingerprint(form);
    summary[status]++;
    const nameNote = detail.name === entry.name ? '' : ` (to be renamed "${entry.name}")`;
    const where = `**${account}** · "${detail.name}"${nameNote} · uid \`${detail.uid}\` · owner ${detail.owner__username}`
      + ` · modified ${detail.date_modified} · ${getKoboState(detail)}`;
    if (status === SYNC_STATUS.IN_SYNC) report.push(`${where}: ${status}`);
    else report.push(`${where}: **${status}**`, ...describeComparison(compareForms(form, detail.content || {})));
    report.push('');
  });

  const unmapped = koboForms.filter(({detail}) => !mappedUids.has(detail.uid));
  report.push('## Kobo forms with no local file', '');
  if (unmapped.length === 0) report.push('None.');
  unmapped.forEach(({account, detail}) => report.push(
    `- **${account}** · "${detail.name}" · uid \`${detail.uid}\` · owner ${detail.owner__username}`
    + ` · modified ${detail.date_modified} · ${getKoboState(detail)}`));

  fs.mkdirSync(DOWNLOADS_DIR, {recursive: true});
  fs.writeFileSync(path.join(DOWNLOADS_DIR, 'report.md'), report.join('\n') + '\n');
  writeSyncState(syncState);
  console.log(`\n${localForms.length} local form(s):`);
  Object.entries(summary).filter(([, count]) => count).forEach(([status, count]) => console.log(`  ${count} ${status}`));
  console.log(`${unmapped.length} Kobo form(s) with no local file.`);
  console.log(`Report: ${path.join(DOWNLOADS_DIR, 'report.md')}`);
};

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
