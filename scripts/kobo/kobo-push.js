#!/usr/bin/env node
/**
 * Make KoboToolbox match the forms in src/assets/forms, as mapped in scripts/kobo/form-map.json (see
 * kobo-lib.js). For each mapped form changed locally since the last sync it writes the local content over
 * the Kobo copy, and for every mapped form it renames the Kobo form to its mapped name and leaves it
 * deployed with the latest version. A mapped form with no uid yet is created, and its new uid is written
 * back to form-map.json.
 *
 * A form changed on Kobo is left for kobo-pull.js, and one changed on both sides, or that differs with no
 * record of the last sync, is a conflict: it is skipped unless named with --forms and --overwrite, which
 * writes the local copy over the Kobo one.
 *
 * A form mapped with `"skipDeploy": true` keeps whatever deployment it has: Kobo refuses to deploy some forms
 * the app handles fine, such as one whose logic refers to a field on another tab.
 *
 * With --archive it also archives every other form the account itself owns, so on Kobo "deployed" means
 * StraboField uses the form and "archived" means it doesn't. A draft is deployed first, since Kobo only
 * archives deployed forms. Forms shared in from other users and accounts in `accountsLeftAlone` are never
 * touched.
 *
 * It lists the changes first and asks before making them. --apply makes them without asking. Run
 * kobo-status.js first: it saves a backup of every form to kobo-downloads/.
 *
 *   npm run kobo:push                                   list the changes, then ask
 *   node scripts/kobo/kobo-push.js --archive            and archive the unused ones
 *   --forms memo.json,sample.json   only these mapped forms
 *   --overwrite                     with --forms: write those local copies over Kobo whatever changed there
 *   --archive-uids uid1,uid2        only archive these forms
 */

const {SYNC_STATUS, askToApply, compareForms, getAsset, getFingerprint, getKoboState, getSyncStatus, getUsername,
  isIdentical, readAccounts, readFormMap, readLocalForms, readSyncState, request, toKoboContent, writeFormMap,
  writeSyncState} = require('./kobo-lib');

const args = process.argv.slice(2);
let isApply = args.includes('--apply');
const isArchive = args.includes('--archive');
const isOverwrite = args.includes('--overwrite');
const getListArg = (flag) => {
  const i = args.indexOf(flag);
  return i === -1 ? undefined : args[i + 1].split(',');
};
const onlyForms = getListArg('--forms');
const onlyArchiveUids = getListArg('--archive-uids');

// Leaves the form deployed and serving its latest version
const deployLatest = async (account, uid) => {
  const asset = await getAsset(account, uid);
  if (!asset.has_deployment) await request(account, 'POST', `/api/v2/assets/${uid}/deployment/`, {active: true});
  else if (!asset.deployment__active || asset.deployed_version_id !== asset.version_id) {
    await request(account, 'PATCH', `/api/v2/assets/${uid}/deployment/`, {active: true, version_id: asset.version_id});
  }
};

const archive = async (account, asset) => {
  if (!asset.has_deployment) await request(account, 'POST', `/api/v2/assets/${asset.uid}/deployment/`, {active: true});
  await request(account, 'PATCH', `/api/v2/assets/${asset.uid}/deployment/`, {active: false});
};

const pushForm = async (account, file, entry, localForm, lastSynced) => {
  const changes = [];
  let uid = entry.uid;
  if (!uid) {
    changes.push(`create "${entry.name}"`);
    if (isApply) {
      const created = await request(account, 'POST', '/api/v2/assets/',
        {asset_type: 'survey', content: toKoboContent(localForm), name: entry.name});
      uid = created.uid;
    }
  }
  else {
    const asset = await getAsset(account, uid);
    const status = getSyncStatus(localForm, asset.content || {}, lastSynced);
    if (status !== SYNC_STATUS.IN_SYNC && status !== SYNC_STATUS.LOCAL_CHANGED && !isOverwrite) {
      const next = status === SYNC_STATUS.KOBO_CHANGED ? 'run kobo-pull.js' : 'conflict: see kobo-status.js';
      return {changes: [], skipped: `skipped, ${status} (${next})`};
    }
    const patch = {};
    if (status !== SYNC_STATUS.IN_SYNC) {
      changes.push(status === SYNC_STATUS.LOCAL_CHANGED ? 'write the local content' : `overwrite (${status})`);
      patch.content = toKoboContent(localForm, asset.content);
    }
    if (asset.name !== entry.name) {
      changes.push(`rename "${asset.name}" → "${entry.name}"`);
      patch.name = entry.name;
    }
    if (!entry.skipDeploy && getKoboState(asset) !== 'deployed') changes.push(`${getKoboState(asset)} → deployed`);
    if (isApply && Object.keys(patch).length) await request(account, 'PATCH', `/api/v2/assets/${uid}/`, patch);
  }
  if (!isApply) return {changes};

  // Kobo refuses to deploy some forms the app handles fine, such as one whose logic refers to a field on another
  // tab. The content is still saved, and it's what geologists edit, so that is a note rather than a failure.
  let note;
  try {
    if (!entry.skipDeploy) await deployLatest(account, uid);
  }
  catch (err) {
    note = `note: Kobo would not deploy it (${err.message.replace(/^.*?→ /, '').slice(0, 200)})`;
  }
  const result = await getAsset(account, uid);
  const problems = [];
  if (!isIdentical(compareForms(localForm, result.content || {}))) problems.push('content still differs');
  if (result.name !== entry.name) problems.push(`name is "${result.name}"`);
  if (!note && !entry.skipDeploy && (getKoboState(result) !== 'deployed' || result.deployed_version_id !== result.version_id)) {
    problems.push(`state is ${getKoboState(result)}, deployed version ${result.deployed_version_id} of ${result.version_id}`);
  }
  return {changes, uid, problems, note};
};

