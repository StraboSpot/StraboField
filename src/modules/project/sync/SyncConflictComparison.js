import React, {useEffect, useState} from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';

import moment from 'moment';
import {useSelector} from 'react-redux';

import {compareDatasetSpots, getSpotDifferences} from './sync.helpers';
import syncConflictStyles from './syncConflict.styles';
import useServerRequests from '../../../services/network/useServerRequests';
import commonStyles from '../../../shared/common.styles';
import {isEmpty, toError} from '../../../shared/helpers';
import {PRIMARY_ACCENT_COLOR, SMALL_TEXT_SIZE} from '../../../shared/styles.constants';
import useIsConnectionAvailable from '../../connections/useConnectionStatus';
import {NOTEBOOK_PAGES} from '../../page/page.constants';

// More Spots than this and a group shows these and says how many more there are
const MAX_SPOTS_SHOWN = 5;
// A longer text value is cut to this many characters
const MAX_VALUE_LENGTH = 60;
const GEOMETRY_LABELS = {LineString: 'Line', MultiLineString: 'Lines', MultiPoint: 'Points', MultiPolygon: 'Polygons'};

const formatTime = timestamp => moment(timestamp).format('MM/DD/YYYY, h:mm:ss a');

const getSpotName = spot => spot.properties.name || String(spot.properties.id);

