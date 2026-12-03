// Reads a field-camp test account's prepared project and uploaded data from the StraboSpot server, so the
// prepared-project flows can check what the app told the server. Read-only: it never writes to the server.
//
// env: ACCOUNT, PASSWORD, CHECK (one of below), NOTE (for uploaded); PREPARED_ID only if the account has several
//   profile        sets output.pp = {id, version, installedVersion, projectId, projectName, folderName, isNewer}
//   not-installed  fails unless the server has no installed version for the account
//   installed      fails unless the installed version is the package's current version
//   newer          fails unless the account installed an older version than the current one
//   uploaded       fails unless a Spot of the camp project on the server has NOTE in its notes;
//                  sets output.serverTagCount and output.serverSpotCount

const base64 = (text) => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < text.length; i += 3) {
    const a = text.charCodeAt(i), b = text.charCodeAt(i + 1), c = text.charCodeAt(i + 2);
    const n = (a << 16) | ((b || 0) << 8) | (c || 0);
    out += chars[(n >> 18) & 63] + chars[(n >> 12) & 63]
      + (isNaN(b) ? '=' : chars[(n >> 6) & 63]) + (isNaN(c) ? '=' : chars[n & 63]);
  }
  return out;
};

const BASE_URL = 'https://strabospot.org/db';
const headers = {Authorization: 'Basic ' + base64(ACCOUNT + ':' + PASSWORD)};
// An env var a flow doesn't pass is not defined at all here, rather than undefined
const preparedId = typeof PREPARED_ID === 'undefined' ? '' : PREPARED_ID;
const check = typeof CHECK === 'undefined' ? 'profile' : CHECK;
const note = typeof NOTE === 'undefined' ? '' : NOTE;

const getJson = (path) => {
  const response = http.get(BASE_URL + path, {headers: headers});
  if (response.status !== 200) throw new Error(`GET ${path} answered ${response.status}`);
  return json(response.body);
};

// Same as getPackageFolderName in the app: the folder the package is saved as under Projects on Device
const getFolderName = (name, version) => (name + '_' + version).replace(/[^A-Za-z0-9_-]+/g, '_');

const profile = getJson('/profile');
const preparedProjects = profile.prepared_projects || [];
if (!preparedId && preparedProjects.length > 1) {
  throw new Error(`${ACCOUNT} has ${preparedProjects.length} prepared projects; pass PREPARED_ID to pick one`);
}
const prepared = preparedId ? preparedProjects.find(p => p.id === preparedId) : preparedProjects[0];
if (!prepared) throw new Error(`${ACCOUNT} has no prepared project ${preparedId}`);
const {version, installed_version: installedVersion} = prepared.package;
const projectName = prepared.project_name || prepared.title;

output.pp = {
  folderName: getFolderName(projectName, version),
  id: prepared.id,
  installedVersion: installedVersion || '',
  isNewer: !!installedVersion && installedVersion !== version,
  projectId: String(prepared.project_id),
  projectName: projectName,
  version: version,
};
console.log(`${ACCOUNT}: ${prepared.id} version ${version}, installed ${installedVersion || 'never'}`);

if (check === 'not-installed' && installedVersion) {
  throw new Error(`Expected ${ACCOUNT} to have no installed version, but it has ${installedVersion}`);
}
if (check === 'installed' && installedVersion !== version) {
  throw new Error(`Expected installed version ${version}, but the server has ${installedVersion || 'none'}`);
}
if (check === 'newer' && !output.pp.isNewer) {
  throw new Error(`${ACCOUNT} has no older version installed (installed ${installedVersion || 'none'}, current`
    + ` ${version}). Use an account that installed an earlier package, or rebuild the package on the website.`);
}
if (check === 'uploaded') {
  const project = getJson('/project/' + output.pp.projectId);
  output.serverTagCount = (project.tags || []).length;
  let spots = [];
  getJson('/projectDatasets/' + output.pp.projectId).datasets.forEach((dataset) => {
    spots = spots.concat(getJson('/datasetSpots/' + dataset.id).features || []);
  });
  output.serverSpotCount = spots.length;
  if (!spots.some(spot => (spot.properties.notes || '').includes(note))) {
    throw new Error(`No Spot of ${projectName} on the server has the note "${note}" (${spots.length} Spots)`);
  }
  console.log(`Server copy: ${spots.length} Spots, ${output.serverTagCount} tags`);
}
