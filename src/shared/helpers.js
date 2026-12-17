import {Linking, PixelRatio} from 'react-native';

import 'react-native-get-random-values';
import isEqual from 'fast-deep-equal';
import moment from 'moment/moment';

/* Internal Functions */

// return /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,4}$/
const emailValidator = val => /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/
  .test(val);

const equalToValidator = (val, checkValue) => val === checkValue;

const getOrientation = window => window.width < window.height ? 'portrait' : 'landscape';

const minLengthValidator = (val, minLength) => val.length >= minLength;

const notEmptyValidator = val => val.trim() !== '';

// At least 8 characters with a digit and an uppercase letter (any letter that has a lowercase form), and no whitespace
const passwordValidation = val => val.length >= 8 && /\d/.test(val) && val !== val.toLowerCase() && !/\s/.test(val);

/* Exported Functions */

export const convertMillisecondsToTime = (milliseconds) => {
  const seconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(milliseconds / (1000 * 60));

  if (minutes >= 1) {
    return `${minutes} min`;
  }
  else if (seconds >= 1) {
    return `${seconds} sec`;
  }
  else {
    return 'No Limit';
  }
};

export const convertSliderValueToMilliseconds = (sliderValue) => {
  const timeMap = {
    0: 2 * 60 * 1000,     // 2 min = 120,000 ms
    1: 5 * 60 * 1000,     // 5 min = 300,000 ms
    2: 20 * 60 * 1000,    // 20 min = 1,200,000 ms
    3: 40 * 60 * 1000,    // 40 min = 2,400,000 ms
    4: null,              // 'ON' = no timeout
  };

  return timeMap[sliderValue];
};

// Parsing CSV Strings With JavaScript Exec() Regular Expression Command
// https://gist.github.com/bennadel/9753411#file-code-1-htm
export const csvToArray = (strData, strDelimiter) => {
  // Check to see if the delimiter is defined. If not, then default to comma.
  strDelimiter = (strDelimiter || ',');
  // Create a regular expression to parse the CSV values.
  const objPattern = new RegExp(
    (
      // Delimiters.
      '(\\' + strDelimiter + '|\\r?\\n|\\r|^)'

      // Quoted fields.
      + '(?:"([^"]*(?:""[^"]*)*)"|'

      // Standard fields.
      + '([^"\\' + strDelimiter + '\\r\\n]*))'
    ),
    'gi',
  );
  // Create an array to hold our data. Give the array a default empty first row.
  const arrData = [[]];
  // Create an array to hold our individual pattern matching groups.
  let arrMatches = objPattern.exec(strData);
  // Keep looping over the regular expression matches until we can no longer find a match.
  while (arrMatches !== null) {
    // console.log('arrMatches', arrMatches);
    // Get the delimiter that was found.
    const strMatchedDelimiter = arrMatches[1];
    // Check to see if the given delimiter has a length (is not the start of string) and if it matches
    // field delimiter. If id does not, then we know that this delimiter is a row delimiter.
    if (strMatchedDelimiter.length && strMatchedDelimiter !== strDelimiter) {
      // Since we have reached a new row of data, add an empty row to our data array.
      arrData.push([]);
    }
    let strMatchedValue;
    // Now that we have our delimiter out of the way, let's check to see which kind of value we
    // captured (quoted or unquoted).
    if (arrMatches[2]) {
      // We found a quoted value. When we capture this value, unescape any double quotes.
      strMatchedValue = arrMatches[2].replace(new RegExp('""', 'g'), '"');
    }
    else {
      // We found a non-quoted value.
      strMatchedValue = arrMatches[3];
    }
    // Now that we have our value string, let's add it to the data array.
    arrData[arrData.length - 1].push(strMatchedValue);
    arrMatches = objPattern.exec(strData);
  }
  // Return the parsed data.
  return (arrData);
};

// Deep copy an object, minting a new UUID for every nested object that carries an id.
export const deepCopyWithNewIds = (value) => {
  if (Array.isArray(value)) return value.map(item => deepCopyWithNewIds(item));
  if (value === null || typeof value !== 'object') return value;
  let copy = {};
  for (const prop in value) copy[prop] = deepCopyWithNewIds(value[prop]);
  if (copy.id) copy.id = getNewUUID();
  return copy;
};

export const deepFindFeatureById = (obj, id) => {
  //Early return
  if (isEmpty(obj)) return null;
  if (obj.id === id) return obj;
  let result, p;
  for (p in obj) {
    if (obj[p] && typeof obj[p] === 'object') {
      result = deepFindFeatureById(obj[p], id);
      if (result) return result;
    }
  }
  return result;
};

