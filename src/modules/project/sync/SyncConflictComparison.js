import React, {useEffect, useMemo, useState} from 'react';
import {ActivityIndicator, ScrollView, StyleSheet, Text, View} from 'react-native';

import moment from 'moment';
import {useSelector} from 'react-redux';

import {compareDatasetSpots, getNestedDifferences, getSpotDifferences} from './sync.helpers';
import syncConflictStyles from './syncConflict.styles';
import {getPartValue, PROJECT_PART} from '../../../services/files/projectMerge.helpers';
import {getChoiceKeys, getDifferencesInConflict} from '../../../services/files/spotMerge.helpers';
import useServerRequests from '../../../services/network/useServerRequests';
import commonStyles from '../../../shared/common.styles';
import {isEmpty, pluralize, toError} from '../../../shared/helpers';
import {LIST_BORDER_COLOR, PRIMARY_ACCENT_COLOR, SMALL_TEXT_SIZE} from '../../../shared/styles.constants';
import useIsConnectionAvailable from '../../connections/useConnectionStatus';
import {getChoiceLabel, getFormLabel} from '../../form/form.helpers';
import ImageThumbnail from '../../images/ImageThumbnail';
import {getImageThumbnailURI} from '../../images/imageURIs.helpers';
import useImageThumbnails from '../../images/useImageThumbnails';
import {NOTEBOOK_PAGES} from '../../page/page.constants';
import {getSpotName} from '../../spots/spots.helpers';
import {TAG_TYPES} from '../../tags/tags.constants';
import {MEASUREMENT_TEMPLATE_KEY} from '../../templates/templates.constants';
import {NAMING_CONVENTIONS_FORM_NAME, PROJECT_DESCRIPTION_FORM_NAME} from '../project.constants';

// How tall a dataset's comparison grows before it scrolls inside its box, so one with many Spots doesn't push the rest
// of the choices far down
const MAX_COMPARISON_HEIGHT = 300;
// How tall a value grows before it scrolls inside its cell, so long notes can be read whole without filling the screen
const MAX_VALUE_HEIGHT = 150;
// A value longer than either of these may run past MAX_VALUE_HEIGHT in a cell, so is given one that scrolls
const LONG_VALUE_LENGTH = 150;
const LONG_VALUE_LINES = 6;
const GEOMETRY_LABELS = {LineString: 'Line', MultiLineString: 'Lines', MultiPoint: 'Points', MultiPolygon: 'Polygons'};

const formatTime = timestamp => moment(timestamp).format('MM/DD/YYYY, h:mm:ss a');

