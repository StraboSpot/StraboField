import React from 'react';
import {Linking} from 'react-native';

import {configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useSamples from './useSamples';
import connectionsReducer from '../connections/connections.slice';
import homeReducer from '../home/home.slice';
import mapReducer from '../maps/maps.slice';
import projectReducer from '../project/projects.slice';
import spotReducer from '../spots/spots.slice';
import userReducer from '../user/userProfile.slice';

// A real toast keeps a timer running past the end of the test, and what matters here is only whether one was shown
const mockToastShow = jest.fn();
jest.mock('react-native-toast-notifications', () => ({useToast: () => ({show: mockToastShow})}));
// Signed in to the website without a request, so the sample page opens under the path it is given
jest.mock('../../services/network/useServerRequests', () => {
  const useServerRequests = jest.requireActual('../../services/network/useServerRequests').default;
  return () => ({...useServerRequests(), getSignedInWebUrl: async path => `https://strabospot.org${path}`});
});
// Only whether an alert was shown, and which
const mockAlert = jest.fn();
jest.mock('../../shared/ui/alert', () => (...args) => mockAlert(...args));

const parentId = 1756000000001;
const sampleId = 1756000000002;
const parent = {
  geometry: {coordinates: [-105, 40], type: 'Point'},
  properties: {id: parentId, name: 'Spot 08'},
  type: 'Feature',
};
const sample = {id: sampleId, sample_id_name: 'Sample 1'};

beforeEach(() => {
  mockAlert.mockClear();
  mockToastShow.mockClear();
});

// The hook's functions are exercised through a probe component holding a real store - what matters is the state
// they leave behind, not which actions they dispatched to get there.
// The datasets with those ids marked read only, as the server marks them
const markReadOnly = (datasets, readOnlyDatasetsIds) => Object.fromEntries(Object.entries(datasets).map(
  ([id, dataset]) => [id, readOnlyDatasetsIds.includes(dataset.id) ? {...dataset, isReadOnly: true} : dataset]));

const renderSamplesApi = ({
  datasets, projectOwnerId, readOnlyDatasetsIds = [], selectedAttributes = [], selectedSpot = {}, spots, tags = [], user,
}) => {
  const store = configureStore({
    preloadedState: {
      home: {activeModal: null, hiddenWarnings: {}, loading: {home: false}},
      map: {spotsInMapExtentIds: []},
      project: {
        activeDatasetsIds: [12, 13],
        datasets: markReadOnly(datasets, readOnlyDatasetsIds),
        project: {owner_straboUserId: projectOwnerId, reports: [], tags: tags},
        sampleSpotIdsToUpload: [],
        selectedTag: {},
        targetDatasetId: 13,
      },
      spot: {recentViews: [], selectedAttributes: selectedAttributes, selectedSpot: selectedSpot, spots: spots},
      ...(user && {user: {...userReducer(undefined, {type: 'init'}), ...user}}),
    },
    reducer: {
      connections: connectionsReducer,
      home: homeReducer,
      map: mapReducer,
      project: projectReducer,
      spot: spotReducer,
      user: userReducer,
    },
  });
  let samplesApi;
  const Probe = () => {
    samplesApi = useSamples();
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(
      <Provider store={store}>
        <Probe/>
      </Provider>,
    );
  });
  // The functions as of the latest render, for a call that follows one that changed the store
  return {getSamplesApi: () => samplesApi, samplesApi: samplesApi, store: store};
};

