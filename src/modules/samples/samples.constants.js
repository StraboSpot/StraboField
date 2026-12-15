export const SAMPLE_FORM_NAME = ['general', 'samples'];

// Relevant keys for sample quick-entry modal
export const SAMPLE_TYPE_KEY = ['sample_type', 'material_type'];
export const SAMPLE_FIRST_KEYS = ['sample_id_name', 'label', 'sample_description'];
// IGSNs are minted on strabospot.org and arrive with the sample, so the app only ever shows one
export const SAMPLE_IGSN_KEY = 'Sample_IGSN';
// Where an uploaded sample is sent on to SESAR, which strabospot.org does not do by itself
export const SAMPLES_PAGE_URL = 'https://strabospot.org/my_samples.php';
export const SAMPLE_INPLACENESS_KEY = 'inplaceness_of_sample';
export const SAMPLE_ORIENTED_KEY = 'oriented_sample';

// StraboSamples field -> Field sample key(s), for filling in a sample linked to StraboSamples. The name goes to both
// the sample's name and its label, which is what the sample is called in a list. Latitude and longitude aren't here:
// a Field sample's location is its Spot's geometry, so they are compared on their own as SAMPLE_LOCATION_KEY.
// What StraboMicro and StraboExperimental hold for a linked sample, kept on the Sample Spot under the same keys the
// sample detail gives them
export const STRABOSAMPLES_LINKED_DATA_KEYS = ['micro_data', 'experimental_data'];
// The userpkey of a linked StraboSamples sample's owner, kept on the Sample Spot as a string. StraboSamples answers
// with a 404 for a sample asked for under anyone else's, so a collaborator on the project needs it to find the sample.
export const STRABOSAMPLES_OWNER_KEY = 'strabosamples_owner';

// Whether the server has a sample's link to StraboSamples: on its Spot, not yet, or on a different Field sample's Spot
export const LINK_STATUS = {ELSEWHERE: 'elsewhere', NOT_UPLOADED: 'notUploaded', UPLOADED: 'uploaded'};

export const LINKED_ELSEWHERE_MESSAGE = 'StraboSamples has this sample linked to a different Field sample, and only'
  + ' one can hold the link. To move it here, unlink this sample and link it again.';

// The tabs of a linked sample's detail: the Field sample itself, then each app's data kept on its Sample Spot.
export const SAMPLE_DETAIL_TABS = [
  {key: 'field'},
  {key: 'micro', dataKey: 'micro_data'},
  {key: 'experimental', dataKey: 'experimental_data'},
];

// The key a difference in location is reviewed under, alongside the sample's own fields
export const SAMPLE_LOCATION_KEY = 'location';
// Coordinates are compared to no more decimal places than StraboSamples gives them, and never more than this many
export const SAMPLE_LOCATION_MAX_DECIMALS = 5;

// StraboSamples needs the sample owner's user id, which is downloaded again when the saved profile lacks it
export const MISSING_STRABO_USER_ID_MESSAGE = 'Your StraboSpot user id couldn\'t be loaded from the server. Check'
  + ' your connection and try again.';

export const STRABOSAMPLES_FIELD_MAP = {
  name: ['sample_id_name', 'label'],
  igsn: 'Sample_IGSN',
  description: 'sample_description',
  notes: 'sample_notes',
  display_sample_type: 'material_type',
  display_sample_purpose: 'main_sampling_purpose',
};
