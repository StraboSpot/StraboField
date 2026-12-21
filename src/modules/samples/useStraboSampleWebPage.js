import {useEffect} from 'react';

import {useSelector} from 'react-redux';

import {LINK_STATUS, LINKED_ELSEWHERE_MESSAGE} from './samples.constants';
import {getStraboSampleFromResponse, isLinkedToFieldSpot, isLinkedToOtherFieldSpot} from './samples.helpers';
import {SAMPLES_PATHS} from '../../services/network/urls.constants';
import useServerRequests from '../../services/network/useServerRequests';
import {isEmpty, openUrl} from '../../shared/helpers';
import alert from '../../shared/ui/alert';
import {getDatasetOwnerId} from '../project/projects.helpers';
import useProject from '../project/useProject';
import useUserProfile from '../user/useUserProfile';

// A linked sample's page on the StraboSamples website, which can only be opened online
const useStraboSampleWebPage = () => {
  /* Data Hooks */

  const datasets = useSelector(state => state.project.datasets) || {};
  const isInternetReachable = useSelector(state => state.connections.isOnline.isInternetReachable);
  const projectOwnerId = useSelector(state => state.project.project?.owner_straboUserId);
  const sampleSpotIdsToUpload = useSelector(state => state.project.sampleSpotIdsToUpload) || [];
  const straboUserId = useSelector(state => state.user.straboUserId);

  const {getDatasetIdFromSpotId} = useProject();
  const {getSignedInWebUrl, getStraboSample} = useServerRequests();
  const {getStraboUserId} = useUserProfile();

  /* Side Effects */

  // The page's url needs the owner's id, which is the user's own when nothing older says otherwise
  useEffect(() => {
    if (isEmpty(straboUserId) && isInternetReachable) getStraboUserId();
  }, [straboUserId, isInternetReachable]);

  /* Logic Helpers */

  // StraboSamples knows a sample by its id and its owner's id. Only the user's own samples can be linked, and only in
  // their own dataset, so the owner is whoever owns the dataset holding the Spot - in a shared project, maybe not the
  // user. A dataset saved before the server sent its owner falls back to the project's, then to the user.
  const getSampleOwnerId = (spotId) => {
    const ownerId = getDatasetOwnerId(datasets[getDatasetIdFromSpotId(spotId)], projectOwnerId);
    return isEmpty(ownerId) ? straboUserId : ownerId;
  };

  /* Exported Functions */

  // The page's url, or undefined while offline or before the owner is known. The server knows the link by the Spot
  // holding the sample: a rich sample's own, or the parent of a sample kept on it.
  const getStraboSampleUrl = (strabosamplesId, spotId) => {
    const ownerId = getSampleOwnerId(spotId);
    return !isEmpty(strabosamplesId) && isInternetReachable && !isEmpty(ownerId)
      ? `${SAMPLES_PATHS.WEB_SAMPLE}${encodeURIComponent(ownerId)}/${encodeURIComponent(strabosamplesId)}`
      : undefined;
  };

  // Whether the server has the link yet, which it only does once the Spot holding the sample has been uploaded:
  // 'uploaded', 'notUploaded', or 'elsewhere' when it has the link on a different Field sample's Spot, which only one
  // can hold. Another user's sample came down from the server already linked, and the samples API won't show it to a
  // collaborator even where the web page will, so it isn't asked.
  const getLinkStatus = async (strabosamplesId, spotId) => {
    const ownerId = getSampleOwnerId(spotId);
    if (String(ownerId) !== String(straboUserId)) return LINK_STATUS.UPLOADED;
    const strabosample = getStraboSampleFromResponse(await getStraboSample(strabosamplesId, ownerId)) ?? {};
    if (isLinkedToFieldSpot(strabosample, spotId)) return LINK_STATUS.UPLOADED;
    return isLinkedToOtherFieldSpot(strabosample, spotId) ? LINK_STATUS.ELSEWHERE : LINK_STATUS.NOT_UPLOADED;
  };

  // Whether the Spot holding the sample has been edited since it was last uploaded, so the page would show it as it was
  const getHasChangesToUpload = spotId => sampleSpotIdsToUpload.includes(spotId);

  // Open the page signed in, as IGSN Data does, after asking the server whether it knows the link yet rather than land
  // on a page that doesn't show it. The sign-in token is good for one use within about a minute, so it is only asked
  // for once the page is about to open.
  const openStraboSampleWebPage = async (strabosamplesId, spotId) => {
    const sampleUrl = getStraboSampleUrl(strabosamplesId, spotId);
    if (!sampleUrl) return;
    if (getHasChangesToUpload(spotId)) {
      alert('Changes Not Uploaded', 'This sample has changes that haven\'t been uploaded yet, so the web page won\'t'
        + ' show them. Upload the project, then try again.');
      return;
    }
    try {
      const linkStatus = await getLinkStatus(strabosamplesId, spotId);
      if (linkStatus === LINK_STATUS.ELSEWHERE) {
        alert('Linked to Another Sample', LINKED_ELSEWHERE_MESSAGE);
        return;
      }
      if (linkStatus === LINK_STATUS.NOT_UPLOADED) {
        alert('Link Not Uploaded', 'This sample\'s link to StraboSamples hasn\'t been uploaded yet. Upload the'
          + ' project, then try again.');
        return;
      }
    }
    catch (err) {
      console.error('Error checking the sample on StraboSamples', err);
      alert('Uh Oh!', 'Could not check this sample on StraboSamples. Please try again.');
      return;
    }
    try {
      const samplePath = `${SAMPLES_PATHS.WEB_SAMPLE_PATH}${encodeURIComponent(getSampleOwnerId(spotId))}/`
        + encodeURIComponent(strabosamplesId);
      await openUrl(await getSignedInWebUrl(samplePath));
    }
    catch (err) {
      console.error('Can\'t open URL', err);
      alert('Uh Oh!', `Can not open the url ${sampleUrl}`);
    }
  };

  return {
    getHasChangesToUpload: getHasChangesToUpload,
    getLinkStatus: getLinkStatus,
    getStraboSampleUrl: getStraboSampleUrl,
    openStraboSampleWebPage: openStraboSampleWebPage,
  };
};

export default useStraboSampleWebPage;
