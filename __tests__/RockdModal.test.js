import React from 'react';

import {ListItem} from '@rn-vui/base';
import RNFS from 'react-native-fs';
import ReactTestRenderer from 'react-test-renderer';

import RockdModal from '../src/services/data-intergration/macrostrat/RockdModal';
import OutlineButton from '../src/shared/ui/buttons/OutlineButton';

const mockConvertSpot = jest.fn();
const mockDeleteTempImagesFolder = jest.fn();
const mockDispatch = jest.fn();
const mockDoesDeviceDirExist = jest.fn();
const mockDownloadImageAndSave = jest.fn();
const mockGetCheckin = jest.fn();
const mockPostCheckin = jest.fn();
const mockPostImage = jest.fn();
const mockResizeImageForUpload = jest.fn();
const mockUpdateCheckin = jest.fn();
let mockModalProps;
let mockState;

jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
  useSelector: selector => selector(mockState),
}));
jest.mock('../src/assets/images/logos/rockd_transparent.png', () => 1);
jest.mock('../src/modules/images/useImageSize', () => () => ({resizeImageForUpload: mockResizeImageForUpload}));
jest.mock('../src/modules/images/useImageThumbnails', () => () => ({
  areImageThumbnailsLoading: {},
  imageThumbnailURIs: {},
}));
jest.mock('../src/modules/spots/spots.slice', () => ({
  editedSpotProperties: payload => ({payload, type: 'editedSpotProperties'}),
  syncedSpotToRockd: spotId => ({payload: spotId, type: 'syncedSpotToRockd'}),
}));
jest.mock('../src/modules/user/userProfile.slice', () => ({
  setMacrostratToken: jest.fn(),
}));
jest.mock('../src/services/device/useDevice', () => () => ({
  deleteTempImagesFolder: mockDeleteTempImagesFolder,
  doesDeviceDirExist: mockDoesDeviceDirExist,
  downloadImageAndSave: mockDownloadImageAndSave,
}));
jest.mock('../src/services/network/useServerRequests', () => () => ({
  convertSpotToMacrostrat: mockConvertSpot,
  getCheckinFromRockd: mockGetCheckin,
  openMacrostratLogin: jest.fn(),
  postCheckinImageToRockd: mockPostImage,
  postCheckinToRockd: mockPostCheckin,
  updateCheckinInRockd: mockUpdateCheckin,
}));
jest.mock('../src/store/ConfigureStore', () => ({store: {getState: () => mockState}}));
jest.mock('../src/shared/ui/modals/ModalWrapper', () => (props) => {
  mockModalProps = props;
  return props.children;
});
jest.mock('../src/utils/animations/LottieAnimations', () => () => null);

const images = [{id: 1}, {id: 2}, {id: 3}];

// What Rockd returns for a check-in sent with images 2 (the cover), 1 and 3
const photos = [
  {type: 'checkin', id: 99, local_id: '2.jpg'},
  {type: 'obs', id: 501, local_id: '1.jpg'},
  {type: 'obs', id: 502, local_id: '3.jpg'},
];

const renderModal = async () => {
  let renderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(<RockdModal closeModal={jest.fn()} isVisible={true}/>);
  });
  return renderer;
};

const convertedImageIds = () => mockConvertSpot.mock.lastCall[0].properties.images.map(image => image.id);

const postedImages = () => mockPostImage.mock.calls.map(([type, id]) => [type, id]);

const pressButton = (renderer, title) => ReactTestRenderer.act(
  () => renderer.root.findAllByType(OutlineButton).find(button => button.props.title === title).props.onPress());

const selectImage = (renderer, index) => ReactTestRenderer.act(
  () => renderer.root.findAllByType(ListItem.CheckBox)[index].props.onPress());

const sendCheckIn = () => ReactTestRenderer.act(() => mockModalProps.onActionPressed());