describe('createRichSample', () => {
  const createRichSample = ({parentSpot = parent, readOnlyDatasetsIds = []} = {}) => {
    const {samplesApi, store} = renderSamplesApi({
      datasets: {
        12: {id: 12, name: 'Dataset 1', spotIds: [parentId]},
        13: {id: 13, name: 'Dataset 2', spotIds: []},
      },
      readOnlyDatasetsIds: readOnlyDatasetsIds,
      spots: {[parentId]: parentSpot},
    });
    let sampleSpot;
    ReactTestRenderer.act(() => {
      sampleSpot = samplesApi.createRichSample(parentSpot, sample);
    });
    return {sampleSpot: sampleSpot, state: store.getState()};
  };

  // Not the target: the target may have been switched since the parent was made
  it('files the Sample Spot in its parent\'s dataset', () => {
    const {sampleSpot, state} = createRichSample();
    expect(sampleSpot.properties.id).toBe(sampleId);
    expect(state.spot.spots[sampleId]).toBeDefined();
    expect(state.project.datasets[12].spotIds).toEqual([parentId, sampleId]);
    expect(state.project.datasets[13].spotIds).toEqual([]);
  });

  // A legacy sample is one kept whole on its parent Spot. Converting it promotes it to a Sample Spot of its own,
  // which belongs in the parent's dataset like any other, while the parent keeps only an {id} stub for it.
  it('files a converted legacy sample in its parent\'s dataset, leaving the parent a stub', () => {
    const parentWithLegacySample = {
      ...parent,
      properties: {...parent.properties, date: '2024-05-01T10:00:00.000Z', samples: [sample]},
    };
    const {sampleSpot, state} = createRichSample({parentSpot: parentWithLegacySample});
    expect(state.project.datasets[12].spotIds).toEqual([parentId, sampleId]);
    expect(state.project.datasets[13].spotIds).toEqual([]);
    expect(state.spot.spots[parentId].properties.samples).toEqual([{id: sampleId}]);
    expect(state.spot.spots[sampleId].properties.samples).toEqual([sample]);
    // Taken when the parent was, so it keeps the parent's created date
    expect(sampleSpot.properties.date).toBe('2024-05-01T10:00:00.000Z');
  });

  it('leaves a legacy sample on a Spot in a read only dataset as it is', () => {
    const parentWithLegacySample = {...parent, properties: {...parent.properties, samples: [sample]}};
    const {sampleSpot, state} = createRichSample({parentSpot: parentWithLegacySample, readOnlyDatasetsIds: [12]});
    expect(sampleSpot).toBeUndefined();
    expect(state.spot.spots[sampleId]).toBeUndefined();
    expect(state.spot.spots[parentId].properties.samples).toEqual([sample]);
    expect(state.project.datasets[12].spotIds).toEqual([parentId]);
    expect(mockToastShow).toHaveBeenCalledWith(expect.stringContaining('read only'), expect.anything());
  });

  it('creates nothing for a Spot in a read only dataset', () => {
    const {sampleSpot, state} = createRichSample({readOnlyDatasetsIds: [12]});
    expect(sampleSpot).toBeUndefined();
    expect(state.spot.spots[sampleId]).toBeUndefined();
    expect(state.project.datasets[12].spotIds).toEqual([parentId]);
    expect(mockToastShow).toHaveBeenCalledWith(expect.stringContaining('read only'), expect.anything());
  });

  // A Sample Spot missing its own record once had the Samples modal opened for it, which nested a new Sample under it
  it('creates nothing under a Sample Spot', () => {
    const emptySampleSpot = {...parent, properties: {...parent.properties, isSample: true, samples: []}};
    const {sampleSpot, state} = createRichSample({parentSpot: emptySampleSpot});
    expect(sampleSpot).toBeUndefined();
    expect(state.spot.spots[sampleId]).toBeUndefined();
    expect(state.spot.spots[parentId]).toEqual(emptySampleSpot);
    expect(state.project.datasets[12].spotIds).toEqual([parentId]);
    expect(mockToastShow).toHaveBeenCalledWith(expect.stringContaining('another Sample'), expect.anything());
  });
});