const main = async () => {
  const accounts = readAccounts();
  const formMap = readFormMap();
  const syncState = readSyncState();
  if (isOverwrite && !onlyForms) throw Error('--overwrite needs --forms naming the forms to overwrite.');
  const localForms = Object.fromEntries(readLocalForms().map(({file, form}) => [file, form]));
  const isLeftAlone = label => formMap.accountsLeftAlone.includes(label);
  const getAccount = label => accounts.find(account => account.label === label);
  let problemCount = 0;
  let plannedCount = 0;

  console.log(isApply ? 'Applying changes.\n' : 'Checking what would change. Nothing is changed yet.\n');

  for (const [file, entry] of Object.entries(formMap.forms)) {
    if (onlyForms && !onlyForms.includes(file)) continue;
    const account = getAccount(entry.account);
    if (!account) throw Error(`form-map.json: ${file} names account "${entry.account}", which is not in secrets.json`);
    if (isLeftAlone(entry.account)) throw Error(`form-map.json: ${file} is on ${entry.account}, an account left alone`);
    if (!localForms[file]) throw Error(`form-map.json: ${file} is not in src/assets/forms`);
    try {
      const {changes, uid, problems, skipped, note} = await pushForm(account, file, entry, localForms[file],
        syncState[file]);
      if (uid && uid !== entry.uid) {
        const {account: accountLabel, ...rest} = entry;
        formMap.forms[file] = {account: accountLabel, uid, ...rest};
        writeFormMap(formMap);
      }
      if (changes.length) plannedCount++;
      if (uid && !problems?.length) {
        syncState[file] = getFingerprint(localForms[file]);
        writeSyncState(syncState);
      }
      if (problems?.length) problemCount++;
      if (!changes.length && !skipped && !problems?.length && !note) continue;
      const status = skipped || (problems?.length ? `PROBLEM: ${problems.join('; ')}` : isApply ? 'done' : '')
        + (note ? ` (${note})` : '');
      console.log(`${file} (${entry.account}): ${changes.length ? changes.join(', ') : 'no change'} ${status}`.trim());
    }
    catch (err) {
      problemCount++;
      console.log(`${file} (${entry.account}): FAILED ${err.message}`);
    }
  }

  if (isArchive) {
    const mappedUids = new Set(Object.values(formMap.forms).map(entry => entry.uid));
    for (const account of accounts) {
      if (isLeftAlone(account.label)) continue;
      const username = await getUsername(account);
      const assets = [];
      let url = '/api/v2/assets/?format=json&q=asset_type:survey&limit=100';
      while (url) {
        const page = await request(account, 'GET', url);
        assets.push(...page.results);
        url = page.next;
      }
      const toArchive = assets.filter(asset => asset.owner__username === username && !mappedUids.has(asset.uid)
        && getKoboState(asset) !== 'archived' && (!onlyArchiveUids || onlyArchiveUids.includes(asset.uid)));
      for (const asset of toArchive) {
        plannedCount++;
        try {
          if (isApply) await archive(account, asset);
          const result = isApply ? getKoboState(await getAsset(account, asset.uid)) : 'archived';
          if (result !== 'archived') problemCount++;
          console.log(`archive ${account.label} "${asset.name}" (${asset.uid}): ${getKoboState(asset)} → ${result}`
            + (result === 'archived' ? '' : ' PROBLEM'));
        }
        catch (err) {
          problemCount++;
          console.log(`archive ${account.label} "${asset.name}" (${asset.uid}): FAILED ${err.message}`);
        }
      }
    }
  }

  if (problemCount) {
    console.log(`\n${problemCount} problem(s).`);
    process.exit(1);
  }
  return plannedCount;
};

const run = async () => {
  const plannedCount = await main();
  if (isApply) return;
  if (!plannedCount) {
    console.log('Nothing to push.');
    return;
  }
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