// The notebook page's name for a field where it has one (orientation_data is Measurements), else its label in the form
// named formName (getFormLabel), else the field's own name made readable. Read when shown: the pages are registered by
// modules that load this one in turn.
const getFieldLabel = (key, formName) => {
  if (key === 'geometry') return 'Location';
  const page = NOTEBOOK_PAGES.find(notebookPage => notebookPage.key === key);
  if (page) return page.label;
  const formLabel = getFormLabel(key, formName);
  if (formLabel) return formLabel;
  const words = key.replace(/^_+/, '').split('_').join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const isPrimitive = value => ['boolean', 'number', 'string'].includes(typeof value);

const isPlainValue = value => isEmpty(value) || isPrimitive(value);

// A value of the field named key as the notebook shows it: a choice picked from a list by its label (getChoiceLabel), and
// anything typed as it is, however it reads
const getValueLabel = (key, value, formName) => (key && getChoiceLabel(key, value, formName)) || String(value);

const isList = value => isEmpty(value) || Array.isArray(value);

// A point as its coordinates, anything else as its kind and how many points make it up
const describeLocation = (geometry) => {
  if (isEmpty(geometry)) return 'No location';
  if (geometry.type === 'Point') {
    const [lng, lat] = geometry.coordinates;
    return `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`;
  }
  const pointCount = (geometry.coordinates || []).flat(Infinity).length / 2;
  return `${GEOMETRY_LABELS[geometry.type] || geometry.type}, ${pointCount} points`;
};

// One side's value of a field that differs: the value itself where it is plain text or a number, the values of a list
// of them (such as the choices picked in a field), how many entries any other list has, and otherwise only that it is
// not the same. A choice goes by its label in the form named formName. The other side's value says which way the two are
// told apart.
const describeValue = (key, value, otherValue, formName) => {
  if (key === 'geometry') return describeLocation(value);
  if (isEmpty(value)) return 'Empty';
  if (isPlainValue(otherValue) && isPlainValue(value)) return getValueLabel(key, value, formName);
  if (isList(value) && isList(otherValue)) {
    return value.every(isPrimitive) ? value.map(item => getValueLabel(key, item, formName)).join(', ')
      : `${value.length} ${value.length === 1 ? 'entry' : 'entries'}`;
  }
  return 'Not the same';
};

// A record's step of a path (getNestedDifferences) by its name on this device, or on the server's where only it has it
const getStepName = step => step.deviceName ?? step.serverName;

// Where a value is inside a field, such as "Measurements › Planar 1 › Strike" (getNestedDifferences). A record goes by
// its name (getStepName), and the fields inside it by their labels in its form. formName is the form of the record the
// path starts in, where it starts in one.
const getPathLabel = (path, formName) => {
  let recordFormName = formName;
  return path.map((step) => {
    if (step.key) return getFieldLabel(step.key, recordFormName);
    recordFormName = step.type;
    return getStepName(step);
  }).join(' › ');
};

// Where the record a value is in ends in its path, or -1 for a value in no record
const getRecordStepIndex = (path) => {
  for (let i = path.length - 1; i >= 0; i--) {
    if (!path[i].key) return i;
  }
  return -1;
};

// A record's name on one side, with its place in that side's list where another record shown with it has the same name,
// so the two can be told apart and found in the notebook: "Bedding (2 of 3)". "Not in this copy" where that side has no record.
const getRecordNameText = (name, position, count, isNameRepeated) => {
  if (name === null) return 'Not in this copy';
  return isNameRepeated ? `${name} (${position} of ${count})` : name;
};

// A field of a Spot that differs, as a row for each value inside it that does (differences, from
// getNestedDifferences): a measurement's strike rather than the whole list of measurements. The values of one record go
// together, set off from the next by a line, and start with a row with its name on each side, so which record they
// belong to is plain, even when the name is what changed. A title saying where the records are (such as Measurements)
// heads those in the same place once. A record on only one side is its name row alone, with nothing on the other.
const renderFieldRows = (differences) => {
  // By record, in the order found, each with where it is (its title) and what it is called, worked out once
  const groupsByKey = new Map();
  differences.forEach((difference) => {
    const recordStepIndex = getRecordStepIndex(difference.path);
    const recordPath = difference.path.slice(0, recordStepIndex + 1);
    const groupKey = recordPath.map(step => step.key ?? String(step.id)).join('/');
    if (!groupsByKey.has(groupKey)) {
      const record = recordPath[recordPath.length - 1];
      groupsByKey.set(groupKey, {differences: [], key: groupKey, record: recordPath.length ? record : null,
        title: getPathLabel(recordPath.slice(0, -1))});
    }
    groupsByKey.get(groupKey).differences.push({...difference, path: difference.path.slice(recordStepIndex + 1)});
  });
  const groups = [...groupsByKey.values()];
  // How many records shown under each title go by each name, to tell apart those of the same name
  const nameCounts = new Map();
  groups.filter(({record}) => record).forEach(({record, title}) => {
    const nameKey = `${title}|${getStepName(record)}`;
    nameCounts.set(nameKey, (nameCounts.get(nameKey) ?? 0) + 1);
  });

  // A value in the record whose form is named formName, labeled by that form
  const renderDifference = ({device: deviceValue, path, server: serverValue}, formName) => {
    const valueKey = path[path.length - 1]?.key;
    return (
      <View key={path.map(step => step.key).join('/')}>
        {renderRow({
          deviceText: describeValue(valueKey, deviceValue, serverValue, formName),
          label: getPathLabel(path, formName),
          serverText: describeValue(valueKey, serverValue, deviceValue, formName),
        })}
      </View>
    );
  };

  return groups.map(({differences: groupDifferences, key: groupKey, record, title}, groupIndex) => {
    if (!record) return <View key={groupKey}>{groupDifferences.map(difference => renderDifference(difference))}</View>;
    const previousGroup = groups[groupIndex - 1];
    const isFirstUnderTitle = !previousGroup?.record || previousGroup.title !== title;
    const isNameRepeated = nameCounts.get(`${title}|${getStepName(record)}`) > 1;
    return (
      <View key={groupKey} style={!isFirstUnderTitle && styles.recordGroup}>
        {isFirstUnderTitle && renderRow({deviceText: '', label: title, labelStyle: styles.boldText, serverText: ''})}
        {renderRow({
          deviceText: getRecordNameText(record.deviceName, record.devicePosition, record.deviceCount, isNameRepeated),
          label: 'Label',
          serverText: getRecordNameText(record.serverName, record.serverPosition, record.serverCount, isNameRepeated),
        })}
        {/* The field the record is named by is in the row above, and one on only one side has nothing else to compare */}
        {groupDifferences
          .filter(({isRecord, path}) => !isRecord && !(path.length === 1 && path[0].key === record.nameKey))
          .map(difference => renderDifference(difference, record.type))}
      </View>
    );
  });
};

// One side's value. One long enough to run past MAX_VALUE_HEIGHT, such as notes, scrolls inside its cell; the rest are
// plain text, as a dataset's comparison can hold many rows and each scrolling cell is a native view of its own. Nested in
// the modal's own scrolling list, which Android scrolls instead unless told otherwise (nestedScrollEnabled).
const renderValue = (text, style) => {
  const valueText = String(text);
  const isLong = valueText.length > LONG_VALUE_LENGTH || valueText.split('\n').length > LONG_VALUE_LINES;
  return isLong ? (
    <ScrollView nestedScrollEnabled style={styles.valueScroll}>
      <Text style={style}>{text}</Text>
    </ScrollView>
  ) : <Text style={style}>{text}</Text>;
};

// A label, then this device's side, then the server's, each side in bold when it holds the newer copy. Each cell is a
// View holding its text: a Text given the column's share starts from the width of its own words, so short ones (the
// column titles) would leave their row's columns narrower or wider than the rest.
const renderRow = ({deviceText, isDeviceNewer, isServerNewer, label, labelStyle, rowStyle, serverText, valueStyle}) => (
  <View style={rowStyle || syncConflictStyles.columnsRow}>
    <View style={syncConflictStyles.labelCell}>
      <Text style={[styles.detailText, labelStyle]}>{label}</Text>
    </View>
    <View style={syncConflictStyles.valueCell}>
      {renderValue(deviceText, [styles.detailText, valueStyle, isDeviceNewer && styles.boldText])}
    </View>
    <View style={syncConflictStyles.valueCell}>
      {renderValue(serverText, [styles.detailText, valueStyle, isServerNewer && styles.boldText])}
    </View>
  </View>
);

// When each copy last changed, the newer one marked. A side with no copy shows missingText.
const renderLastChangedRow = ({deviceTimestamp, missingText, serverTimestamp}) => {
  const isBothSides = deviceTimestamp != null && serverTimestamp != null;
  const isDeviceNewer = isBothSides && deviceTimestamp > serverTimestamp;
  const isServerNewer = isBothSides && serverTimestamp > deviceTimestamp;
  const describeTime = (timestamp, isNewer) => (
    timestamp == null ? missingText : formatTime(timestamp) + (isNewer ? ' (newer)' : ''));
  return renderRow({
    deviceText: describeTime(deviceTimestamp, isDeviceNewer),
    isDeviceNewer: isDeviceNewer,
    isServerNewer: isServerNewer,
    label: 'Last changed',
    serverText: describeTime(serverTimestamp, isServerNewer),
  });
};

// Each image that differs between the two copies of a Spot (getImagesThatDiffer), as each side's picture under its
// column with its title beneath, so which one to keep can be seen: this device's file and the server's. An image on one
// side only has "No image" on the other.
const ImagesComparison = ({imagesThatDiffer}) => {
  /* Data Hooks */

  const deviceImages = imagesThatDiffer.map(({deviceImage}) => deviceImage).filter(Boolean);
  const {areImageThumbnailsLoading, imageThumbnailURIs} = useImageThumbnails({images: deviceImages});

  /* Render Functions */

  const renderSide = (image, thumbnail) => (
    <View style={[syncConflictStyles.valueCell, styles.thumbnailCell]}>
      {image ? (
        <>
          {thumbnail}
          {!!image.title && <Text style={[styles.detailText, styles.imageTitle]}>{image.title}</Text>}
        </>
      ) : <Text style={styles.detailText}>No image</Text>}
    </View>
  );

  /* View */

  return imagesThatDiffer.map(({deviceImage, serverImage}, index) => (
    <View key={(deviceImage ?? serverImage).id} style={syncConflictStyles.columnsRow}>
      <View style={syncConflictStyles.labelCell}>
        <Text style={styles.detailText}>{index === 0 ? getFieldLabel('images') : ''}</Text>
      </View>
      {renderSide(deviceImage, deviceImage && (
        <ImageThumbnail
          imageThumbnailURI={imageThumbnailURIs[deviceImage.id]}
          isImageThumbnailLoading={areImageThumbnailsLoading[deviceImage.id]}
          isThumbnailOnly
        />
      ))}
      {renderSide(serverImage, serverImage && (
        <ImageThumbnail
          imageThumbnailURI={getImageThumbnailURI(serverImage.id, serverImage.modified_timestamp)}
          isThumbnailOnly
        />
      ))}
    </View>
  ));
};

const renderColumnTitles = () => renderRow({
  deviceText: 'This Device',
  label: '',
  rowStyle: syncConflictStyles.headerRow,
  serverText: 'Server',
  valueStyle: syncConflictStyles.columnTitle,
});

// A field of a Spot that differs, as getSpotDifferences gives it: the location whole, the images as pictures, and any
// other field by what differs inside it
const renderFieldDifference = ({device, differences, imagesThatDiffer, key, server}) => {
  if (key === 'geometry') {
    return renderRow({deviceText: describeValue(key, device, server), label: getFieldLabel(key),
      serverText: describeValue(key, server, device)});
  }
  if (key === 'images') return <ImagesComparison imagesThatDiffer={imagesThatDiffer}/>;
  return renderFieldRows(differences);
};

// A Spot under a band with its name, then when either copy last changed, the newer marked, and each field that
// differs. A copy deleted on one side is said to be, with nothing to compare it with. Straight under the column titles,
// whose line is the band's, the band draws none of its own (isUnderTitles). fileVersions (imageFileVersions) gives the
// version of this device's image files where its Spot does not. Given the features in conflict (conflicts, from
// getSpotMerge), only those are shown, as the choice is only about them, and with several to choose for, each has its
// own choice under it (renderFeatureChoice, given its choiceKey).
const renderSpotRows = (deviceSpot, serverSpot,
  {conflicts, fileVersions, isUnderTitles = false, renderFeatureChoice} = {}) => {
  const isBothSides = !!deviceSpot && !!serverSpot;
  const allDifferences = isBothSides ? getSpotDifferences(deviceSpot, serverSpot, fileVersions) : [];
  const fieldDifferences = conflicts ? getDifferencesInConflict(allDifferences, conflicts) : allDifferences;
  const choiceKeys = getChoiceKeys(conflicts);
  const renderFieldDifferences = differences => differences.map(fieldDifference => (
    <View key={fieldDifference.key}>{renderFieldDifference(fieldDifference)}</View>
  ));
  return (
    <>
      <View style={[syncConflictStyles.spotBand, isUnderTitles && styles.bandUnderTitles]}>
        <Text style={[styles.detailText, styles.boldText]}>{getSpotName(deviceSpot || serverSpot)}</Text>
      </View>
      {renderLastChangedRow({
        deviceTimestamp: deviceSpot?.properties.modified_timestamp,
        missingText: 'Deleted',
        serverTimestamp: serverSpot?.properties.modified_timestamp,
      })}
      {choiceKeys.length > 1 ? choiceKeys.map(choiceKey => (
        <View key={choiceKey} style={styles.featureChoice}>
          {renderFieldDifferences(getDifferencesInConflict(allDifferences,
            conflicts.filter(conflict => conflict.choiceKey === choiceKey)))}
          {renderFeatureChoice(choiceKey)}
        </View>
      )) : renderFieldDifferences(fieldDifferences)}
      {/* Changed on both, such as only reordered, with nothing entered that either copy would lose */}
      {isBothSides && isEmpty(allDifferences) && (
        <Text style={styles.detailText}>Nothing entered differs. Either copy keeps the same data.</Text>
      )}
      {allDifferences.length > 0 && conflicts && (
        <Text style={styles.detailText}>
          {isEmpty(fieldDifferences) ? 'Nothing is in conflict any more. Changes from both copies are kept.'
            : 'Everything else changed in this Spot is kept from both copies.'}
        </Text>
      )}
    </>
  );
};

// The kind of templates a key holds, as the Templates pages name them
const getTemplateKindLabel = templateKey => (templateKey === MEASUREMENT_TEMPLATE_KEY ? 'Measurements'
  : getFieldLabel(templateKey));

// What a part of the project in conflict is, as the conflict screen names it: "Project name", "Daily note, Dec 17,
// 2026", "Tag: Fault zone". An item goes by its name on this device, or on the server where only it has the item.
export const getProjectPartTitle = (part) => {
  const item = part.device ?? part.server ?? {};
  switch (part.type) {
    case PROJECT_PART.CUSTOM_MAP: return 'Custom map: ' + (item.title || item.name || part.id);
    case PROJECT_PART.DAILY_NOTE: return 'Daily note, ' + moment(part.id).format('MMM D, YYYY');
    case PROJECT_PART.DESCRIPTION: return getFieldLabel(part.key, PROJECT_DESCRIPTION_FORM_NAME);
    case PROJECT_PART.MEMO: return 'Memo: ' + (item.subject || 'Untitled');
    case PROJECT_PART.PREFERENCE: return 'Setting: ' + getFieldLabel(part.key, NAMING_CONVENTIONS_FORM_NAME);
    case PROJECT_PART.TAG: return (item.type === TAG_TYPES.GEOLOGIC_UNIT ? 'Geologic unit: ' : 'Tag: ')
      + (item.name || 'Untitled');
    case PROJECT_PART.TEMPLATE: return 'Template: ' + (item.name || 'Untitled');
    case PROJECT_PART.TEMPLATES_ACTIVE: return 'Templates turned on: ' + getTemplateKindLabel(part.templateKey);
    case PROJECT_PART.TEMPLATES_IN_USE: return 'Templates in use: ' + getTemplateKindLabel(part.templateKey);
    default: return 'Project';
  }
};

// A part of the project changed on both this device and the server (a conflict as connections.conflictedProjectParts
// holds it), laid out as the choice is: this device on the left, the server on the right, a row for each value that
// differs. This device's side is as it is now, as it can have been edited since the conflict was found. A tag's Spots
// are counted rather than listed by id. A part deleted on one side is said to be, with nothing to compare it with.
export const ProjectPartComparison = ({part}) => {
  const device = useSelector(state => getPartValue(state.project.project, part));
  const {server} = part;
  const isDeletedOnOneSide = device === undefined || server === undefined;
  const toCompared = value => (part.type === PROJECT_PART.TAG && value?.spots
    ? {...value, spots: pluralize(value.spots.length, 'Spot')} : value);
  // A value of its own, as the project name, is labeled by its key; an item's fields by theirs
  const isItem = typeof (device ?? server) === 'object' && !Array.isArray(device ?? server);
  const differences = isDeletedOnOneSide ? []
    : getNestedDifferences(toCompared(device), toCompared(server), isItem ? [] : [{key: part.key ?? 'value'}]);
  const describeSide = value => (value === undefined ? 'Deleted' : 'Changed');

  return (
    <View style={styles.container}>
      {renderColumnTitles()}
      {isDeletedOnOneSide ? renderRow({deviceText: describeSide(device), label: '', serverText: describeSide(server)})
        : renderFieldRows(differences)}
      {/* Changed on both, such as only reordered, with nothing entered that either copy would lose */}
      {!isDeletedOnOneSide && isEmpty(differences) && (
        <Text style={styles.detailText}>Nothing entered differs. Either copy keeps the same data.</Text>
      )}
    </View>
  );
};

// A dataset's name changed on both this device and the server, laid out as the choice is
export const DatasetNameComparison = ({deviceName, serverName}) => (
  <View style={styles.container}>
    {renderColumnTitles()}
    {renderRow({deviceText: deviceName, label: 'Name', serverText: serverName})}
  </View>
);

// One Spot changed on both this device and the server (a conflict as connections.conflictedSpots holds it), laid out as
// the choice is: this device on the left, the server on the right. One that can be merged shows only the features
// changed on both sides (conflicts, from getSpotMerge), each with its own choice when there are several
// (renderFeatureChoice).
export const SpotConflictComparison = ({conflict, conflicts, renderFeatureChoice}) => {
  const imageFileVersions = useSelector(state => state.connections.imageFileVersions);
  const deviceSpot = useSelector(state => state.spot.spots[conflict.spotId]) ?? null;

  return (
    <View style={styles.container}>
      {renderColumnTitles()}
      {renderSpotRows(deviceSpot, conflict.serverSpot, {
        conflicts: conflicts,
        fileVersions: imageFileVersions,
        isUnderTitles: true,
        renderFeatureChoice: renderFeatureChoice,
      })}
    </View>
  );
};

// What differs between one dataset in conflict on this device and on the server, laid out as the choice is, this
// device on the left and the server on the right: when each last changed, which Spots only one side has, and for each
// Spot changed on both, what differs. The server's copy is fetched when this shows, as the conflict check had only its
// timestamp.
const SyncConflictComparison = ({datasetId}) => {
  /* Data Hooks */

  const deviceDataset = useSelector(state => state.project.datasets[datasetId]);
  const encodedLogin = useSelector(state => state.user.encoded_login);
  const imageFileVersions = useSelector(state => state.connections.imageFileVersions);
  const projectId = useSelector(state => state.project.project?.id);
  const spots = useSelector(state => state.spot.spots);

  const isConnectionAvailable = useIsConnectionAvailable();
  const {getDatasetSpots, getDatasets} = useServerRequests();

  /* Local State */

  const [errorMessage, setErrorMessage] = useState('');
  const [serverCopy, setServerCopy] = useState(null);  // {dataset, spots}, with no dataset once deleted there

  /* Derived State */

  // Worked out again only when the dataset, its Spots or the server's copy change, as a dataset can hold many Spots
  const deviceSpots = useMemo(() => (deviceDataset?.spotIds || []).map(id => spots[id]).filter(Boolean),
    [deviceDataset, spots]);
  const comparison = useMemo(() => serverCopy && compareDatasetSpots(deviceSpots, serverCopy.spots),
    [deviceSpots, serverCopy]);

  /* Side Effects */

  useEffect(() => {
    if (!isConnectionAvailable) return;
    let isCanceled = false;  // A reply for a dataset since resolved or a modal since closed has nowhere to go
    (async () => {
      try {
        setErrorMessage('');
        const res = await getDatasets(projectId, encodedLogin);
        const serverDataset = (res?.datasets || []).find(dataset => String(dataset.id) === String(datasetId));
        const featureCollection = serverDataset && await getDatasetSpots(datasetId, encodedLogin);
        if (!isCanceled) setServerCopy({dataset: serverDataset, spots: featureCollection?.features || []});
      }
      catch (err) {
        console.error('Error getting the server copy of a dataset in conflict:', err);
        if (!isCanceled) setErrorMessage(toError(err).message);
      }
    })();
    return () => {
      isCanceled = true;
    };
  }, [datasetId, isConnectionAvailable]);

  /* Logic Helpers */

  const listSpotNames = groupSpots => (groupSpots.length ? groupSpots.map(getSpotName).join(', ') : '—');

  /* Render Functions */

  // Every Spot, under column titles that stay put while the rest scrolls inside the box. Nested in the modal's own
  // scrolling list, which Android scrolls instead unless told otherwise (nestedScrollEnabled).
  const renderComparison = () => {
    const {different, onlyDevice, onlyServer} = comparison;
    const isSameSpots = !different.length && !onlyDevice.length && !onlyServer.length;
    return (
      <>
        {renderColumnTitles()}
        <ScrollView nestedScrollEnabled style={styles.comparisonScroll}>
          {renderLastChangedRow({
            // moment() of nothing is now, so a dataset no longer here would show the current time
            deviceTimestamp: deviceDataset?.modified_timestamp,
            missingText: 'Not in this copy',
            serverTimestamp: serverCopy.dataset.modified_timestamp,
          })}
          {/* Equal counts say nothing, as the Spots that differ are listed below */}
          {deviceSpots.length !== serverCopy.spots.length && renderRow({
            deviceText: String(deviceSpots.length), label: 'Spots', serverText: String(serverCopy.spots.length),
          })}
          {(onlyDevice.length > 0 || onlyServer.length > 0) && (
            <>
              {renderSectionTitle('Spots only on one side')}
              {renderRow({deviceText: listSpotNames(onlyDevice), label: '', serverText: listSpotNames(onlyServer)})}
            </>
          )}
          {different.length > 0 && (
            <>
              {renderSectionTitle(`${different.length} ${different.length === 1 ? 'Spot differs' : 'Spots differ'}`)}
              {different.map(renderSpotThatDiffers)}
            </>
          )}
          {isSameSpots && (
            <Text style={styles.detailText}>The Spots are the same on both. Only the dataset's own details differ.</Text>
          )}
        </ScrollView>
      </>
    );
  };

  const renderSectionTitle = title => (
    <Text style={[styles.detailText, syncConflictStyles.sectionTitle]}>{title}</Text>
  );

  const renderSpotThatDiffers = ({deviceSpot, serverSpot}) => (
    <View key={deviceSpot.properties.id}>{renderSpotRows(deviceSpot, serverSpot, {fileVersions: imageFileVersions})}</View>
  );

  /* View */

  // Offline, the list above says to connect, and there is nothing to compare with
  if (!isConnectionAvailable && !serverCopy) return null;

  return (
    <View style={styles.container}>
      {errorMessage ? <Text style={styles.detailText}>Couldn't get the server's copy to compare: {errorMessage}</Text>
        : !serverCopy ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={PRIMARY_ACCENT_COLOR} size={'small'}/>
            <Text style={[styles.detailText, {paddingLeft: 8}]}>Getting the server's copy to compare…</Text>
          </View>
        )
          : !serverCopy.dataset ? <Text style={styles.detailText}>This dataset has been deleted on the server.</Text>
            : renderComparison()}
    </View>
  );
};

const styles = StyleSheet.create({
  bandUnderTitles: {
    borderTopWidth: 0,
    marginTop: 0,
  },
  boldText: {
    fontWeight: 'bold',
  },
  comparisonScroll: {
    maxHeight: MAX_COMPARISON_HEIGHT,
  },
  container: {
    paddingHorizontal: 10,
    paddingTop: 6,
  },
  detailText: {
    ...commonStyles.listItemTitle,
    fontSize: SMALL_TEXT_SIZE,
    paddingVertical: 2,
  },
  // Sets one feature and its choice off from the next
  featureChoice: {
    borderBottomColor: LIST_BORDER_COLOR,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  imageTitle: {
    textAlign: 'center',
  },
  loadingRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  // Sets one record's values off from the one before under the same title
  recordGroup: {
    borderTopColor: LIST_BORDER_COLOR,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
    paddingTop: 4,
  },
  thumbnailCell: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  valueScroll: {
    maxHeight: MAX_VALUE_HEIGHT,
  },
});

export default SyncConflictComparison;