// A legacy sample is a record kept whole on its Spot, so deleting it must leave the Spot, as the sample's own page does
describe('deleteLegacySample', () => {
  const otherSample = {id: 1756000000003, sample_id_name: 'Sample 2'};
  const parentWithSamples = {...parent, properties: {...parent.properties, samples: [sample, otherSample]}};
  const tag = {features: {[parentId]: [sampleId]}, id: 't1', name: 'Tag 1', spots: [parentId]};

  const deleteLegacySample = (readOnlyDatasetsIds = []) => {
    const {samplesApi, store} = renderSamplesApi({
      datasets: {12: {id: 12, spotIds: [parentId]}},
      readOnlyDatasetsIds: readOnlyDatasetsIds,
      selectedAttributes: [sample],
      selectedSpot: parentWithSamples,
      spots: {[parentId]: parentWithSamples},
      tags: [tag],
    });
    ReactTestRenderer.act(() => samplesApi.deleteLegacySample(sample));
    return store.getState();
  };

  it('takes only the sample out of its Spot, and its tags with it', () => {
    const state = deleteLegacySample();
    expect(state.spot.spots[parentId].properties.samples).toEqual([otherSample]);
    expect(state.spot.spots[parentId].properties.name).toBe('Spot 08');
    expect(state.project.datasets[12].spotIds).toEqual([parentId]);
    expect(state.project.project.tags[0].features).toBeUndefined();
    expect(state.spot.selectedAttributes).toEqual([]);
  });

  it('leaves the sample on a Spot in a read only dataset', () => {
    const state = deleteLegacySample([12]);
    expect(state.spot.spots[parentId]).toEqual(parentWithSamples);
    expect(state.project.project.tags).toEqual([tag]);
    expect(mockToastShow).toHaveBeenCalledWith(expect.stringContaining('read only'), expect.anything());
  });
});

// Deleting a sample takes its stub off its parent, so the parent's dataset is changed as well as the sample's
describe('deleteRichSample', () => {
  const parentWithStub = {...parent, properties: {...parent.properties, samples: [{id: sampleId}]}};
  const sampleSpot = {properties: {id: sampleId, isSample: true, name: 'Sample 1', samples: [sample]}};
  const spots = {[parentId]: parentWithStub, [sampleId]: sampleSpot};

  const deleteRichSample = (datasets, readOnlyDatasetsIds, spotsOnDevice = spots, sampleToDelete = sampleSpot) => {
    const {samplesApi, store} = renderSamplesApi({datasets, readOnlyDatasetsIds, spots: spotsOnDevice});
    ReactTestRenderer.act(() => samplesApi.deleteRichSample(sampleToDelete));
    return store.getState();
  };

  // A sample of a sample: its parent is a Sample Spot, listing it alongside itself, and keeps only its own stub
  it('takes a nested sample\'s stub off its parent sample', () => {
    const nestedId = 1756000000014;
    const sampleWithNested = {
      properties: {...sampleSpot.properties, samples: [{id: sampleId}, {id: nestedId.toString()}]},
    };
    const nested = {properties: {id: nestedId, isSample: true, name: 'Sample 1a', samples: [{id: nestedId}]}};
    const spotsOnDevice = {...spots, [sampleId]: sampleWithNested, [nestedId]: nested};
    const datasets = {12: {id: 12, spotIds: [parentId, sampleId, nestedId]}};
    const state = deleteRichSample(datasets, [], spotsOnDevice, nested);
    expect(state.spot.spots[nestedId]).toBeUndefined();
    expect(state.spot.spots[sampleId].properties.samples).toEqual([{id: sampleId}]);
  });

  it('deletes the sample and takes its stub off the parent', () => {
    const state = deleteRichSample({12: {id: 12, spotIds: [parentId, sampleId]}, 13: {id: 13, spotIds: []}}, []);
    expect(state.spot.spots[sampleId]).toBeUndefined();
    expect(state.spot.spots[parentId].properties.samples).toBeUndefined();
    expect(state.project.datasets[12].spotIds).toEqual([parentId]);
  });

  // A stub can hold its id as a string. It is taken off all the same, so Undo has to put it back.
  it('restores the parent\'s link on Undo when its stub holds the id as a string', () => {
    const parentWithStringStub = {...parent, properties: {...parent.properties, samples: [{id: sampleId.toString()}]}};
    const spotsOnDevice = {[parentId]: parentWithStringStub, [sampleId]: sampleSpot};
    const {samplesApi, store} = renderSamplesApi(
      {datasets: {12: {id: 12, spotIds: [parentId, sampleId]}}, readOnlyDatasetsIds: [], spots: spotsOnDevice});
    ReactTestRenderer.act(() => samplesApi.deleteRichSample(sampleSpot));
    expect(store.getState().spot.spots[parentId].properties.samples).toBeUndefined();
    const [, {data}] = mockToastShow.mock.calls.find(([, options]) => options?.data?.onUndo);
    ReactTestRenderer.act(() => data.onUndo());
    const restoredSpots = store.getState().spot.spots;
    expect(restoredSpots[sampleId]).toBeDefined();
    expect(restoredSpots[parentId].properties.samples).toEqual([{id: sampleId.toString()}]);
  });

  // Only possible where an old bug split the sample off from its parent
  it('leaves both alone when the parent is in a read only dataset', () => {
    const datasets = {12: {id: 12, spotIds: [parentId]}, 13: {id: 13, spotIds: [sampleId]}};
    const state = deleteRichSample(datasets, [12]);
    expect(state.spot.spots).toEqual(spots);
    expect(state.project.datasets).toEqual(markReadOnly(datasets, [12]));
    expect(mockToastShow).toHaveBeenCalledWith(expect.stringContaining('Unable to delete'), expect.anything());
  });
});