// The notebook page's name for a field where it has one (orientation_data is Measurements), else the field's own name
// made readable. Read when shown: the pages are registered by modules that load this one in turn.
const getFieldLabel = (key) => {
  if (key === 'geometry') return 'Location';
  const page = NOTEBOOK_PAGES.find(notebookPage => notebookPage.key === key);
  if (page) return page.label;
  const words = key.replace(/^_+/, '').split('_').join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const isPlainValue = value => isEmpty(value) || ['boolean', 'number', 'string'].includes(typeof value);

const isList = value => isEmpty(value) || Array.isArray(value);

// A point as its coordinates, anything else as its kind and how many points make it up
const describeLocation = (geometry) => {
  if (isEmpty(geometry)) return 'nothing';
  if (geometry.type === 'Point') {
    const [lng, lat] = geometry.coordinates;
    return `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`;
  }
  const pointCount = (geometry.coordinates || []).flat(Infinity).length / 2;
  return `${GEOMETRY_LABELS[geometry.type] || geometry.type}, ${pointCount} points`;
};

// One side's value of a field that differs: the value itself where it is short enough to read, how many entries a
// list has, and otherwise only that it is not the same. The other side's value says which way the two are told apart.
const describeValue = (key, value, otherValue) => {
  if (key === 'geometry') return describeLocation(value);
  if (isEmpty(value)) return 'nothing';
  if (isPlainValue(otherValue) && isPlainValue(value)) {
    const text = String(value);
    return `"${text.length > MAX_VALUE_LENGTH ? text.slice(0, MAX_VALUE_LENGTH) + '…' : text}"`;
  }
  if (isList(value) && isList(otherValue)) return `${value.length} ${value.length === 1 ? 'entry' : 'entries'}`;
  return 'Not the same';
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
      <Text style={[styles.detailText, valueStyle, isDeviceNewer && styles.boldText]}>{deviceText}</Text>
    </View>
    <View style={syncConflictStyles.valueCell}>
      <Text style={[styles.detailText, valueStyle, isServerNewer && styles.boldText]}>{serverText}</Text>
    </View>
  </View>
);

const renderColumnTitles = () => renderRow({
  deviceText: 'This Device',
  label: '',
  rowStyle: syncConflictStyles.headerRow,
  serverText: 'Server',
  valueStyle: syncConflictStyles.columnTitle,
});

// A Spot under a band with its name, then when either copy last changed, the newer marked, and each field that
// differs. A copy deleted on one side is said to be, with nothing to compare it with. Straight under the column titles,
// whose line is the band's, the band draws none of its own (isUnderTitles).
const renderSpotRows = (deviceSpot, serverSpot, {isUnderTitles = false} = {}) => {
  const deviceTimestamp = deviceSpot?.properties.modified_timestamp;
  const serverTimestamp = serverSpot?.properties.modified_timestamp;
  const isBothSides = !!deviceSpot && !!serverSpot;
  return (
    <>
      <View style={[syncConflictStyles.spotBand, isUnderTitles && styles.bandUnderTitles]}>
        <Text style={[styles.detailText, styles.boldText]}>{getSpotName(deviceSpot || serverSpot)}</Text>
      </View>
      {renderRow({
        deviceText: deviceSpot ? formatTime(deviceTimestamp) + (isBothSides && deviceTimestamp > serverTimestamp
          ? ' (newer)' : '') : 'Deleted',
        isDeviceNewer: isBothSides && deviceTimestamp > serverTimestamp,
        isServerNewer: isBothSides && serverTimestamp > deviceTimestamp,
        label: 'Last changed',
        serverText: serverSpot ? formatTime(serverTimestamp) + (isBothSides && serverTimestamp > deviceTimestamp
          ? ' (newer)' : '') : 'Deleted',
      })}
      {isBothSides && getSpotDifferences(deviceSpot, serverSpot).map(({device, key, server}) => (
        <View key={key}>
          {renderRow({
            deviceText: describeValue(key, device, server),
            label: getFieldLabel(key),
            serverText: describeValue(key, server, device),
          })}
        </View>
      ))}
    </>
  );
};

// One Spot changed on both this device and the server, laid out as the choice is: this device on the left, the server
// on the right. deviceSpot or serverSpot is null where it was deleted.
export const SpotConflictComparison = ({deviceSpot, serverSpot}) => (
  <View style={styles.container}>
    {renderColumnTitles()}
    {renderSpotRows(deviceSpot, serverSpot, {isUnderTitles: true})}
  </View>
);

// What differs between one dataset in conflict on this device and on the server, laid out as the choice is, this
// device on the left and the server on the right: when each last changed, which Spots only one side has, and for each
// Spot changed on both, what differs. The server's copy is fetched when this shows, as the conflict check had only its
// timestamp.
const SyncConflictComparison = ({datasetId}) => {
  /* Data Hooks */

  const deviceDataset = useSelector(state => state.project.datasets[datasetId]);
  const encodedLogin = useSelector(state => state.user.encoded_login);
  const projectId = useSelector(state => state.project.project?.id);
  const spots = useSelector(state => state.spot.spots);

  const isConnectionAvailable = useIsConnectionAvailable();
  const {getDatasetSpots, getDatasets} = useServerRequests();

  /* Local State */

  const [errorMessage, setErrorMessage] = useState('');
  const [serverCopy, setServerCopy] = useState(null);  // {dataset, spots}, with no dataset once deleted there

  /* Derived Variables */

  const deviceSpots = (deviceDataset?.spotIds || []).map(id => spots[id]).filter(Boolean);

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

  /* Render Functions */

  const renderSectionTitle = title => (
    <Text style={[styles.detailText, syncConflictStyles.sectionTitle]}>{title}</Text>
  );

  const listSpotNames = (groupSpots) => {
    if (!groupSpots.length) return '—';
    const names = groupSpots.slice(0, MAX_SPOTS_SHOWN).map(getSpotName);
    const moreCount = groupSpots.length - names.length;
    return names.join(', ') + (moreCount > 0 ? ` and ${moreCount} more` : '');
  };

  const renderSpotThatDiffers = ({deviceSpot, serverSpot}) => (
    <View key={deviceSpot.properties.id}>{renderSpotRows(deviceSpot, serverSpot)}</View>
  );

  const renderComparison = () => {
    const {different, onlyDevice, onlyServer} = compareDatasetSpots(deviceSpots, serverCopy.spots);
    const isSameSpots = !different.length && !onlyDevice.length && !onlyServer.length;
    const moreDifferentCount = different.length - MAX_SPOTS_SHOWN;
    return (
      <>
        {renderColumnTitles()}
        {renderRow({
          // moment() of nothing is now, so a dataset no longer here would show the current time
          deviceText: deviceDataset ? formatTime(deviceDataset.modified_timestamp) : 'nothing',
          label: 'Last changed',
          serverText: formatTime(serverCopy.dataset.modified_timestamp),
        })}
        {renderRow({deviceText: String(deviceSpots.length), label: 'Spots', serverText: String(serverCopy.spots.length)})}
        {(onlyDevice.length > 0 || onlyServer.length > 0) && (
          <>
            {renderSectionTitle('Spots only on one side')}
            {renderRow({deviceText: listSpotNames(onlyDevice), label: '', serverText: listSpotNames(onlyServer)})}
          </>
        )}
        {different.length > 0 && (
          <>
            {renderSectionTitle(`${different.length} ${different.length === 1 ? 'Spot differs' : 'Spots differ'}`)}
            {different.slice(0, MAX_SPOTS_SHOWN).map(renderSpotThatDiffers)}
            {moreDifferentCount > 0 && <Text style={styles.detailText}>and {moreDifferentCount} more</Text>}
          </>
        )}
        {isSameSpots && (
          <Text style={styles.detailText}>The Spots are the same on both. Only the dataset's own details differ.</Text>
        )}
      </>
    );
  };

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
  container: {
    paddingHorizontal: 10,
    paddingTop: 6,
  },
  detailText: {
    ...commonStyles.listItemTitle,
    fontSize: SMALL_TEXT_SIZE,
    paddingVertical: 2,
  },
  loadingRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
});

export default SyncConflictComparison;
