import {Linking, Platform} from 'react-native';

import {useSelector} from 'react-redux';

import {
  deleteRequest,
  getDeviceIdHeader,
  getRequest,
  handleAuthenticationError,
  postFormDataRequest,
  postRequest,
  timeoutPromise,
} from './serverRequests.helpers';
import {EXPERIMENTAL_PATHS, MACROSTRAT_PATHS, MICRO_PATHS, SAMPLES_PATHS, STRABO_APIS} from './urls.constants';
import {userAgent} from './userAgent.constants';
import {DELETION_TYPE} from '../../modules/project/projects.slice';
import {MISSING_STRABO_USER_ID_MESSAGE} from '../../modules/samples/samples.constants';
import {toError} from '../../shared/helpers';
import alert from '../../shared/ui/alert';

const ROCKD_IMAGE_TIMEOUT = 300000;
// An image goes up whole on what can be a weak field connection, so it gets as long as a dataset's Spots
const IMAGE_UPLOAD_TIMEOUT = 300000;

const useServerRequests = () => {
  /* Data Hooks */

  const {encoded_login} = useSelector(state => state.user);
  const {endpoint, isSelected} = useSelector(state => state.connections.databaseEndpoint);

  /* Derived Variables */

  // URL Helpers
  const {CHECKINS, SPOT_CHECKIN, SPOT_CONVERSION, LOGIN, PHOTOS, REDIRECT_URI} = MACROSTRAT_PATHS;
  const baseUrl = endpoint && isSelected ? endpoint : STRABO_APIS.DB;
  const domain = endpoint && isSelected ? endpoint : STRABO_APIS.STRABO;
  const tilehost = STRABO_APIS.TILE_HOST;

  /* Internal Functions */

  const basicAuth = (token = encoded_login) => ({type: 'basic', token});

  const getImageBaseUrl = () => isSelected ? baseUrl.replace('/db', '/pi/') : `${STRABO_APIS.STRABO}/pi/`;

  /* Exported Functions */

  const addDatasetToProject = (projectId, datasetId) =>
    postRequest(`${baseUrl}/projectDatasets/${projectId}`, {id: datasetId}, basicAuth());

  const authenticateUser = (username, password) => {
    const authUrl = baseUrl.slice(0, baseUrl.lastIndexOf('/'));
    return postRequest(`${authUrl}/userAuthenticate`, {email: username, password: password}, null);
  };

  const deleteAccount = login => deleteRequest(`${baseUrl}${STRABO_APIS.ACCOUNT}`, basicAuth(login));

  // Deletes its Spots with it, recording no deletion of it or them (server sync tests 25 and 27), so a copy sent later
  // brings it back unless the delete is recorded through recordProjectDeletions too (test 36)
  const deleteDataset = datasetId => deleteRequest(`${baseUrl}/dataset/${datasetId}`, basicAuth());

  // Records no deletion, so a copy of the Spot sent later brings it back, however old (server sync test 14), unless the
  // delete is recorded through recordProjectDeletions too (test 32). Accepts a Spot the server never had, which
  // DELETE /feature doesn't. Takes {spotId, project, datasets}, and sets the project's and datasets' timestamps to the
  // ones sent.
  const deleteDatasetSpot = body => postRequest(`${baseUrl}/projectdatasetdeletespot`, body, basicAuth());

  const deleteProfileImage = login => deleteRequest(`${baseUrl}/profileimage`, basicAuth(login));

  const getDatasets = (projectId, encodedLogin) =>
    getRequest(`${baseUrl}/projectDatasets/${projectId}`, basicAuth(encodedLogin));

  const getDatasetSpots = (datasetId, encodedLogin) =>
    getRequest(`${baseUrl}/datasetSpots/${datasetId}`, basicAuth(encodedLogin));

  // The ids and modified_timestamps of a dataset's Spots: {id, modified_timestamp, spots: [{id, modified_timestamp}]}
  const getDatasetSpotTimestamps = (datasetId, encodedLogin) =>
    getRequest(`${baseUrl}/datasetSpotTimestamps/${datasetId}`, basicAuth(encodedLogin));

  const getImage = async (imageId) => {
    try {
      const response = await getRequest(`${getImageBaseUrl()}${imageId}`, basicAuth(), {responseType: 'blob'});
      return response.status === 200 ? response.blob() : null;
    }
    catch (err) {
      console.error('Error Getting Image', err);
      return null;
    }
  };

  //MacroStrat API
  const convertSpotToMacrostrat = (spot) => {
    return postRequest(SPOT_CONVERSION, spot, null, {});
  };

  // Rockd takes the token as a query parameter here
  const getCheckinFromRockd = (checkinId, token) => (
    getRequest(`${CHECKINS}?${new URLSearchParams({checkin_id: checkinId, token}).toString()}`)
  );

  const getMacrostratData = (location) => {
    const params = {lng: location.coords[0].toFixed(4), lat: location.coords[1].toFixed(4)};
    return getRequest(`https://macrostrat.org/api/v2/mobile/point?${new URLSearchParams(params).toString()}`, null);
  };

  const openMacrostratLogin = async () => {
    try {
      await Linking.openURL(`${LOGIN}?redirect_uri=${encodeURIComponent(REDIRECT_URI)}`);
    }
    catch (err) {
      console.error('Error opening Rockd login', err);
      alert('Error opening Rockd login', err.toString());
    }
  };

  const postCheckinToRockd = (spotCheckIn) => {
    return postRequest(SPOT_CHECKIN, spotCheckIn, null, {});
  };

  // Posting a check-in with its checkin_id replaces that check-in, so this takes the whole check-in
  const updateCheckinInRockd = checkin => postRequest(SPOT_CHECKIN, checkin, null, {});

  // type and id come from the check-in response's photos: 'checkin' for the cover, 'obs' for each observation
  const postCheckinImageToRockd = (type, id, imageBase64, token) => {
    const body = {token, type, id, image: `data:image/jpg;base64,${imageBase64}`};
    return postRequest(PHOTOS, body, null, {}, ROCKD_IMAGE_TIMEOUT);
  };

  // Tells the server a prepared project's package is installed, which sets its installed_version in the profile.
  // Only the status matters: the body is not read, so a reply that is not JSON cannot fail an install that worked.
  const postPreparedProjectInstalled = async (id, version) => {
    const response = await postRequest(`${baseUrl}/projectPackage/${id}/installed`, JSON.stringify({version}),
      basicAuth(), {'Content-Type': 'application/json'});
    if (!response.ok) throw new Error(`Server answered ${response.status} when marking the package installed.`);
  };

  // A public endpoint, so no auth - but through getRequest like everything else, for its timeout and the
  // User-Agent identifying the app.
  const getMyMapsBbox = mapUrl => getRequest(mapUrl);

  // A StraboExperimental project with its experiments, each naming the sample it was run on by sample_strabo_id
  const getExperimentalProject = projectId =>
    getRequest(`${domain}${EXPERIMENTAL_PATHS.PROJECT}${projectId}`, basicAuth());

  const getMyExperimentalProjects = () => getRequest(`${domain}${EXPERIMENTAL_PATHS.MY_PROJECTS}`, basicAuth());

  const getMyMicroProjects = () => getRequest(`${domain}${MICRO_PATHS.MY_PROJECTS}`, basicAuth());

  // The samples API sits beside /db on the same server, so a custom endpoint gets it too
  const getSamplesBaseUrl = () => baseUrl.replace(/\/db\/?$/, '');

  // Leave out the samples already in Field, so only the Micro and Experimental samples are offered to link
  const getMySamples = () => getRequest(
    `${getSamplesBaseUrl()}${SAMPLES_PATHS.MY_SAMPLES}?omit=field&include_subsystem_flags=1`, basicAuth());

  // A page on the website, given as a path such as /samples/1/2, opened signed in to the user's account. The
  // server swaps a one-time token, good for about a minute, for a session and then goes on to next, which it only
  // follows to a path on the site. Without a token (signed out, offline, or none given back) it is the page itself,
  // which asks the user to sign in. A 401 still brings up the sign-in-again modal, as any request does.
  const getSignedInWebUrl = async (path) => {
    // The website sits beside /db, as the samples API does
    const webUrl = getSamplesBaseUrl();
    try {
      const {token} = await postRequest(`${baseUrl}/webLoginToken`, {}, basicAuth()) ?? {};
      if (token) return `${webUrl}/auto_login?token=${encodeURIComponent(token)}&next=${encodeURIComponent(path)}`;
    }
    catch (err) {
      console.warn('Could not get a web login token, so the page will ask the user to sign in', err);
    }
    return webUrl + path;
  };

  const getMyProjects = () => getRequest(`${baseUrl}/myProjects`, basicAuth());

  // The kinds of delete the server records (DELETION_TYPE), which grew over time: a server answers 400 to one it
  // doesn't know. One from before it named them records memos, tags and Spots taken out of tags.
  const getProjectDeletionTypes = async (projectId) => {
    const res = await getRequest(`${baseUrl}/projectDeletions/${projectId}`, basicAuth());
    return res?.types ?? [DELETION_TYPE.MEMO, DELETION_TYPE.TAG, DELETION_TYPE.TAG_SPOT];
  };

  const getProfile = encodedLogin => getRequest(`${baseUrl}/profile`, basicAuth(encodedLogin));

  const getProfileImage = async (encodedLogin) => {
    try {
      const response = await getRequest(`${baseUrl}/profileimage`, basicAuth(encodedLogin), {responseType: 'blob'});
      return response.status === 200 ? response.blob() : null;
    }
    catch (err) {
      console.error('Error Getting Profile Image', err);
      return null;
    }
  };

  const getProfileImageURL = () => `${baseUrl}/profileimage`;

  const getProject = (projectId, encodedLogin) =>
    getRequest(`${baseUrl}/project/${projectId}`, basicAuth(encodedLogin));

  // Each image in the project's datasets and memos, with the modified_timestamp its file was uploaded with: a string,
  // "" if uploaded without one, or null if the file was never uploaded. A project with no images answers null.
  const getProjectImages = async (projectId) => {
    const res = await getRequest(`${baseUrl}/projectImages/${projectId}`, basicAuth());
    return res?.images ?? [];
  };

  // Some of a dataset's Spots, as getDatasetSpots gives them all. Those not in the dataset are left out without an
  // error, and over 1000 ids is a 400 (server sync test 39).
  const getSomeDatasetSpots = (datasetId, spotIds, encodedLogin) =>
    postRequest(`${baseUrl}/datasetSpotTimestamps/${datasetId}`, {ids: spotIds}, basicAuth(encodedLogin));

  // Without the owner's userpkey, a sample shared by a collaborator is a 404
  const getStraboSample = async (id, ownerId, encodedLogin) => {
    if (!ownerId) throw Error(MISSING_STRABO_USER_ID_MESSAGE);
    return getRequest(`${getSamplesBaseUrl()}${SAMPLES_PATHS.SAMPLE}${encodeURIComponent(id)}?owner=${encodeURIComponent(ownerId)}`,
      basicAuth(encodedLogin));
  };

  const getTileBaseUrl = () => isSelected ? endpoint.replace('/db', '/strabotiles') : tilehost;

  const getTilesFromHost = async (url) => {
    const response = await timeoutPromise(fetch(url));
    return response.json();
  };

  // Sets the Spot, both datasets and the project to the timestamp sent. A Spot the server never had is a 404.
  const moveSpotToDataset = (spotId, datasetId, modifiedTimestamp) => postRequest(`${baseUrl}/moveSpotToDataset`,
    {dataset_id: datasetId, modified_timestamp: modifiedTimestamp, spot_id: spotId}, basicAuth());

  // Records the deletes sent, so a later upload carrying an older copy of one leaves it out, and forgets the restored
  // ones' deletes, which it does first. Tags, memos and templates are taken out of the project at once. A Spot or
  // dataset is not: they are deleted through deleteDatasetSpot and deleteDataset. At most 1000 items. Answers
  // {recorded, refused: [{id, reason, type}], removed, restored}. Takes {deletions: [{deleted_at, id, type}],
  // restored: [{id, type}]}.
  const recordProjectDeletions = (projectId, body) =>
    postRequest(`${baseUrl}/projectDeletions/${projectId}`, body, basicAuth());

  const registerUser = (newAccountInfo) => {
    const registerUrl = baseUrl.slice(0, baseUrl.lastIndexOf('/'));
    return postRequest(`${registerUrl}/userRegister`, {
      first_name: newAccountInfo.firstName.value,
      last_name: newAccountInfo.lastName.value,
      email: newAccountInfo.email.value,
      password: newAccountInfo.password.value,
      confirm_password: newAccountInfo.confirmPassword.value,
    }, null);
  };

  const testCustomMapUrl = async (mapURL) => {
    try {
      const response = await fetch(mapURL, {headers: getDeviceIdHeader(mapURL)});
      return response.ok;
    }
    catch (err) {
      console.error('Error Testing Custom Map URL', err);
      return false;
    }
  };

  const updateDataset = dataset => postRequest(`${baseUrl}/dataset`, dataset, basicAuth());

  // Prepared projects are the server's own list, so they are never sent back with the rest of the profile
  const updateProfile = ({prepared_projects, ...data}) => postRequest(`${baseUrl}/profile`, data, basicAuth());

  // Given the timestamp the server's copy is expected to have, the server saves the project only while it has it, and
  // answers {code, Error} otherwise: 'changed', 'missing', or 'future' for one stamped over a day ahead (server sync test
  // 37). A custom server isn't sent it, as one from before this check might store it with the project.
  const updateProject = (project, expectedTimestamp) => {
    const body = expectedTimestamp && !isSelected ? {...project, expected_modified_timestamp: expectedTimestamp} : project;
    return postRequest(`${baseUrl}/project`, body, basicAuth());
  };

  // Adds or updates the Spots sent, leaving the dataset's others as they are, and turns down an older copy of one. Takes
  // {project: {...project, datasets: [{...dataset, spots}]}}. A project of only an id and modified_timestamp leaves the
  // server's as it is, and any other loses the fields it is sent without (server sync tests 6 and 38). Answers
  // with what it was sent and what it turned down, refused: [{code, id, modified_timestamp, type}]. A large dataset can
  // outrun the helpers' one-minute default on a slow connection.
  const updateProjectDatasetsSpots = body =>
    postRequest(`${baseUrl}/projectdatasetsspots`, body, basicAuth(), {}, 300000);

  // onProgress, if given, is called with how much of the file has gone up, from 0 to 1, as it goes
  const uploadImage = (formdata, isProfileImage, onProgress) => {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.upload.addEventListener('progress', (event) => {
        if (event.total > 0) onProgress?.(event.loaded / event.total);
      });
      const url = `${baseUrl}${isProfileImage ? '/profileImage' : '/image'}`;
      // Only a 2xx stored the file. A gateway timeout, a file too large or a server error used to count as uploaded.
      xhr.addEventListener('load', () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response);
        else if (xhr.status === 401) handleAuthenticationError(url, basicAuth()).catch(reject);
        else if (xhr.status === 413) reject(new Error('The image is too large for the server to accept.'));
        else reject(new Error(`The server answered ${xhr.status} and did not save the image.`));
      });
      xhr.addEventListener('error', (err) => {
        console.error('Error Uploading Image', err);
        reject(new Error('The image could not be sent. Check the connection and try again.'));
      });
      // Without one, a connection that stalls leaves the upload waiting for good
      xhr.timeout = IMAGE_UPLOAD_TIMEOUT;
      xhr.addEventListener('timeout', () => reject(new Error('The image upload timed out.')));
      xhr.open('POST', url);
      xhr.setRequestHeader('Content-Type', 'multipart/form-data');
      xhr.setRequestHeader('Authorization', `Basic ${encoded_login}`);
      Object.entries(getDeviceIdHeader(url)).forEach(([name, value]) => xhr.setRequestHeader(name, value));
      //xhr.setRequestHeader('User-Agent', userAgent);

      //User-Agent is a forbidden header in the browser Fetch API — the browser sets it automatically and does not allow JavaScript to override it.
      if (Platform.OS !== 'web') xhr.setRequestHeader('User-Agent', userAgent);

      xhr.send(formdata);
    });
  };

  const uploadWebImage = formData => postFormDataRequest(`${baseUrl}/image`, formData, basicAuth());

  const verifyImagesExistence = imageIdsArray => postRequest(`${baseUrl}/verifyImages/`, imageIdsArray, basicAuth());

  const zipURLStatus = async (zipId) => {
    try {
      const response = await timeoutPromise(fetch(`${getTileBaseUrl()}/asyncstatus/${zipId}`));
      const json = await response.json();
      if (json.error) throw Error(json.error);
      return json;
    }
    catch (err) {
      console.error('Error in zipURLStatus', err);
      throw toError(err);
    }
  };

  return {
    addDatasetToProject,
    authenticateUser,
    deleteAccount,
    deleteDataset,
    deleteDatasetSpot,
    deleteProfileImage,
    getDatasets,
    getDatasetSpots,
    getDatasetSpotTimestamps,
    getImage,
    getCheckinFromRockd,
    getMacrostratData,
    openMacrostratLogin,
    getMyMapsBbox,
    getExperimentalProject,
    getMyExperimentalProjects,
    getMyMicroProjects,
    getMyProjects,
    getMySamples,
    getProfile,
    getProfileImage,
    getProfileImageURL,
    getProject,
    getProjectDeletionTypes,
    getProjectImages,
    getSignedInWebUrl,
    getSomeDatasetSpots,
    getStraboSample,
    getTileBaseUrl,
    getTilesFromHost,
    moveSpotToDataset,
    convertSpotToMacrostrat,
    postCheckinImageToRockd,
    postCheckinToRockd,
    postPreparedProjectInstalled,
    recordProjectDeletions,
    registerUser,
    testCustomMapUrl,
    updateCheckinInRockd,
    updateDataset,
    updateProfile,
    updateProject,
    updateProjectDatasetsSpots,
    uploadImage,
    uploadWebImage,
    verifyImagesExistence,
    zipURLStatus,
  };
};

export default useServerRequests;