// The page lives under whoever owns the dataset holding the sample, not whoever is looking at it
describe('openSamplePage', () => {
  const viewer = {encoded_login: 'login', straboUserId: 7};

  beforeEach(() => {
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    Linking.openURL.mockClear();
  });

  const pressIGSN = async (renderArgs, uploadSpotId = sampleId) => {
    const {samplesApi} = renderSamplesApi({spots: {}, user: viewer, ...renderArgs});
    await ReactTestRenderer.act(async () => {
      await samplesApi.openSamplePage(sampleId, jest.fn(), uploadSpotId);
    });
  };

  it('opens a sample in a collaborator\'s dataset under that collaborator', async () => {
    await pressIGSN({datasets: {12: {id: 12, owner_straboUserId: 9, spotIds: [sampleId]}}, projectOwnerId: 7});
    expect(Linking.openURL).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`/9/${sampleId}$`)));
  });

  it('finds the owner from the parent Spot for a sample kept on it', async () => {
    await pressIGSN({datasets: {12: {id: 12, owner_straboUserId: 9, spotIds: [parentId]}}}, parentId);
    expect(Linking.openURL).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`/9/${sampleId}$`)));
  });

  it('falls back to the project owner for a dataset saved without its owner', async () => {
    await pressIGSN({datasets: {12: {id: 12, spotIds: [sampleId]}}, projectOwnerId: 5});
    expect(Linking.openURL).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`/5/${sampleId}$`)));
  });

  // strabospot.org keeps a linked sample's page under its StraboSamples id, so the Field sample's own id isn't found
  it('opens a linked Sample Spot under its StraboSamples id', async () => {
    const linkedSpot = {properties: {id: sampleId, isSample: true, samples: [{...sample, strabosamples_id: '15237'}]}};
    await pressIGSN({datasets: {12: {id: 12, owner_straboUserId: 9, spotIds: [sampleId]}},
      spots: {[sampleId]: linkedSpot}});
    expect(Linking.openURL).toHaveBeenCalledWith(expect.stringMatching(/\/9\/15237$/));
  });

  it('opens a linked sample kept on its parent under its StraboSamples id', async () => {
    const parentWithSample = {...parent,
      properties: {...parent.properties, samples: [{...sample, strabosamples_id: '15237'}]}};
    await pressIGSN({datasets: {12: {id: 12, owner_straboUserId: 9, spotIds: [parentId]}},
      spots: {[parentId]: parentWithSample}}, parentId);
    expect(Linking.openURL).toHaveBeenCalledWith(expect.stringMatching(/\/9\/15237$/));
  });

  it('opens a linked sample after an upload under its StraboSamples id', async () => {
    const linkedSpot = {properties: {id: sampleId, isSample: true, samples: [{...sample, strabosamples_id: '15237'}]}};
    const {samplesApi} = renderSamplesApi({
      datasets: {12: {id: 12, owner_straboUserId: 9, spotIds: [sampleId]}}, spots: {[sampleId]: linkedSpot},
      user: viewer,
    });
    await ReactTestRenderer.act(async () => {
      await samplesApi.openUploadedSamplePage(sampleId);
    });
    expect(Linking.openURL).toHaveBeenCalledWith(expect.stringMatching(/\/9\/15237$/));
  });

  it('opens the page after an upload under the dataset owner', async () => {
    const {samplesApi} = renderSamplesApi({
      datasets: {12: {id: 12, owner_straboUserId: 9, spotIds: [parentId]}}, spots: {}, user: viewer,
    });
    await ReactTestRenderer.act(async () => {
      await samplesApi.openUploadedSamplePage(sampleId, parentId);
    });
    expect(Linking.openURL).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`/9/${sampleId}$`)));
  });
});