export const deepFindFeatureTypeById = (obj, id) => {
  //Early return
  if (isEmpty(obj)) return null;
  if (obj.id === id) return obj;
  let result, p;
  for (p in obj) {
    if (obj[p] && typeof obj[p] === 'object') {
      result = deepFindFeatureTypeById(obj[p], id);
      if (result) return p;
    }
  }
  return result;
};

// Deep extend an object
export const deepObjectExtend = (target, source) => {
  for (const prop in source) {
    if (source[prop]) {
      if (target[prop] && typeof source[prop] === 'object') deepObjectExtend(target[prop], source[prop]);
      else target[prop] = source[prop];
    }
  }
  return target;
};

export const formatFileSize = (bytes) => {
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
};

export const getFontSizeByWindowWidth = (window, fontSize) => {
  const baseWidth = 320; // width of smallest iPhone
  const width = getOrientation(window) === 'portrait' ? window.width : window.height;
  return PixelRatio.roundToNearestPixel(fontSize * (width / baseWidth));
};

export const getLatLngText = (lat, lng) => {
  const degreeSymbol = '\u00B0';
  let latitudeCardinal = Math.sign(lat) >= 0 ? 'N' : 'S';
  let longitudeCardinal = Math.sign(lng) >= 0 ? 'E' : 'W';
  return toFixedInteger(lng, 6) + degreeSymbol + ' ' + longitudeCardinal + ', '
    + toFixedInteger(lat, 6) + degreeSymbol + ' ' + latitudeCardinal;
};

// Stays a number because Spot, dataset, project and image ids are the server's keys, and stays this length
// deliberately: past Number.MAX_SAFE_INTEGER JavaScript drops an integer's low digits and two different ids
// compare equal. A timestamp plus one random digit gave only 11 ids per millisecond, so a burst of mints
// collided outright; stepping past the last id issued fixes that without costing a digit.
let lastIdIssued = 0;

export const getNewId = () => {
  lastIdIssued = Math.max(Math.floor((Date.now() + Math.random()) * 10), lastIdIssued + 1);
  return lastIdIssued;
};

// A random (version 4) UUID. crypto.getRandomValues is the browser's on web and react-native-get-random-values
// on native; Math.random is not random enough for ids that must never collide across devices.
export const getNewUUID = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6] % 16 + 0x40; // version 4: high four bits 0100
  bytes[8] = bytes[8] % 64 + 0x80; // RFC 9562 variant: high two bits 10
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

export const getTimeAndDateFromModifiedTimestamp = (field) => {
  return {
    time: moment(field).format('HH:mm:ss'),
    day: moment(field).format('D'),
    month: moment(field).format('MM'),
    year: moment(field).format('YYYY'),
  };
};

// The moment a record with an old numeric id was made. getNewId built those as a millisecond timestamp
// times ten plus a random digit, so dropping that digit reads the time back. A UUID holds no time at all.
export const getTimestampFromId = (id) => {
  const idAsNumber = Number(id);
  return id && Number.isFinite(idAsNumber) ? Math.floor(idAsNumber / 10) : undefined;
};

// Appends the lowest free suffix when a title is taken: "Outcrop" -> "Outcrop (2)" -> "Outcrop (3)".
// A copy of a copy counts from the same base, so never "Outcrop (2) (2)".
export const getUniqueTitle = (title, existingTitles) => {
  if (!existingTitles.includes(title)) return title;
  const baseTitle = title.toString().replace(/ \(\d+\)$/, '');
  let copyNumber = 2;
  while (existingTitles.includes(baseTitle + ' (' + copyNumber + ')')) copyNumber++;
  return baseTitle + ' (' + copyNumber + ')';
};

export const hasSpace = filename => filename.includes(' ');

export const hexToRgb = (hex) => {
  // Expand shorthand form (e.g. "03F") to full form (e.g. "0033FF")
  const shorthandRegex = /^#?([a-f\d])([a-f\d])([a-f\d])$/i;
  hex = hex.replace(shorthandRegex, function (m, r, g, b) {
    return r + r + g + g + b + b;
  });

  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16),
  } : null;
};

