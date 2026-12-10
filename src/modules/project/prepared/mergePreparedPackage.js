import {isEmpty} from '../../../shared/helpers';
import {mergeTemplates} from '../../templates/templates.helpers';

// Folds a newer package of a prepared project into the student's copy of that project. The student's copy is the
// one kept: everything in it stays as it is, and the package only adds what the copy doesn't have yet - new tags,
// custom maps, Spots, datasets and the like. A tag both have keeps the student's values, filling in only the fields
// the student's copy lacks, and keeps the Spots tagged on either side. Custom maps are the exception: they are the
// instructor's to change, so a map both have takes the package's version. Maps only the student has are kept.

const union = (existing = [], incoming = []) => [...new Set([...existing, ...incoming])];

// Items matched by id take the package's copy, in the student's order; the package's new ones go on the end
const replaceOrAppendById = (existing = [], incoming = []) => {
  const incomingById = new Map(incoming.map(item => [String(item?.id), item]));
  const existingIds = new Set(existing.map(item => String(item?.id)));
  return [
    ...existing.map(item => incomingById.get(String(item?.id)) || item),
    ...incoming.filter(item => !existingIds.has(String(item?.id))),
  ];
};

const mergeTag = (existingTag, packageTag) => {
  const merged = {...packageTag, ...existingTag};
  if (existingTag.spots || packageTag.spots) merged.spots = union(existingTag.spots, packageTag.spots);
  if (existingTag.features || packageTag.features) {
    merged.features = {...existingTag.features};
    Object.entries(packageTag.features || {}).forEach(([spotId, featureIds]) => {
      merged.features[spotId] = union(merged.features[spotId], featureIds);
    });
  }
  return merged;
};

const mergeTags = (existingTags = [], packageTags = []) => {
  let addedCount = 0;
  const merged = [...existingTags];
  packageTags.forEach((packageTag) => {
    const index = merged.findIndex(tag => String(tag.id) === String(packageTag.id));
    if (index >= 0) merged[index] = mergeTag(merged[index], packageTag);
    else {
      merged.push(packageTag);
      addedCount++;
    }
  });
  return {addedCount, tags: merged};
};

const mergeDatasets = (existingDatasets = {}, packageDatasets = {}, timestamp) => {
  const merged = {...existingDatasets};
  Object.values(packageDatasets).forEach((packageDataset) => {
    const existingDataset = merged[packageDataset.id];
    if (!existingDataset) merged[packageDataset.id] = packageDataset;
    else {
      const spotIds = union(existingDataset.spotIds, packageDataset.spotIds);
      if (spotIds.length !== (existingDataset.spotIds || []).length) {
        merged[packageDataset.id] = {...existingDataset, modified_timestamp: timestamp, spotIds: spotIds};
      }
    }
  });
  return merged;
};

// current: {project, datasets, spots, customMaps, offlineMaps} as they are open now. packageData: the package's
// data.json. The package's project name replaces the student's, as it is the camp's name to the instructor.
export const mergePreparedPackage = (current, packageData, timestamp = Date.now()) => {
  const packageProjectDb = packageData.projectDb || {};
  const packageProject = packageProjectDb.project || packageProjectDb;
  const {project, datasets, spots = {}, customMaps = {}, offlineMaps = {}} = current;

  const {addedCount: addedTagCount, tags} = mergeTags(project.tags, packageProject.tags);
  const {mergedTemplates} = mergeTemplates(project.templates || {}, packageProject.templates || {});
  const packageName = packageProject.description?.project_name;

  const mergedProject = {
    ...packageProject,
    ...project,
    description: {
      ...packageProject.description,
      ...project.description,
      ...(isEmpty(packageName) ? {} : {project_name: packageName}),
    },
    modified_timestamp: timestamp,
    other_features: union(project.other_features, packageProject.other_features),
    other_maps: replaceOrAppendById(project.other_maps, packageProject.other_maps),
    preferences: {...packageProject.preferences, ...project.preferences},
    relationship_types: union(project.relationship_types, packageProject.relationship_types),
    tags: tags,
    templates: mergedTemplates,
  };

  const packageSpots = packageData.spotsDb || {};
  const packageCustomMaps = packageData.otherMapsDb || {};
  const packageOfflineMaps = packageData.mapNamesDb || {};
  const getNewIds = (existing, incoming) => Object.keys(incoming).filter(id => !existing[id]);
  const addedSpotIds = getNewIds(spots, packageSpots);

  return {
    // The ids of the package's Spots the student's copy didn't have
    addedSpotIds: addedSpotIds,
    counts: {
      customMaps: getNewIds(customMaps, packageCustomMaps).length,
      offlineMaps: getNewIds(offlineMaps, packageOfflineMaps).length,
      spots: addedSpotIds.length,
      tags: addedTagCount,
    },
    customMaps: {...customMaps, ...packageCustomMaps},
    datasets: mergeDatasets(datasets, packageProjectDb.datasets, timestamp),
    // The device's own entry for a map it already has is kept, since its tiles are already set up there
    offlineMaps: {...packageOfflineMaps, ...offlineMaps},
    project: mergedProject,
    spots: {...packageSpots, ...spots},
  };
};

export const describeMergeCounts = ({customMaps, offlineMaps, spots, tags}) => {
  const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
  const added = [
    tags && plural(tags, 'tag'),
    customMaps && plural(customMaps, 'custom map'),
    offlineMaps && plural(offlineMaps, 'offline map'),
    spots && plural(spots, 'Spot'),
  ].filter(Boolean);
  return isEmpty(added) ? 'Nothing new was added; the package had nothing your project lacked.'
    : 'Added ' + added.join(', ') + '.';
};