// Linking and unlinking change the sample as the server has it, so until the project is uploaded the IGSN button asks
// for an upload rather than open a page the server can't find the sample on
describe('linking and unlinking an uploaded sample', () => {
  const viewer = {encoded_login: 'login', straboUserId: 7};
  const strabosample = {id: 'abc-123', name: 'Sample 1'};
  const sampleSpot = sampleRecord => ({
    geometry: {coordinates: [-105, 40], type: 'Point'},
    properties: {id: sampleId, isSample: true, name: 'Sample 1', samples: [sampleRecord]},
    type: 'Feature',
  });

  beforeEach(() => {
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    Linking.openURL.mockClear();
  });

  const renderSelected = (selectedSpot, selectedAttributes = []) => renderSamplesApi({
    datasets: {12: {id: 12, owner_straboUserId: 7, spotIds: [selectedSpot.properties.id]}},
    selectedAttributes: selectedAttributes,
    selectedSpot: selectedSpot,
    spots: {[selectedSpot.properties.id]: selectedSpot},
    user: viewer,
  });

  const pressIGSN = async (getSamplesApi, uploadSpotId) => {
    await ReactTestRenderer.act(async () => {
      await getSamplesApi().openSamplePage(sampleId, jest.fn(), uploadSpotId);
    });
  };

  const isAskedToUpload = () => mockAlert.mock.calls.some(([title]) => title === 'Upload Project First');

  it('opens the page of an uploaded sample left as it is', async () => {
    const {getSamplesApi} = renderSelected(sampleSpot(sample));
    await pressIGSN(getSamplesApi, sampleId);
    expect(Linking.openURL).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`/7/${sampleId}$`)));
  });

  it('asks for an upload after a Sample Spot is linked', async () => {
    const {getSamplesApi, store} = renderSelected(sampleSpot(sample));
    ReactTestRenderer.act(() => {
      getSamplesApi().linkSample(strabosample);
    });
    expect(store.getState().spot.spots[sampleId].properties.samples[0].strabosamples_id).toBe('abc-123');
    expect(store.getState().project.sampleSpotIdsToUpload).toEqual([sampleId]);
    await pressIGSN(getSamplesApi, sampleId);
    expect(isAskedToUpload()).toBe(true);
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('asks for an upload after a Sample Spot is unlinked', async () => {
    const {getSamplesApi, store} = renderSelected(sampleSpot({...sample, strabosamples_id: 'abc-123'}));
    ReactTestRenderer.act(() => {
      getSamplesApi().unlinkSample();
    });
    expect(store.getState().spot.spots[sampleId].properties.samples[0].strabosamples_id).toBeUndefined();
    expect(store.getState().project.sampleSpotIdsToUpload).toEqual([sampleId]);
    await pressIGSN(getSamplesApi, sampleId);
    expect(isAskedToUpload()).toBe(true);
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  // A legacy sample is uploaded as part of its parent, so the parent is what waits for the upload
  it('asks for an upload after a sample kept on its parent is unlinked', async () => {
    const linkedSample = {...sample, strabosamples_id: 'abc-123'};
    const parentWithSample = {...parent, properties: {...parent.properties, samples: [linkedSample]}};
    const {getSamplesApi, store} = renderSelected(parentWithSample, [linkedSample]);
    ReactTestRenderer.act(() => {
      getSamplesApi().unlinkSample();
    });
    expect(store.getState().spot.spots[parentId].properties.samples[0].strabosamples_id).toBeUndefined();
    expect(store.getState().project.sampleSpotIdsToUpload).toEqual([parentId]);
    await pressIGSN(getSamplesApi, parentId);
    expect(isAskedToUpload()).toBe(true);
    expect(Linking.openURL).not.toHaveBeenCalled();
  });
});

// The server keeps only one Field sample's link to a StraboSamples sample, so linking one moves the link to it
describe('linking a sample another sample in the project is linked to', () => {
  const otherSampleSpotId = 1756000000003;
  const legacySampleId = 1756000000004;
  const strabosample = {experimental_data: {id: 'e1'}, id: 'abc-123', name: 'Sample 1'};
  const sampleSpot = {properties: {id: sampleId, isSample: true, samples: [sample]}, type: 'Feature'};
  const otherSampleSpot = {
    properties: {
      experimental_data: {id: 'e1'}, id: otherSampleSpotId, isSample: true,
      samples: [{id: otherSampleSpotId, sample_id_name: 'Sample 2', strabosamples_id: 'abc-123'}],
    },
    type: 'Feature',
  };
  const parentWithLinkedSample = {...parent, properties: {...parent.properties, samples: [
    {id: sampleId}, {id: legacySampleId, sample_id_name: 'Sample 3', strabosamples_id: 'abc-123'},
  ]}};

  const linkSampleSpot = (spots) => {
    const {getSamplesApi, store} = renderSamplesApi({
      datasets: {12: {id: 12, spotIds: Object.keys(spots).map(Number)}}, selectedSpot: sampleSpot, spots: spots,
    });
    ReactTestRenderer.act(() => {
      getSamplesApi().linkSample(strabosample);
    });
    return store.getState();
  };

  it('unlinks the other Sample Spot, clears its Experimental data and marks it for upload', () => {
    const state = linkSampleSpot({[sampleId]: sampleSpot, [otherSampleSpotId]: otherSampleSpot});
    expect(state.spot.spots[sampleId].properties.samples[0].strabosamples_id).toBe('abc-123');
    expect(state.spot.spots[otherSampleSpotId].properties.samples[0]).toEqual(
      {id: otherSampleSpotId, sample_id_name: 'Sample 2'});
    expect(state.spot.spots[otherSampleSpotId].properties.experimental_data).toBeUndefined();
    expect(state.project.sampleSpotIdsToUpload).toEqual(expect.arrayContaining([sampleId, otherSampleSpotId]));
  });

  it('unlinks a sample kept on its parent, leaving the parent\'s other samples alone', () => {
    const state = linkSampleSpot({[sampleId]: sampleSpot, [parentId]: parentWithLinkedSample});
    expect(state.spot.spots[parentId].properties.samples).toEqual(
      [{id: sampleId}, {id: legacySampleId, sample_id_name: 'Sample 3'}]);
    expect(state.project.sampleSpotIdsToUpload).toEqual(expect.arrayContaining([sampleId, parentId]));
  });

  // Linking a sample kept on its parent turns it into a stub there, which moving the link must not undo
  it('keeps the stub when the parent holds both the sample being linked and the one losing the link', () => {
    const legacySample = {id: sampleId, sample_id_name: 'Sample 1'};
    const parentWithBoth = {...parent, properties: {...parent.properties, samples: [
      legacySample, {id: legacySampleId, sample_id_name: 'Sample 3', strabosamples_id: 'abc-123'},
    ]}};
    const {getSamplesApi, store} = renderSamplesApi({
      datasets: {12: {id: 12, spotIds: [parentId]}}, selectedAttributes: [legacySample], selectedSpot: parentWithBoth,
      spots: {[parentId]: parentWithBoth},
    });
    ReactTestRenderer.act(() => {
      getSamplesApi().linkSample(strabosample);
    });
    const state = store.getState();
    expect(state.spot.spots[sampleId].properties.samples[0].strabosamples_id).toBe('abc-123');
    expect(state.spot.spots[parentId].properties.samples).toEqual(
      [{id: sampleId}, {id: legacySampleId, sample_id_name: 'Sample 3'}]);
  });

  it('leaves samples linked to other StraboSamples samples alone', () => {
    const linkedElsewhere = {...otherSampleSpot, properties: {...otherSampleSpot.properties,
      samples: [{id: otherSampleSpotId, strabosamples_id: 'other'}]}};
    const state = linkSampleSpot({[sampleId]: sampleSpot, [otherSampleSpotId]: linkedElsewhere});
    expect(state.spot.spots[otherSampleSpotId]).toEqual(linkedElsewhere);
    expect(state.project.sampleSpotIdsToUpload).toEqual([sampleId]);
  });
});
