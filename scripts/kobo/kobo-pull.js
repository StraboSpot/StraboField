#!/usr/bin/env node
/**
 * Bring edits made on KoboToolbox into src/assets/forms. For each mapped form changed on Kobo since the last
 * sync (see kobo-lib.js), the Kobo content is written into the local file: Kobo's rows in Kobo's order,
 * with every field Kobo didn't change kept as the local file had it, so git shows only the edit. Review and
 * commit the result like any other change to the forms.
 *
 * A form changed only locally is left for kobo-push.js, and one changed on both sides, or that differs with
 * no record of the last sync, is a conflict: it is skipped unless named with --forms and --overwrite, which
 * writes the Kobo copy over the local one.
 *
 * It lists the forms to pull first and asks before writing them. --apply writes them without asking.
 *
 *   npm run kobo:pull               list what would be pulled, then ask
 *   --forms memo.json,sample.json   only these mapped forms
 *   --overwrite                     with --forms: write those Kobo copies over the local ones whatever changed
 */

const {SYNC_STATUS, askToApply, compareForms, getAsset, getFingerprint, getSyncStatus, isIdentical, readAccounts,
  readFormMap, readLocalForms, readSyncState, toLocalForm, writeLocalForm, writeSyncState} = require('./kobo-lib');

const args = process.argv.slice(2);
let isApply = args.includes('--apply');
const isOverwrite = args.includes('--overwrite');
const formsArgIndex = args.indexOf('--forms');
const onlyForms = formsArgIndex === -1 ? undefined : args[formsArgIndex + 1].split(',');

const main = async () => {
  const accounts = readAccounts();
  const {forms: formMap} = readFormMap();
  const syncState = readSyncState();
  if (isOverwrite && !onlyForms) throw Error('--overwrite needs --forms naming the forms to overwrite.');
  const localForms = Object.fromEntries(readLocalForms().map(({file, form}) => [file, form]));
  let problemCount = 0;
  let pulledCount = 0;

  console.log(isApply ? 'Applying changes.\n' : 'Checking what would be pulled. Nothing is changed yet.\n');

  for (const [file, entry] of Object.entries(formMap)) {
    if (onlyForms && !onlyForms.includes(file)) continue;
    if (!entry.uid) continue;
    const account = accounts.find(a => a.label === entry.account);
    if (!account) throw Error(`form-map.json: ${file} names account "${entry.account}", which is not in secrets.json`);
    try {
      const {content = {}} = await getAsset(account, entry.uid);
      const status = getSyncStatus(localForms[file], content, syncState[file]);
      if (status === SYNC_STATUS.IN_SYNC) continue;
      if (status !== SYNC_STATUS.KOBO_CHANGED && !isOverwrite) {
        const next = status === SYNC_STATUS.LOCAL_CHANGED ? 'run kobo-push.js' : 'conflict: see kobo-status.js';
        console.log(`${file}: skipped, ${status} (${next})`);
        continue;
      }
      const pulled = toLocalForm(localForms[file], content);
      if (!isIdentical(compareForms(pulled, content))) {
        problemCount++;
        console.log(`${file}: PROBLEM: the converted form still differs from Kobo's, so it was not written`);
        continue;
      }
      pulledCount++;
      if (isApply) {
        writeLocalForm(file, pulled);
        syncState[file] = getFingerprint(pulled);
        writeSyncState(syncState);
      }
      console.log(`${file}: ${status === SYNC_STATUS.KOBO_CHANGED ? 'pull' : `overwrite (${status})`}`
        + (isApply ? ' done' : ''));
    }
    catch (err) {
      problemCount++;
      console.log(`${file}: FAILED ${err.message}`);
    }
  }

  console.log(pulledCount ? `\n${pulledCount} form(s)${isApply ? ' pulled: review them with git diff' : ' to pull'}.`
    : '\nNothing to pull.');
  if (problemCount) {
    console.log(`${problemCount} problem(s).`);
    process.exit(1);
  }
  return pulledCount;
};

const run = async () => {
  const pulledCount = await main();
  if (isApply || !pulledCount) return;
  if (await askToApply()) {
    isApply = true;
    console.log('');
    await main();
  }
};

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