// Check if an array, object, string or number is empty and if so return true
export const isEmpty = (value) => {
  if (value === null || value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  else if (typeof value === 'object') return Object.getOwnPropertyNames(value).length < 1;
  else if (typeof value === 'string') return value.length === 0;
  else if (typeof value === 'number') return false;
  else if (!value) return true;
  return false;
};

export {isEqual};

// Compare two arrays regardless of order
export const isEqualUnordered = (a, b) => {
  return JSON.stringify(JSON.parse(JSON.stringify(a)).sort()) === JSON.stringify(JSON.parse(JSON.stringify(b)).sort());
};

// Compare two Spot or dataset ids, which arrive as stored numbers from some callers and as strings from others
export const isSameId = (a, b) => String(a) === String(b);

// The first few names, then how many more there are, e.g. "North Ridge, Creek Bed, Upper Creek and 4 more"
export const joinNamesWithMore = (names, maxNamed = 3) => {
  const moreCount = names.length - maxNamed;
  return `${names.slice(0, maxNamed).join(', ')}${moreCount > 0 ? ` and ${moreCount} more` : ''}`;
};

// Convert 1 to A, 2 to B, ... 27 to AA, 28 to AB, etc
export const numToLetter = num => num <= 0 ? '' : numToLetter(Math.floor((num - 1) / 26)) + String.fromCharCode(
  (num - 1) % 26 + 65);

export const openUrl = async (url) => {
  const canOpenUrl = await Linking.canOpenURL(url);
  if (!canOpenUrl) throw Error('Unable to open url!');
  else await Linking.openURL(url);
};

export const padWithLeadingZeros = (number, length) => {
  return number.toString().padStart(length, '0');
};

// A count with its noun, plural unless it is one: 1 image, 3 images
export const pluralize = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

export const readDataUrl = (file, callback) => {
  const reader = new FileReader();
  reader.onloadend = function (evt) {
    // console.log(evt.target.result);
    callback(evt.target.result);
  };
  reader.readAsDataURL(file);
};

// Round value to the number of decimal places in the variable places
export const roundToDecimalPlaces = (value, places) => {
  const multiplier = Math.pow(10, places);
  return (Math.round(value * multiplier) / multiplier);
};

export const sleep = (delay) => {
  return new Promise(resolve => setTimeout(resolve, delay));
};

export const toDegrees = (radians) => {
  return radians * 180 / Math.PI;
};

// Safely normalizes any caught value into a native Error instance. Preserves existing Errors (retaining
// original stack traces and custom properties), converts plain objects to JSON strings to prevent
// '[object Object]', and provides a fallback message for null/undefined inputs.
export const toError = (err) => {
  if (err instanceof Error) return err;
  if (typeof err === 'object' && err !== null) return new Error(JSON.stringify(err));
  return new Error(String(err ?? 'Unknown error'));
};

export const toFixedInteger = (value, dp) => {
  // Returns an integer instead of a string
  return +parseFloat(value).toFixed(dp);
};

export const toNumberFixedValue = (number, decPlaces) => {
  return Number(number).toLocaleString(undefined, {style: 'percent', minimumFractionDigits: decPlaces});
};

export const toRadians = (deg) => {
  return deg * (Math.PI / 180);
};

// Convert a string to title case, treating each side of a slash as its own word ('Organic/Coal') and keeping the s
// in a (s) lowercase
export function toTitleCase(str) {
  const capitalize = word => word.charAt(0).toUpperCase() + word.slice(1);
  return str.toLowerCase().split(' ').map(word => word.split('/').map(capitalize).join('/')).join(' ');
}

export const truncateText = (str, maxLength) => {
  if (str?.length > maxLength) return str.substring(0, maxLength) + '...';
  else return str;
};

export const unixToDateTime = (unixTimestamp) => {
  return new Date(unixTimestamp * 1000);
};

export const urlValidator = (fullURL) => {
  const regExp = /^(?:(?:https?):\/\/)?(?:(?!(?:10|127)(?:\.\d{1,3}){3})(?!(?:169\.254|192\.168)(?:\.\d{1,3}){2})(?!172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})(?:[1-9]\d?|1\d\d|2[01]\d|22[0-3])(?:\.(?:1?\d{1,2}|2[0-4]\d|25[0-5])){2}(?:\.(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-4]))|(?:(?:[a-z\u00a1-\uffff0-9]-*)*[a-z\u00a1-\uffff0-9]+)(?:\.(?:[a-z\u00a1-\uffff0-9]-*)*[a-z\u00a1-\uffff0-9]+)*(?:\.(?:[a-z\u00a1-\uffff]{2,})))(?::\d{2,5})?(?:\/\S*)?$/;
  return regExp.test(fullURL);
};

export const validate = (val, rules, connectedValue) => {
  let isValid = true;
  for (let rule in rules) {
    switch (rule) {
      case 'isEmail':
        isValid = isValid && emailValidator(val);
        // console.log('isValid:', isValid);
        break;
      case 'minLength':
        isValid = isValid && minLengthValidator(val, rules[rule]);
        // console.log('minLength isValid:', isValid);
        break;
      case 'characterValidator':
        isValid = isValid && passwordValidation(val);
        // console.log('Password Valid', isValid);
        break;
      case 'equalTo':
        isValid = isValid && equalToValidator(val, connectedValue[rule]);
        // console.log('equalTo isValid:', isValid)
        break;
      case 'notEmpty':
        isValid = isValid && notEmptyValidator(val);
        // console.log('notEmpty isValid:', isValid);
        break;
      default:
        isValid = true;
    }
  }
  return isValid;
};
