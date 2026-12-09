const OBSERVATION_SECTIONS = ['rocks', 'fossils', 'minerals', 'orientation'];

// Rockd reads a photo as a string (a new one is its file name), so an existing photo id goes back as a string too
const photoAsString = photo => (photo == null ? photo : String(photo));

const getObservationSections = observation => (
  OBSERVATION_SECTIONS.reduce((acc, key) => ({...acc, [key]: observation?.[key] ?? {}}), {})
);

// Rockd names a new photo by its file name, and the check-in response gives it back as local_id to match the upload
export const getRockdImageName = image => `${image.id}.jpg`;

// The ids of the Spot's images already in Rockd. A check-in sent before the Spot kept that record holds one photo for
// each image sent, and those were the Spot's first images.
export const getSentImageIds = (spot, checkin) => {
  if (spot.properties.rockd_image_ids) return spot.properties.rockd_image_ids;
  const photoCount = (checkin.photo ? 1 : 0) + (checkin.observations ?? []).filter(obs => obs.photo).length;
  return (spot.properties.images ?? []).slice(0, photoCount).map(image => image.id);
};

// Rockd replaces the whole check-in on an edit, so start from the check-in as Rockd holds it and change only the
// fields that come from the Spot. Converted without images, the Spot gives at most one observation: its data, which
// Rockd keeps as the observation without a photo. The photo observations are sent back untouched, since one left out
// is deleted. Each new image is added as a photo observation without an obs_id, or as the cover if the check-in has
// none.
export const buildCheckinUpdate = (checkin, converted, token, newImages = []) => {
  const observations = (checkin.observations ?? [])
    .map(obs => ({...obs, obs_id: String(obs.obs_id), photo: photoAsString(obs.photo)}));
  const dataObsIndex = observations.findIndex(obs => !obs.photo);
  const convertedData = converted.observations?.[0];

  if (dataObsIndex !== -1) {
    observations[dataObsIndex] = {...observations[dataObsIndex], ...getObservationSections(convertedData)};
  }
  else if (convertedData) observations.unshift(getObservationSections(convertedData));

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
    observations: [...observations, ...newPhotoObservations],
  };
};