describe('RockdModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const spot = {properties: {id: 10, images}};
    mockState = {
      connections: {imageFileVersions: {}},
      spot: {selectedSpot: spot, spots: {10: spot}},
      user: {macrostrat: {token: 'rockd-token'}},
    };
    // Spot edits land in the state the modal reads, as the store would make them
    mockDispatch.mockImplementation((action) => {
      if (action.type !== 'editedSpotProperties') return;
      const {field, spotId = 10, value} = action.payload;
      mockState.spot.spots[spotId].properties[field] = value;
    });
    mockGetCheckin.mockResolvedValue({success: {data: [{checkin_id: 99, photo: 77, observations: []}]}});
    mockUpdateCheckin.mockResolvedValue({success: {data: {photos: []}}});
    mockConvertSpot.mockResolvedValue({spot_id: 10});
    mockDoesDeviceDirExist.mockResolvedValue(true);
    mockDownloadImageAndSave.mockResolvedValue(false);
    mockPostCheckin.mockResolvedValue({success: {data: {checkin_id: 99, photos}}});
    mockPostImage.mockResolvedValue({success: {}});
    mockResizeImageForUpload.mockImplementation(async image => image);
    RNFS.readFile.mockResolvedValue('encoded');
  });

  afterEach(() => jest.restoreAllMocks());

  it('asks for a cover image before sending anything', async () => {
    const renderer = await renderModal();

    expect(renderer.root.findAllByType(ListItem.CheckBox)).toHaveLength(3);
    expect(mockModalProps.disabled).toBe(true);
    expect(mockConvertSpot).not.toHaveBeenCalled();
  });

  it('sends the cover first, then every image to the id Rockd gave it', async () => {
    const renderer = await renderModal();
    await selectImage(renderer, 1);
    expect(mockModalProps.disabled).toBe(false);
    await sendCheckIn();

    expect(convertedImageIds()).toEqual([2, 1, 3]);
    expect(mockPostCheckin).toHaveBeenCalledWith({spot_id: 10, token: 'rockd-token'});
    expect(postedImages()).toEqual([['checkin', 99], ['obs', 501], ['obs', 502]]);
    expect(mockPostImage).toHaveBeenCalledWith('checkin', 99, 'encoded', 'rockd-token');
    expect(RNFS.readFile.mock.calls[0][0]).toMatch(/\/2\.jpg$/);
    expect(mockDeleteTempImagesFolder).toHaveBeenCalled();
  });

  it('has no way to send without a cover image when there are images', async () => {
    const renderer = await renderModal();

    expect(renderer.root.findAllByType(OutlineButton).map(button => button.props.title)).not.toContain('Do Not Include');
    expect(mockModalProps.disabled).toBe(true);
  });

  it('asks for a cover image before updating a check-in that has none', async () => {
    Object.assign(mockState.spot.spots[10].properties, {rockd_checkin_id: 99, rockd_photos: []});
    mockGetCheckin.mockResolvedValue({success: {data: [{checkin_id: 99, photo: null, observations: []}]}});
    mockUpdateCheckin.mockResolvedValue({success: {data: {photos}}});

    const renderer = await renderModal();
    expect(renderer.root.findAllByType(ListItem.CheckBox)).toHaveLength(3);
    expect(mockModalProps.disabled).toBe(true);
    expect(mockUpdateCheckin).not.toHaveBeenCalled();

    await selectImage(renderer, 1);
    await sendCheckIn();

    const update = mockUpdateCheckin.mock.lastCall[0];
    expect(update.photo).toBe('2.jpg');
    expect(update.observations.map(obs => obs.photo)).toEqual(['1.jpg', '3.jpg']);
    expect(mockPostCheckin).not.toHaveBeenCalled();
    expect(mockState.spot.spots[10].properties.rockd_photos.find(photo => photo.cover).image_id).toBe(2);
  });

  it('updates a check-in that has a cover without asking for one', async () => {
    Object.assign(mockState.spot.spots[10].properties, {rockd_checkin_id: 99, rockd_photos: []});
    mockUpdateCheckin.mockResolvedValue({success: {data: {photos}}});

    await renderModal();

    expect(mockUpdateCheckin.mock.lastCall[0].photo).toBe('77');
  });

  it('gets an image missing from this device from StraboSpot before offering it', async () => {
    mockDoesDeviceDirExist.mockImplementation(async uri => !uri.includes('2.jpg'));
    mockDownloadImageAndSave.mockResolvedValue(true);

    const renderer = await renderModal();

    expect(mockDownloadImageAndSave).toHaveBeenCalledWith(2);
    expect(renderer.root.findAllByType(ListItem.CheckBox)).toHaveLength(3);
  });

  it('offers and sends only the images it has, and says how many were not sent', async () => {
    mockDoesDeviceDirExist.mockImplementation(async uri => !uri.includes('2.jpg'));

    const renderer = await renderModal();
    expect(renderer.root.findAllByType(ListItem.CheckBox)).toHaveLength(2);
    await selectImage(renderer, 1);
    await sendCheckIn();

    expect(convertedImageIds()).toEqual([3, 1]);
    expect(postedImages()).toEqual([['obs', 501], ['obs', 502]]);
    expect(JSON.stringify(renderer.toJSON())).toContain('1 image is not on this device or on StraboSpot');
  });

  it('checks in straight away with none of the images to be had, and says so', async () => {
    mockDoesDeviceDirExist.mockResolvedValue(false);

    const renderer = await renderModal();

    expect(convertedImageIds()).toEqual([]);
    expect(mockPostImage).not.toHaveBeenCalled();
    expect(JSON.stringify(renderer.toJSON())).toContain('3 images are not on this device or on StraboSpot');
  });

  it('marks the Spot as in step with Rockd once everything is sent', async () => {
    const renderer = await renderModal();
    await selectImage(renderer, 1);
    await sendCheckIn();

    expect(mockDispatch).toHaveBeenCalledWith({payload: 10, type: 'syncedSpotToRockd'});
  });

  it('does not mark the Spot as in step with Rockd while images are still to send', async () => {
    mockPostImage.mockResolvedValueOnce({error: {message: 'Image too large'}});

    const renderer = await renderModal();
    await selectImage(renderer, 1);
    await sendCheckIn();

    expect(mockDispatch).not.toHaveBeenCalledWith({payload: 10, type: 'syncedSpotToRockd'});
  });

  it('checks in straight away for a Spot with no images', async () => {
    mockState.spot.selectedSpot.properties.images = undefined;

    const renderer = await renderModal();

    expect(mockPostCheckin).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(renderer.toJSON())).not.toContain('not sent');
  });

  it('retries only the images not yet sent, without a second check-in', async () => {
    mockPostImage.mockResolvedValueOnce({success: {}}).mockResolvedValueOnce({error: {message: 'Image too large'}});

    const renderer = await renderModal();
    await selectImage(renderer, 1);
    await sendCheckIn();
    expect(JSON.stringify(renderer.toJSON())).toContain('Image too large');

    mockPostImage.mockClear();
    await pressButton(renderer, 'Retry');

    expect(mockPostCheckin).toHaveBeenCalledTimes(1);
    expect(postedImages()).toEqual([['obs', 501], ['obs', 502]]);
  });

  it('sends the images left unsent when the window is opened again, then updates the check-in', async () => {
    mockPostImage.mockResolvedValueOnce({success: {}}).mockRejectedValueOnce(new Error('Network request failed'));

    const firstRenderer = await renderModal();
    await selectImage(firstRenderer, 1);
    await sendCheckIn();
    expect(JSON.stringify(firstRenderer.toJSON())).toContain('Network request failed');
    await ReactTestRenderer.act(() => firstRenderer.unmount());

    mockPostImage.mockClear();
    const renderer = await renderModal();

    expect(mockPostCheckin).toHaveBeenCalledTimes(1);
    expect(postedImages()).toEqual([['obs', 501], ['obs', 502]]);
    expect(mockUpdateCheckin).toHaveBeenCalledTimes(1);
    expect(mockState.spot.spots[10].properties.rockd_photos.some(photo => photo.upload)).toBe(false);
    expect(mockDispatch).toHaveBeenCalledWith({payload: 10, type: 'syncedSpotToRockd'});
    expect(JSON.stringify(renderer.toJSON())).toContain('Successfully updated the check-in in Rockd!');
  });

  it('does not add the cover again when the update after a finished send is retried', async () => {
    mockPostImage.mockResolvedValueOnce({error: {message: 'Image too large'}});
    mockGetCheckin.mockRejectedValueOnce(new Error('Network request failed'));

    const renderer = await renderModal();
    await selectImage(renderer, 1);
    await sendCheckIn();
    await pressButton(renderer, 'Retry');
    expect(JSON.stringify(renderer.toJSON())).toContain('Network request failed');
    await pressButton(renderer, 'Retry');

    expect(mockUpdateCheckin).toHaveBeenCalledTimes(1);
    expect(mockUpdateCheckin.mock.lastCall[0]).toMatchObject({observations: [], photo: '77'});
  });

  it('stops waiting for an unsent image the Spot no longer has', async () => {
    mockPostImage.mockResolvedValueOnce({success: {}}).mockRejectedValueOnce(new Error('Network request failed'));

    const firstRenderer = await renderModal();
    await selectImage(firstRenderer, 1);
    await sendCheckIn();
    await ReactTestRenderer.act(() => firstRenderer.unmount());

    mockState.spot.spots[10].properties.images = [{id: 2}, {id: 3}];
    mockPostImage.mockClear();
    await renderModal();

    expect(postedImages()).toEqual([['obs', 502]]);
  });

  it('keeps the selected cover when retrying a failed check-in', async () => {
    mockPostCheckin.mockResolvedValueOnce({error: {message: 'Invalid check-in'}});

    const renderer = await renderModal();
    await selectImage(renderer, 2);
    await sendCheckIn();
    expect(JSON.stringify(renderer.toJSON())).toContain('Invalid check-in');
    expect(mockPostImage).not.toHaveBeenCalled();

    await pressButton(renderer, 'Retry');

    expect(mockPostCheckin).toHaveBeenCalledTimes(2);
    expect(convertedImageIds()).toEqual([3, 1, 2]);
  });
});
