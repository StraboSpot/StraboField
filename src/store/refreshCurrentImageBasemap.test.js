import {configureStore, createListenerMiddleware} from '@reduxjs/toolkit';

import {refreshCurrentImageBasemapListener} from './refreshCurrentImageBasemap';
import mapReducer, {setCurrentImageBasemap} from '../modules/maps/maps.slice';
import spotReducer, {addedSpotsFromServer} from '../modules/spots/spots.slice';

const imageBasemap = {annotated: true, height: 600, id: 1756000000011, modified_timestamp: 100, width: 800};
const spotWithImage = image => ({properties: {id: 1756000000001, images: [image]}, type: 'Feature'});

const makeStore = () => {
  const listenerMiddleware = createListenerMiddleware();
  listenerMiddleware.startListening(refreshCurrentImageBasemapListener);
  return configureStore({
    middleware: getDefaultMiddleware => getDefaultMiddleware({immutableCheck: false, serializableCheck: false})
      .prepend(listenerMiddleware.middleware),
    preloadedState: {spot: {...spotReducer(undefined, {type: ''}), spots: {1756000000001: spotWithImage(imageBasemap)}}},
    reducer: {map: mapReducer, spot: spotReducer},
  });
};

describe('the open image basemap after its image changes', () => {
  it('takes the redrawn image a pull brings in', () => {
    const store = makeStore();
    store.dispatch(setCurrentImageBasemap(imageBasemap));
    const redrawn = {...imageBasemap, height: 900, modified_timestamp: 200, width: 1200};
    store.dispatch(addedSpotsFromServer([spotWithImage(redrawn)]));
    expect(store.getState().map.currentImageBasemap).toEqual(redrawn);
  });

  it('matches the image when the server sends its id as a string', () => {
    const store = makeStore();
    store.dispatch(setCurrentImageBasemap(imageBasemap));
    const redrawn = {...imageBasemap, id: String(imageBasemap.id), modified_timestamp: 200};
    store.dispatch(addedSpotsFromServer([spotWithImage(redrawn)]));
    expect(store.getState().map.currentImageBasemap).toEqual(redrawn);
  });

  it('leaves the map alone when no image basemap is open', () => {
    const store = makeStore();
    store.dispatch(addedSpotsFromServer([spotWithImage({...imageBasemap, modified_timestamp: 200})]));
    expect(store.getState().map.currentImageBasemap).toBeUndefined();
  });

  it('keeps the open basemap when a pull changes other Spots', () => {
    const store = makeStore();
    store.dispatch(setCurrentImageBasemap(imageBasemap));
    const before = store.getState().map.currentImageBasemap;
    store.dispatch(addedSpotsFromServer([{properties: {id: 1756000000002, name: 'Other'}, type: 'Feature'}]));
    expect(store.getState().map.currentImageBasemap).toBe(before);
  });
});
