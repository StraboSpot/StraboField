/**
 * Shared by kobo-status.js and kobo-push.js: the KoboToolbox accounts and API, the local forms, and the
 * comparison of a local form with its Kobo copy.
 *
 * Accounts are listed in secrets.json (gitignored) under `kobo_accounts`, each with its API token from
 * KoboToolbox's Account Settings → Security:
 *   "kobo_accounts": [
 *     {"label": "strabo", "token": "...", "server": "https://kf.kobotoolbox.org"}
 *   ]
 * `server` is optional and defaults to https://kf.kobotoolbox.org.
 *
 * scripts/kobo/form-map.json says which Kobo form holds each local form, keyed by the file's path under
 * src/assets/forms: the account label, the form's uid (left out until the form is created) and the name
 * it carries on Kobo, which follows what StraboField calls it. Kobo's own form ids (id_string) can't be
 * used for this: several forms share one. Accounts listed in `accountsLeftAlone` are never changed.
 *
 * scripts/kobo/sync-state.json records, for each form, a fingerprint of its content as of the last time
 * the two copies matched. Comparing each side with it tells which side has changed since: a form changed
 * only locally is pushed, one changed only on Kobo is pulled, and one changed on both is a conflict that
 * neither script resolves on its own.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const readline = require('readline/promises');

const ROOT = path.join(__dirname, '..', '..');
const FORMS_DIR = path.join(ROOT, 'src', 'assets', 'forms');
const DOWNLOADS_DIR = path.join(ROOT, 'kobo-downloads');
const FORM_MAP_PATH = path.join(__dirname, 'form-map.json');
const SYNC_STATE_PATH = path.join(__dirname, 'sync-state.json');
const DEFAULT_SERVER = 'https://kf.kobotoolbox.org';
const TRANSLATED_KEYS = ['label', 'hint', 'guidance_hint', 'constraint_message', 'required_message', 'media::image'];
const SELECT_TYPES = ['select_one', 'select_multiple', 'rank'];
const VERSION_ROW_NAME = /^_+version_+(\d+)?$/;

const readAccounts = () => {
  const secrets = JSON.parse(fs.readFileSync(path.join(ROOT, 'secrets.json'), 'utf8'));
  const accounts = secrets.kobo_accounts;
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw Error('secrets.json has no kobo_accounts list. See the top of scripts/kobo/kobo-lib.js for its shape.');
  }
  return accounts.map(account => ({...account, server: (account.server || DEFAULT_SERVER).replace(/\/$/, '')}));
};

const readFormMap = () => JSON.parse(fs.readFileSync(FORM_MAP_PATH, 'utf8'));

const writeFormMap = (formMap) => {
  const forms = Object.entries(formMap.forms).map(([file, entry]) => `    ${JSON.stringify(file)}: ${JSON.stringify(entry)
    .replace(/,"/g, ', "').replace(/":/g, '": ')}`);
  const accountsLeftAlone = JSON.stringify(formMap.accountsLeftAlone);
  fs.writeFileSync(FORM_MAP_PATH, `{\n  "accountsLeftAlone": ${accountsLeftAlone},\n  "forms": {\n${forms.join(',\n')}\n  }\n}\n`);
};

const request = async (account, method, url, body) => {
  const response = await fetch(url.startsWith('http') ? url : `${account.server}${url}`, {
    body: body && JSON.stringify(body),
    headers: {
      'Accept': 'application/json',
      'Authorization': `Token ${account.token}`,
      'Content-Type': 'application/json',
    },
    method,
  });
  const text = await response.text();
  if (!response.ok) throw Error(`${account.label}: ${method} ${url} → ${response.status} ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : {};
};

const getAsset = (account, uid) => request(account, 'GET', `/api/v2/assets/${uid}/?format=json`);

const getUsername = async account => (await request(account, 'GET', '/me/?format=json')).username;

const downloadAccount = async (account) => {
  const assets = [];
  let url = '/api/v2/assets/?format=json&q=asset_type:survey&limit=100';
  while (url) {
    const page = await request(account, 'GET', url);
    assets.push(...page.results);
    url = page.next;
  }
  const accountDir = path.join(DOWNLOADS_DIR, account.label);
  fs.mkdirSync(accountDir, {recursive: true});
  const details = [];
  for (const asset of assets) {
    const detail = await getAsset(account, asset.uid);
    fs.writeFileSync(path.join(accountDir, `${asset.uid}.json`), JSON.stringify(detail, null, 2));
    details.push(detail);
  }
  return details;
};

const readLocalForms = (dir = FORMS_DIR) => fs.readdirSync(dir, {withFileTypes: true}).flatMap((entry) => {
  const fullPath = path.join(dir, entry.name);
  if (entry.isDirectory()) return readLocalForms(fullPath);
  if (!entry.name.endsWith('.json')) return [];
  const form = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  return [{file: path.relative(FORMS_DIR, fullPath).replace(/\\/g, '/'), form}];
});

// Kobo calls a deployed form that has been switched off "archived"; a form never deployed is a draft
const getKoboState = (detail) => {
  if (!detail.has_deployment) return 'draft';
  return detail.deployment__active ? 'deployed' : 'archived';
};

// Puts a row from either side into one shape, so only real differences show
const normalizeRow = (row) => {
  const normalized = {};
  Object.entries(row).forEach(([key, value]) => {
    if (key.startsWith('$') || key === 'select_from_list_name') return;
    if (TRANSLATED_KEYS.includes(key) && Array.isArray(value)) value = value[0];
    if (value === null || value === undefined || value === '') return;
    if (key === 'order' && Number(value) === 0) return; // Kobo writes the first choice's 0, local files leave it out
    if (typeof value === 'string') value = value.replace(/\\n/g, '\n'); // Kobo keeps some line breaks as a literal \n
    normalized[key] = typeof value === 'string' ? value : JSON.stringify(value);
  });
  if (row.select_from_list_name) normalized.type = `${row.type} ${row.select_from_list_name}`;
  if (normalized.type) normalized.type = normalized.type.trim().replace(/^(begin|end) (group|repeat)$/, '$1_$2');
  if (!normalized.name && row.$autoname) normalized.name = row.$autoname;
  if (!normalized.name && row.$autovalue) normalized.name = row.$autovalue;
  if (['false', 'no', 'FALSE'].includes(normalized.required)) delete normalized.required;
  if (['true', 'yes', 'TRUE'].includes(normalized.required)) normalized.required = 'true';
  return normalized;
};

// A closing row has no name of its own, so it is named for the group it closes
const nameGroupEnds = (rows) => {
  const openGroups = [];
  return rows.map((row) => {
    if (/^begin_/.test(row.type)) openGroups.push(row.name);
    else if (/^end_/.test(row.type)) return {...row, name: `end of ${openGroups.pop()}`};
    return row;
  });
};

const normalizeForm = form => ({
  survey: nameGroupEnds((form.survey || []).map(normalizeRow).filter(row => !VERSION_ROW_NAME.test(row.name))),
  choices: (form.choices || []).map(normalizeRow),
});

const surveyKey = (row, i) => row.name || `${row.type}#${i}`;
const choiceKey = row => `${row.list_name}/${row.name}`;

const keyRows = (rows, getKey) => {
  const keyed = new Map();
  rows.forEach((row, i) => {
    let key = getKey(row, i);
    while (keyed.has(key)) key += '+';
    keyed.set(key, row);
  });
  return keyed;
};

const compareRows = (localRows, koboRows, getKey) => {
  const local = keyRows(localRows, getKey);
  const kobo = keyRows(koboRows, getKey);
  const onlyLocal = [...local.keys()].filter(key => !kobo.has(key));
  const onlyKobo = [...kobo.keys()].filter(key => !local.has(key));
  const changed = [...local.keys()].filter(key => kobo.has(key)).flatMap((key) => {
    const a = local.get(key);
    const b = kobo.get(key);
    const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(field => a[field] !== b[field]);
    return fields.map(field => ({key, field, local: a[field], kobo: b[field]}));
  });
  const sharedOrder = keys => keys.filter(key => local.has(key) && kobo.has(key));
  const isReordered = sharedOrder([...local.keys()]).join() !== sharedOrder([...kobo.keys()]).join();
  return {onlyLocal, onlyKobo, changed, isReordered};
};

const compareForms = (localForm, koboContent) => {
  const local = normalizeForm(localForm);
  const kobo = normalizeForm(koboContent);
  return {
    survey: compareRows(local.survey, kobo.survey, surveyKey),
    choices: compareRows(local.choices, kobo.choices, choiceKey),
  };
};

const isIdentical = comparison => Object.values(comparison).every(part => (
  !part.onlyLocal.length && !part.onlyKobo.length && !part.changed.length && !part.isReordered
));

// Writes a local row in Kobo's own shape, keeping the $kuid of the Kobo row it replaces so Kobo's history follows it
const toKoboRow = (row, kuid) => {
  const koboRow = {};
  Object.entries(row).forEach(([key, value]) => {
    if (key.startsWith('$') || value === '' || value === null || value === undefined) return;
    if (key === 'type') {
      const [type, listName] = value.trim().split(/\s+/);
      koboRow.type = type.replace(/^(begin|end) (group|repeat)$/, '$1_$2');
      if (SELECT_TYPES.includes(type) && listName) koboRow.select_from_list_name = listName;
    }
    else if (key === 'required' && [true, 'true', 'yes', 'TRUE'].includes(value)) koboRow.required = true;
    else if (key === 'required' && [false, 'false', 'no', 'FALSE'].includes(value)) koboRow.required = false;
    else if (TRANSLATED_KEYS.includes(key)) koboRow[key] = Array.isArray(value) ? value : [value];
    else koboRow[key] = value;
  });
  if (kuid) koboRow.$kuid = kuid;
  return koboRow;
};

// The $kuid of each Kobo row, keyed the same way the comparison keys rows
const getKuids = (rows, normalizedRows, getKey) => {
  const kuids = new Map();
  [...keyRows(normalizedRows, getKey).keys()].forEach((key, i) => rows[i]?.$kuid && kuids.set(key, rows[i].$kuid));
  return kuids;
};

const toKoboContent = (localForm, koboContent = {}) => {
  const surveyRows = (localForm.survey || []).filter(row => !VERSION_ROW_NAME.test(row.name));
  const koboSurvey = (koboContent.survey || []).filter(row => !VERSION_ROW_NAME.test(row.name || row.$autoname));
  const surveyKuids = getKuids(koboSurvey, normalizeForm({survey: koboSurvey}).survey, surveyKey);
  const choiceKuids = getKuids(koboContent.choices || [], normalizeForm(koboContent).choices, choiceKey);
  const surveyKeys = [...keyRows(normalizeForm({survey: surveyRows}).survey, surveyKey).keys()];
  const choiceKeys = [...keyRows(normalizeForm(localForm).choices, choiceKey).keys()];
  const survey = surveyRows.map((row, i) => toKoboRow(row, surveyKuids.get(surveyKeys[i])));
  const choices = (localForm.choices || []).map((row, i) => toKoboRow(row, choiceKuids.get(choiceKeys[i])));
  const translated = TRANSLATED_KEYS.filter(key => [...survey, ...choices].some(row => row[key]));
  return {
    schema: '1',
    survey,
    choices,
    settings: koboContent.settings && !Array.isArray(koboContent.settings) ? koboContent.settings : {},
    translated,
    translations: koboContent.translations || [null],
  };
};

// Reads a Kobo row in the local files' shape
const fromKoboRow = (row) => {
  const localRow = {};
  Object.entries(row).forEach(([key, value]) => {
    if (key.startsWith('$') || key === 'select_from_list_name') return;
    if (TRANSLATED_KEYS.includes(key) && Array.isArray(value)) value = value[0];
    if (value === null || value === undefined || value === '') return;
    if (typeof value === 'string') value = value.replace(/\\n/g, '\n');
    if (typeof value === 'boolean' || typeof value === 'number') value = String(value);
    localRow[key] = value;
  });
  if (row.select_from_list_name) localRow.type = `${row.type} ${row.select_from_list_name}`;
  const isGroupEnd = /^end_/.test(row.type);
  if (!localRow.name && !isGroupEnd && (row.$autoname || row.$autovalue)) localRow.name = row.$autoname || row.$autovalue;
  return localRow;
};

// Kobo's rows in Kobo's order, each written over the local row it matches so unchanged fields keep their local form
const mergeRows = (localRows, koboRows, normalize, getKey) => {
  const localByKey = new Map([...keyRows(normalize(localRows), getKey).entries()]
    .map(([key, normalized], i) => [key, {normalized, raw: localRows[i]}]));
  const koboByKey = keyRows(normalize(koboRows), getKey);
  const koboKeys = [...koboByKey.keys()];
  return koboRows.map((koboRow, i) => {
    const converted = fromKoboRow(koboRow);
    const local = localByKey.get(koboKeys[i]);
    if (!local) return converted;
    const merged = {...local.raw};
    const koboFields = koboByKey.get(koboKeys[i]);
    [...new Set([...Object.keys(local.normalized), ...Object.keys(koboFields)])]
      .filter(field => local.normalized[field] !== koboFields[field])
      .forEach((field) => {
        if (converted[field] === undefined) delete merged[field];
        else merged[field] = converted[field];
      });
    return merged;
  });
};

const toLocalForm = (localForm, koboContent) => {
  const withoutVersion = rows => (rows || []).filter(row => !VERSION_ROW_NAME.test(row.name || row.$autoname));
  const normalizeSurvey = rows => normalizeForm({survey: rows}).survey;
  const normalizeChoices = rows => normalizeForm({choices: rows}).choices;
  const pulled = {
    ...localForm,
    survey: mergeRows(withoutVersion(localForm.survey), withoutVersion(koboContent.survey), normalizeSurvey, surveyKey),
  };
  if (localForm.choices || koboContent.choices?.length) {
    pulled.choices = mergeRows(localForm.choices || [], koboContent.choices || [], normalizeChoices, choiceKey);
  }
  return pulled;
};

const writeLocalForm = (file, form) => {
  fs.writeFileSync(path.join(FORMS_DIR, file), JSON.stringify(form, null, 2) + '\n');
};

// A fingerprint of a form's content that is the same for two copies the comparison finds identical
const getFingerprint = (form) => {
  const sortKeys = row => Object.fromEntries(Object.entries(row).sort(([a], [b]) => a.localeCompare(b)));
  const {survey, choices} = normalizeForm(form);
  const canonical = JSON.stringify({survey: survey.map(sortKeys), choices: choices.map(sortKeys)});
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16);
};

const readSyncState = () => (fs.existsSync(SYNC_STATE_PATH) ? JSON.parse(fs.readFileSync(SYNC_STATE_PATH, 'utf8')) : {});

const writeSyncState = (syncState) => {
  const sorted = Object.fromEntries(Object.entries(syncState).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(SYNC_STATE_PATH, JSON.stringify(sorted, null, 2) + '\n');
};

const SYNC_STATUS = {
  IN_SYNC: 'in sync',
  LOCAL_CHANGED: 'changed locally',
  KOBO_CHANGED: 'changed on Kobo',
  BOTH_CHANGED: 'changed on both sides',
  NO_RECORD: 'differs, with no record of the last sync',
};

const getSyncStatus = (localForm, koboContent, lastSynced) => {
  const local = getFingerprint(localForm);
  const kobo = getFingerprint(koboContent);
  if (local === kobo) return SYNC_STATUS.IN_SYNC;
  if (!lastSynced) return SYNC_STATUS.NO_RECORD;
  if (kobo === lastSynced) return SYNC_STATUS.LOCAL_CHANGED;
  if (local === lastSynced) return SYNC_STATUS.KOBO_CHANGED;
  return SYNC_STATUS.BOTH_CHANGED;
};

// Asks in the terminal whether to make the listed changes; anything but yes, or no terminal to ask in, is a no
const askToApply = async () => {
  if (!process.stdin.isTTY) {
    console.log('\nNot asked to apply: no terminal to answer in. Run it again with --apply to make these changes.');
    return false;
  }
  const prompt = readline.createInterface({input: process.stdin, output: process.stdout});
  const answer = await prompt.question('\nApply these changes? (y/N) ');
  prompt.close();
  return /^y(es)?$/i.test(answer.trim());
};

module.exports = {
  DOWNLOADS_DIR,
  SYNC_STATUS,
  askToApply,
  compareForms,
  getFingerprint,
  getSyncStatus,
  readSyncState,
  toLocalForm,
  writeLocalForm,
  writeSyncState,
  downloadAccount,
  getAsset,
  getKoboState,
  getUsername,
  isIdentical,
  readAccounts,
  readFormMap,
  readLocalForms,
  request,
  toKoboContent,
  writeFormMap,
};
