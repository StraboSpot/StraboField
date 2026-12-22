import RNFS from 'react-native-fs';
import {useSelector} from 'react-redux';

import useDevice from '../../services/device/useDevice';
import {APP_DIRECTORIES} from '../../services/files/directories.constants';
import {getDeviceIdHeader} from '../../services/network/serverRequests.helpers';
import {EXPERIMENTAL_PATHS, STRABO_APIS} from '../../services/network/urls.constants';
import useServerRequests from '../../services/network/useServerRequests';

// Each experiment's PDF is kept beside a file holding when the experiment was last changed on the server, so the PDF
// can be opened offline and found out of date online
const getPDFPath = experimentId => APP_DIRECTORIES.EXPERIMENTAL + experimentId + '.pdf';
const getPDFInfoPath = experimentId => APP_DIRECTORIES.EXPERIMENTAL + experimentId + '.json';

const readJSON = async (path) => {
  try {
    return await RNFS.exists(path) ? JSON.parse(await RNFS.readFile(path, 'utf8')) : undefined;
  }
  catch (err) {
    console.error('Error reading', path, err);
    return undefined;
  }
};

const useExperimental = () => {
  /* Data Hooks */

  const {encoded_login} = useSelector(state => state.user);
  const {endpoint, isSelected} = useSelector(state => state.connections.databaseEndpoint);
  const {isConnected, isInternetReachable} = useSelector(state => state.connections.isOnline);
  const {doesDeviceDirectoryExist, downloadAndSaveMap} = useDevice();
  const {getExperimentalProject} = useServerRequests();

  /* Derived Variables */

  const domain = endpoint && isSelected ? endpoint : STRABO_APIS.STRABO;

  /* Internal Functions */

  const downloadExperimentPDF = async (experimentLink, modifiedTimestamp) => {
    const url = `${domain}${EXPERIMENTAL_PATHS.EXPERIMENT}${experimentLink.pkey}/pdf`;
    await doesDeviceDirectoryExist(APP_DIRECTORIES.EXPERIMENTAL);
    // Downloaded beside the saved copy and moved over it only once complete, so a failed download leaves it whole
    const tempPath = getPDFPath(experimentLink.pkey) + '.download';
    try {
      await downloadAndSaveMap({
        fromUrl: url,
        toFile: tempPath,
        headers: {'Authorization': 'Basic ' + encoded_login, ...getDeviceIdHeader(url)},
      });
      if (await RNFS.exists(getPDFPath(experimentLink.pkey))) await RNFS.unlink(getPDFPath(experimentLink.pkey));
      await RNFS.moveFile(tempPath, getPDFPath(experimentLink.pkey));
      await RNFS.writeFile(getPDFInfoPath(experimentLink.pkey),
        JSON.stringify({modified_timestamp: modifiedTimestamp}), 'utf8');
    }
    finally {
      if (await RNFS.exists(tempPath)) await RNFS.unlink(tempPath);
    }
  };

  // When the experiment was last changed on the server, from its project's list of experiments. Offline, or if that
  // can't be fetched, it is when it was last changed as of linking.
  const getServerModifiedTimestamp = async (experimentLink) => {
    if (!(isConnected && isInternetReachable)) return experimentLink.modified_timestamp;
    try {
      const project = await getExperimentalProject(experimentLink.project_pkey);
      return project?.experiments?.find(experiment => experiment.pkey === experimentLink.pkey)?.modified_timestamp
        ?? experimentLink.modified_timestamp;
    }
    catch (err) {
      console.error('Error checking for a newer StraboExperimental experiment', err);
      return experimentLink.modified_timestamp;
    }
  };

  /* Exported Functions */

  const doesExperimentPDFExist = experimentId => RNFS.exists(getPDFPath(experimentId));

  // Download an experiment's PDF if it isn't on the device, or is older than the experiment on the server, and give
  // back the PDF to open. A saved copy is still opened if its update fails.
  const downloadExperimentPDFIfMissingOrOutdated = async (experimentLink) => {
    const hasSavedCopy = await doesExperimentPDFExist(experimentLink.pkey);
    const savedInfo = hasSavedCopy ? await readJSON(getPDFInfoPath(experimentLink.pkey)) : undefined;
    const modifiedTimestamp = await getServerModifiedTimestamp(experimentLink);
    if (!hasSavedCopy || !savedInfo?.modified_timestamp || modifiedTimestamp > savedInfo.modified_timestamp) {
      try {
        await downloadExperimentPDF(experimentLink, modifiedTimestamp);
      }
      catch (err) {
        if (!hasSavedCopy) throw err;
        console.error('Error updating StraboExperimental experiment PDF', err);
      }
    }
    return getExperimentPDFDoc(experimentLink);
  };

  const exportExperimentPDF = async (doc) => {
    await doesDeviceDirectoryExist(APP_DIRECTORIES.EXPERIMENTAL_EXPORTS);
    const destination = APP_DIRECTORIES.EXPERIMENTAL_EXPORTS + doc.name + '.pdf';
    if (await RNFS.exists(destination)) await RNFS.unlink(destination);
    await RNFS.copyFile(doc.file.uri, destination);
    console.log('Exported StraboExperimental experiment PDF to', destination);
  };

  // An experiment's PDF saved on the device, as MicroProjectPDFOverlay opens it. Its name is also the exported
  // file's name, so it holds no path separators.
  const getExperimentPDFDoc = experimentLink => ({
    id: experimentLink.pkey,
    platform: ['ios', 'android'],
    label: 'StraboExperimentalExperiment',
    name: getExperimentLabel(experimentLink).replace(/[/\\:]/g, '_'),
    file: {uri: getPDFPath(experimentLink.pkey)},
  });

  const getExperimentLabel = experiment => experiment.experiment_id || `Experiment ${experiment.pkey}`;

  return {
    doesExperimentPDFExist,
    downloadExperimentPDFIfMissingOrOutdated,
    exportExperimentPDF,
    getExperimentLabel,
  };
};

export default useExperimental;
