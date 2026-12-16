import {isEmpty} from '../../../shared/helpers';

const OBSERVATION_SECTIONS = ['rocks', 'fossils', 'minerals', 'orientation'];

// Rockd reads a photo as a string (a new one is its file name), so an existing photo id goes back as a string too
const photoAsString = photo => (photo == null ? photo : String(photo));

const hasObservationData = observation => (
  OBSERVATION_SECTIONS.some(key => Object.values(observation[key] ?? {}).some(value => !isEmpty(value)))
);

const getObservationSections = observation => (
  OBSERVATION_SECTIONS.reduce((acc, key) => ({...acc, [key]: observation?.[key] ?? {}}), {})
);

// Rockd names a new photo by its file name, and the check-in response gives it back as local_id to match the upload
export const getRockdImageName = image => `${image.id}.jpg`;

// Which of the Spot's images Rockd holds, from the photos a check-in or update response lists: each comes back with
// its file name (local_id) and the id its file is posted to, the observation's for every photo but the cover.
// The cover is marked, with obs_id null, since Rockd can't delete it. Until its file is sent, each photo keeps where to
// send it (upload), so a send cut off part way can be finished later, even after the Rockd window is closed.
export const getPhotoRecord = (response, images, coverName) => (
  (response?.success?.data?.photos ?? []).reduce((acc, photo) => {
    const image = images.find(i => getRockdImageName(i) === photo.local_id);
    if (!image) return acc;
    const upload = {id: photo.id, type: photo.type};
    return [...acc, photo.local_id === coverName ? {image_id: image.id, obs_id: null, cover: true, upload}
      : {image_id: image.id, obs_id: String(photo.id), upload}];
  }, [])
);

// The image files Rockd is still waiting for, for the images the Spot still has
export const getPendingUploads = (spot) => {
  const images = spot?.properties?.images ?? [];
  return (spot?.properties?.rockd_photos ?? []).reduce((acc, photo) => {
    const image = photo.upload && images.find(i => i.id === photo.image_id);
    return image ? [...acc, {...photo.upload, image}] : acc;
  }, []);
};

// The record with the files of these images no longer waiting to be sent
export const withUploadsDone = (rockdPhotos, imageIds) => (
  (rockdPhotos ?? []).map(({upload, ...photo}) => (
    upload && !imageIds.includes(photo.image_id) ? {...photo, upload} : photo
  ))
);

// The image the Spot's check-in shows as its overview in Rockd. A record kept before the cover was marked still has it
// as the one image with no observation; with more than one, an older record gave them none and the cover is unknown.
export const getRockdCoverImageId = (spot) => {
  const {rockd_checkin_id: checkinId, rockd_photos: rockdPhotos = []} = spot?.properties ?? {};
  if (!checkinId) return undefined;
  const markedCover = rockdPhotos.find(photo => photo.cover);
  if (markedCover) return markedCover.image_id;
  const withoutObservation = rockdPhotos.filter(photo => !photo.obs_id);
  return withoutObservation.length === 1 ? withoutObservation[0].image_id : undefined;
};

// A Spot with a check-in has changes Rockd doesn't have yet once it was changed after its last send or update. A Spot
// sent before the sync time was kept has no record of it, so it may have changes too.
export const hasChangesNotInRockd = spot => (
  !!spot?.properties?.rockd_checkin_id
  && !(spot.properties.rockd_synced_timestamp >= spot.properties.modified_timestamp)
);

// The Spot's record of its images in Rockd. A Spot sent before the record kept observation ids has only the image
// ids, and one sent before that only a count of photos in Rockd, which were the Spot's first images. Neither says
// which observation holds which image, so those images get no obs_id and are never deleted.
export const getRockdPhotos = (spot, checkin) => {
  if (spot.properties.rockd_photos) return spot.properties.rockd_photos;
  if (spot.properties.rockd_image_ids) {
    return spot.properties.rockd_image_ids.map(imageId => ({image_id: imageId, obs_id: null}));
  }
  const photoCount = (checkin.photo ? 1 : 0) + (checkin.observations ?? []).filter(obs => obs.photo).length;
  return (spot.properties.images ?? []).slice(0, photoCount).map(image => ({image_id: image.id, obs_id: null}));
};

// The photos in Rockd of the images the Spot no longer has, if their observations are still in the check-in
export const getRemovedPhotos = (rockdPhotos, checkin, spotImages) => {
  const spotImageIds = (spotImages ?? []).map(image => image.id);
  const obsIds = (checkin.observations ?? []).map(obs => String(obs.obs_id));
  return rockdPhotos.filter(photo => (
    photo.obs_id && !spotImageIds.includes(photo.image_id) && obsIds.includes(photo.obs_id)
  ));
};

// Rockd replaces the whole check-in on an edit, so start from the check-in as Rockd holds it and change only the
// fields that come from the Spot. Converted without images, the Spot gives at most one observation: its data, which
// Rockd keeps as the observation without a photo. The photo observations are sent back untouched, since one left out
// is deleted. Each new image is added as a photo observation without an obs_id, or as the cover if the check-in has
// none. A removed image's observation is left out, which deletes it, unless it has data of its own, in which case it
// is sent with no photo so that only the photo is deleted.
export const buildCheckinUpdate = (checkin, converted, token, newImages = [], removedObsIds = []) => {
  const observations = (checkin.observations ?? [])
    .map(obs => ({...obs, obs_id: String(obs.obs_id), photo: photoAsString(obs.photo)}));
  const dataObsIndex = observations.findIndex(obs => !obs.photo);
  const convertedData = converted.observations?.[0];

  if (dataObsIndex !== -1) {
    observations[dataObsIndex] = {...observations[dataObsIndex], ...getObservationSections(convertedData)};
  }
  else if (convertedData) observations.unshift(getObservationSections(convertedData));

  const keptObservations = observations
    .filter(obs => !removedObsIds.includes(obs.obs_id) || hasObservationData(obs))
    .map(obs => (removedObsIds.includes(obs.obs_id) ? {...obs, photo: null} : obs));

  const [newCover, ...newObservationImages] = checkin.photo ? [undefined, ...newImages] : newImages;
  const newPhotoObservations = newObservationImages.map(image => ({
    ...getObservationSections(),
    new_obs_id: `${image.id}_${checkin.checkin_id}`,
    photo: getRockdImageName(image),
  }));

  return {
    ...checkin,
    token,
    checkin_id: String(checkin.checkin_id),
    photo: newCover ? getRockdImageName(newCover) : photoAsString(checkin.photo),
    notes: converted.notes,
    lat: converted.lat,
    lng: converted.lng,
    created: converted.created,
    rating: checkin.rating ?? 0,
    // Rockd reports a private check-in as status 2, and one sent without `private` becomes public
    private: checkin.status === 2,
    observations: [...keptObservations, ...newPhotoObservations],
  };
};
