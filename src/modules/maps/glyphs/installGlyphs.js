import * as Sentry from '@sentry/react-native';
import RNFS from 'react-native-fs';

import {GLYPH_FONTSTACK} from './glyphs.constants';
import {OPEN_SANS_REGULAR_GLYPHS} from '../../../assets/glyphs/openSansRegularGlyphs';
import {APP_DIRECTORIES} from '../../../services/files/directories.constants';

const getDecodedSize = base64 => base64.length * 3 / 4 - (base64.match(/[=]*$/)[0].length);

// Write the bundled Open Sans Regular glyph PBFs to disk so the map can render text labels from
// file:// with no network. Awaited from PersistGate's onBeforeLift so the files exist before the
// map mounts and requests them (issue #919). There is a file for every range (#1043), so one
// directory listing decides what to write; a file whose size differs from the bundled one (e.g.
// a range that was empty in an older build) is rewritten.
const installGlyphs = async () => {
  try {
    const fontDir = APP_DIRECTORIES.GLYPHS + GLYPH_FONTSTACK;
    if (!(await RNFS.exists(fontDir))) await RNFS.mkdir(fontDir);   // mkdir creates intermediate dirs
    const installedSizes = Object.fromEntries((await RNFS.readDir(fontDir)).map(file => [file.name, file.size]));
    for (const [range, base64] of Object.entries(OPEN_SANS_REGULAR_GLYPHS)) {
      const fileName = range + '.pbf';
      if (Number(installedSizes[fileName]) !== getDecodedSize(base64)) {
        await RNFS.writeFile(fontDir + '/' + fileName, base64, 'base64');
      }
    }
    console.log('Bundled glyphs installed at', fontDir);
  }
  catch (err) {
    // Swallow so a write failure can never hang app launch (onBeforeLift), but report it: a
    // missing glyph file makes the map fail to load its style, which drops every Spot layer.
    console.error('Error installing bundled glyphs', err);
    Sentry.captureException(err);
  }
};

export default installGlyphs;
