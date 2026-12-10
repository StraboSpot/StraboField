import {Base64} from 'js-base64';
import {useDispatch, useStore} from 'react-redux';

import useSignIn from './useSignIn';
import {hasUnsentChanges} from '../../services/files/syncConflicts.helpers';
import useDownload from '../../services/files/useDownload';
import {setLoadingStatus} from '../home/home.slice';

const CREDENTIALS_STORAGE_KEY = 'strabofield-web-credentials';  // Also written by index.html

const useAutoLogIn = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const store = useStore();

  const {initializeDownload} = useDownload();
  const {signIn} = useSignIn();

  /* Internal Functions */

  // The temporary login strabospot.org passes in the URL grants the whole account until it expires, so it is moved out
  // of the address bar, where a copied link would carry it, into this tab's sessionStorage, where a reload finds it.
  // index.html does the same before the bundle loads, so this usually finds it already stored.
  const takeCredentials = (url) => {
    const credentialsInUrl = url.match(/[?&]credentials=([^&#]+)/)?.[1];
    if (!credentialsInUrl) return window.sessionStorage.getItem(CREDENTIALS_STORAGE_KEY);
    try {
      window.sessionStorage.setItem(CREDENTIALS_STORAGE_KEY, credentialsInUrl);
      // Edited as text: the link puts its parameters after the "#" route, out of reach of URL.searchParams
      const urlWithoutCredentials = url.replace(/([?&])credentials=[^&#]*(&?)/,
        (match, separator, nextSeparator) => nextSeparator ? separator : '');
      window.history.replaceState(window.history.state, '', urlWithoutCredentials);
    }
    catch (err) {
      console.warn('Could not move the credentials out of the address bar. Leaving them there.', err);
    }
    return credentialsInUrl;
  };

  // The project saved in this browser is kept rather than downloaded again when it is the one asked for, saved by the
  // user signing in, and has changes the server doesn't have yet, as a download would put the server's copy over them.
  // The sync that runs as it opens sends them and brings down what is new on the server, and a conflict shows in the
  // status bar. A copy saved by an earlier version, which sent each change as it was made, is gone by now (see the
  // project and Spot migrations in ConfigureStore), so what is saved here never looks unsent when it isn't.
  const isKeepingSavedProject = (projectId, savedEmail, email) => {
    const state = store.getState();
    return !!projectId && String(state.project.project?.id) === String(projectId)
      && savedEmail?.toLowerCase() === email.toLowerCase() && hasUnsentChanges(state);
  };

  const loadProjectWeb = async (projectId, newEncodedLogin) => {
    try {
      await initializeDownload({id: projectId}, newEncodedLogin);
      dispatch(setLoadingStatus({view: 'home', bool: false}));
    }
    catch (err) {
      console.error('Error loading project', err);
      // No modal here: rethrowing sends Routes.web to AuthenticationErrorSplashScreen, which replaces the whole
      // tree, so anything opened now would flash for a frame and vanish. That splash is the report the user sees.
      dispatch(setLoadingStatus({view: 'home', bool: false}));
      throw err;
    }
  };

  /* Exported Functions */

  const autoLogIn = async () => {
    console.log('Performing Auto Login...');

    // Read off the raw URL: URLSearchParams would turn a "+" in the Base64 credentials into a space
    const url = new URL(window.location).href;
    const credentialsEncoded = takeCredentials(url);
    const projectIdRegEx = new RegExp('[?&]' + 'projectid' + '=([^&]+).*$');
    const projectId = url.match(projectIdRegEx)?.[1];
    if (!credentialsEncoded) throw Error('Credentials not found.');

    const credentials = Base64.decode(credentialsEncoded);
    const email = credentials.split('*****')[0];
    const password = credentials.split('*****')[1];
    console.log('Got Project Id:', projectId);
    // Read before signing in, which saves the profile of the user signing in over it
    const savedEmail = store.getState().user.email;
    await signIn(email, password);
    if (isKeepingSavedProject(projectId, savedEmail, email)) {
      console.log('Keeping the saved project, which has changes not yet sent');
      dispatch(setLoadingStatus({view: 'home', bool: false}));
      return;
    }
    const newEncodedLogin = Base64.encode(email + ':' + password);
    await loadProjectWeb(projectId, newEncodedLogin);
  };

  return {
    autoLogIn,
  };
};

export default useAutoLogIn;
