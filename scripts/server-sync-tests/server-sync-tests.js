#!/usr/bin/env node

// Measures how the StraboSpot server handles writes that matter for sync: which endpoints overwrite or combine, which
// refuse an older copy, which delete what they are not sent, and which move dataset and project timestamps. Each test
// runs on its own throwaway project in the dev test account (dev-test-logins.js) and deletes it afterwards.
//
// Usage: node scripts/server-sync-tests/server-sync-tests.js [--verbose] [test numbers...]
//   Every run writes its results to results/ beside this script as a new YYYY-MM-DD_HH-MM-SS.json, to compare with
//   later runs
//   --verbose  log every request
//   e.g. node scripts/server-sync-tests/server-sync-tests.js 1 11    runs only tests 1 and 11
//
// Results name timestamps by what they match ('sent', 'original', 'future', ...) rather than giving the numbers, so
// two runs can be compared directly.

const {Buffer} = require('buffer');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const resultsDir = path.join(__dirname, 'results');
const DB = 'https://strabospot.org/db';

const args = process.argv.slice(2);
const isVerbose = args.includes('--verbose');
const onlyTests = args.filter(arg => /^\d+$/.test(arg));

const loginsFile = fs.readFileSync(path.join(root, 'dev-test-logins.js'), 'utf8');
const readLogin = name => loginsFile.match(new RegExp(`^export const ${name}\\s*=\\s*['"]([^'"]+)['"]`, 'm'))[1];
const auth = 'Basic ' + Buffer.from(`${readLogin('USERNAME_TEST')}:${readLogin('PASSWORD_TEST')}`).toString('base64');

const request = async (method, urlPath, body) => {
  const res = await fetch(DB + urlPath, {
    method,
    headers: {Authorization: auth, ...(body ? {'Content-Type': 'application/json'} : {})},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  }
  catch {
    json = text;
  }
  if (isVerbose) console.log(`  ${method} ${urlPath} -> ${res.status}`);
  return {json, status: res.status};
};

let idCount = 0;
const getNewId = () => Date.now() * 10 + (idCount++ % 10);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Which of the named timestamps a value is, so a result reads the same from one run to the next
const nameTimestamp = (timestamp, named) => (
  Object.entries(named).find(([, value]) => value === timestamp)?.[0] ?? (timestamp == null ? 'missing' : 'other'));

const makeSpot = (id, timestamp, notes) => ({
  type: 'Feature',
  geometry: {type: 'Point', coordinates: [-95.25, 38.95]},
  properties: {id, name: `spot ${id % 1000}`, date: new Date(timestamp).toISOString(), modified_timestamp: timestamp,
    notes},
});
const makeFeatureCollection = features => ({type: 'FeatureCollection', features});
const makeProject = (id, timestamp, extra = {}) => ({
  id,
  date: new Date(timestamp).toISOString(),
  modified_timestamp: timestamp,
  description: {project_name: 'ZZ temp sync test - delete me'},
  ...extra,
});
const makeDataset = (id, timestamp, name = 'temp dataset') => ({
  id, name, modified_timestamp: timestamp, date: new Date(timestamp).toISOString(),
});

const getProject = async id => (await request('GET', `/project/${id}`)).json;
const getDataset = async id => (await request('GET', `/dataset/${id}`)).json;
const getDatasetSpots = async id => (await request('GET', `/datasetSpots/${id}`)).json?.features ?? [];
const getSpotNotes = (spots, id) => spots.find(spot => String(spot.properties.id) === String(id))?.properties.notes;
const sendProject = (urlPath, project) => request('POST', urlPath.replace('{id}', project.id), project);

// A web save: the whole project as the server has it, with the dataset and the given Spots
const sendWebSave = async (projectId, datasetId, timestamp, spots) => request('POST', '/projectdatasetsspots', {
  project: {...await getProject(projectId), modified_timestamp: timestamp,
    datasets: [{...makeDataset(datasetId, timestamp), spots: makeFeatureCollection(spots)}]},
});

const uploadImage = async (imageId, timestamp, file) => {
  const form = new FormData();
  form.append('image_file', new Blob([fs.readFileSync(path.join(root, file))], {type: 'image/jpeg'}), 'image.jpg');
  form.append('id', String(imageId));
  form.append('modified_timestamp', String(timestamp));
  const res = await fetch(`${DB}/image`, {body: form, headers: {Authorization: auth}, method: 'POST'});
  if (isVerbose) console.log(`  POST /image -> ${res.status}`);
  return res.status;
};
const IMAGE_FILES = {newer: 'src/assets/images/noimage.jpg', older: 'src/assets/images/logos/IGSN_Logo_200.jpg'};

// Makes a project with datasetCount datasets, runs the test, then deletes the project and anything left over
const runOnThrowawayProject = async (datasetCount, test, projectExtra = {}) => {
  const projectId = getNewId();
  const datasetIds = [];
  const spotIds = [];
  const original = Date.now() - 600000;
  const makeSpotIds = count => Array.from({length: count}, () => {
    const id = getNewId();
    spotIds.push(id);
    return id;
  });
  try {
    await request('POST', '/project', makeProject(projectId, original, projectExtra));
    for (let i = 0; i < datasetCount; i++) {
      await sleep(2);
      const datasetId = getNewId();
      datasetIds.push(datasetId);
      await request('POST', '/dataset', makeDataset(datasetId, original, `temp dataset ${i}`));
      await request('POST', `/projectDatasets/${projectId}`, {id: datasetId});
    }
    return await test({datasetIds, makeSpotIds, original, projectId});
  }
  catch (err) {
    return {error: err.message};
  }
  finally {
    await request('DELETE', `/project/${projectId}`);
    for (const datasetId of datasetIds) {
      if ((await request('GET', `/dataset/${datasetId}`)).status === 200) {
        await request('DELETE', `/dataset/${datasetId}`);
      }
    }
    for (const spotId of spotIds) {
      if ((await request('GET', `/feature/${spotId}`)).status === 200) await request('DELETE', `/feature/${spotId}`);
    }
  }
};

// Both apps save the project through /project; /project/{id} is there for other clients. Results before 2026-12-21
// named these mobile and web.
const PROJECT_URLS = ['/project', '/project/{id}'];

const tests = {
  1: ['/datasetspots (mobile upload) with one Spot left out', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, original}) => {
      const [a, b] = makeSpotIds(2);
      await request('POST', `/datasetspots/${datasetId}`,
        makeFeatureCollection([makeSpot(a, original, 'A1'), makeSpot(b, original, 'B1')]));
      await request('POST', `/datasetspots/${datasetId}`, makeFeatureCollection([makeSpot(a, Date.now(), 'A2')]));
      return {
        leftOutSpotStillInDataset: getSpotNotes(await getDatasetSpots(datasetId), b) !== undefined,
        leftOutSpotStillExists: (await request('GET', `/feature/${b}`)).status === 200,
      };
    })],

  2: ['/projectdatasetsspots (web save) with only the changed Spot', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, original, projectId}) => {
      const [a, b] = makeSpotIds(2);
      await request('POST', `/datasetspots/${datasetId}`,
        makeFeatureCollection([makeSpot(a, original, 'A1'), makeSpot(b, original, 'B1')]));
      const sent = Date.now();
      await request('POST', '/projectdatasetsspots', {project: {...await getProject(projectId), modified_timestamp: sent,
        datasets: [{...makeDataset(datasetId, sent), spots: makeFeatureCollection([makeSpot(a, sent, 'A2')])}]}});
      const spots = await getDatasetSpots(datasetId);
      return {changedSpotUpdated: getSpotNotes(spots, a) === 'A2', otherSpotKept: getSpotNotes(spots, b) === 'B1'};
    })],

  3: ['An older copy of a Spot after a newer one, by endpoint', async () => {
    const tryEndpoint = send => runOnThrowawayProject(1, async ({datasetIds: [datasetId], makeSpotIds, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const newer = Date.now();
      const older = newer - 300000;
      await request('POST', `/datasetsinglespot/${datasetId}`, makeSpot(spotId, newer, 'newer'));
      const res = await send({datasetId, older, projectId, spot: makeSpot(spotId, older, 'older')});
      return {status: res.status, kept: getSpotNotes(await getDatasetSpots(datasetId), spotId)};
    });
    return {
      datasetsinglespot: await tryEndpoint(({datasetId, spot}) => request('POST', `/datasetsinglespot/${datasetId}`, spot)),
      datasetspots: await tryEndpoint(({datasetId, spot}) => request('POST', `/datasetspots/${datasetId}`,
        makeFeatureCollection([spot]))),
      // The dataset is sent with a newer timestamp, so only the Spot is older
      projectdatasetsspots: await tryEndpoint(async ({datasetId, projectId, spot}) => {
        const sent = Date.now();
        return request('POST', '/projectdatasetsspots', {project: {...await getProject(projectId), modified_timestamp: sent,
          datasets: [{...makeDataset(datasetId, sent), spots: makeFeatureCollection([spot])}]}});
      }),
    };
  }],

  4: ['POST /dataset (mobile) with older, equal, newer and future timestamps', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], original}) => {
      const future = Date.now() + 7 * 24 * 3600 * 1000;
      const now = Date.now();
      const named = {future, newer: original + 1000, now, original};
      const send = async (label, timestamp) => {
        const res = await request('POST', '/dataset', makeDataset(datasetId, timestamp, label));
        const dataset = await getDataset(datasetId);
        return {label, modifiedOnServer: res.json?.modified_on_server, storedTimestamp: nameTimestamp(
          dataset?.modified_timestamp, named), taken: dataset?.name === label};
      };
      return [
        await send('older', original - 1000),
        await send('equal', original),
        await send('newer', original + 1000),
        await send('future (+7 days)', future),
        await send('now, after future', now),
      ];
    })],

  // Templates are sent in the two shapes the app stores (templates.helpers.js): measurement templates as a flat list
  // beside their active list, every other kind as a {templates, active, isInUse} bucket under its key. Results
  // before 2026-12-21 sent measurementTemplates as a bucket, which the app never does, and also measured top-level
  // daily_setup and rock_units, which the app doesn't send (test 28 covers daily notes where the app keeps them).
  5: ['Project fields combined or overwritten, by URL', async () => {
    const results = {};
    const makeTemplates = ids => ({
      activeMeasurementTemplates: [],
      measurementTemplates: ids.map(id => ({id: `tpl-${id}`, name: id})),
      otherKind: {active: [], isInUse: true, templates: ids.map(id => ({id: `kind-${id}`, name: id}))},
    });
    for (const urlPath of PROJECT_URLS) {
      results[urlPath] = await runOnThrowawayProject(0, async ({projectId}) => {
        const sent = Date.now();
        await sendProject(urlPath, makeProject(projectId, sent, {
          other_features: ['X'],
          preferences: {keep: 'new'},
          reports: [{id: 'memo-X', subject: 'X'}],
          tags: [{id: 'tag-X', name: 'X'}],
          templates: makeTemplates(['X']),
        }));
        const project = await getProject(projectId);
        // Each started with X and Y and was sent with X only: 'combined' if Y is still there, 'overwritten' if not
        const describe = (hasY, hasX) => (hasY ? 'combined' : hasX ? 'overwritten' : 'missing');
        const {measurementTemplates, otherKind} = project?.templates ?? {};
        return {
          other_features: describe(!!project?.other_features?.includes('Y'), !!project?.other_features),
          preferences: describe(!!project?.preferences?.other, !!project?.preferences),
          reports: describe(!!project?.reports?.some(memo => memo.id === 'memo-Y'), !!project?.reports),
          tags: describe(!!project?.tags?.some(tag => tag.id === 'tag-Y'), !!project?.tags),
          measurementTemplates: describe(!!measurementTemplates?.some?.(t => t.id === 'tpl-Y'),
            !!measurementTemplates),
          otherTemplateKind: describe(!!otherKind?.templates?.some(t => t.id === 'kind-Y'), !!otherKind),
          storedTimestamp: nameTimestamp(project?.modified_timestamp, {sent}),
        };
      }, {
        other_features: ['X', 'Y'],
        preferences: {keep: 'old', other: 'old'},
        reports: [{id: 'memo-X', subject: 'X'}, {id: 'memo-Y', subject: 'Y'}],
        tags: [{id: 'tag-X', name: 'X'}, {id: 'tag-Y', name: 'Y'}],
        templates: makeTemplates(['X', 'Y']),
      });
    }
    return results;
  }],

  6: ['A project sent without some fields, through /projectdatasetsspots', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const sent = Date.now();
      await request('POST', '/projectdatasetsspots', {project: {id: projectId, modified_timestamp: sent,
        datasets: [{...makeDataset(datasetId, sent), spots: makeFeatureCollection([makeSpot(spotId, sent, 'v')])}]}});
      const project = await getProject(projectId);
      return {descriptionKept: !!project?.description, preferencesKept: !!project?.preferences,
        tagsKept: !!project?.tags?.length};
    }, {preferences: {keep: true}, tags: [{id: 'tag-X', name: 'X'}]})],

  7: ['An older copy of the project, by URL', async () => {
    const results = {};
    for (const urlPath of PROJECT_URLS) {
      results[urlPath] = await runOnThrowawayProject(0, async ({original, projectId}) => {
        const older = original - 60000;
        const res = await sendProject(urlPath, {...makeProject(projectId, older),
          description: {project_name: 'older copy'}});
        const project = await getProject(projectId);
        return {modifiedOnServer: res.json?.modified_on_server, olderCopyTaken: project?.description?.project_name
          === 'older copy', storedTimestamp: nameTimestamp(project?.modified_timestamp, {older, original})};
      });
    }
    return results;
  }],

  8: ['Deleting a Spot and the dataset and project timestamps', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, original, projectId}) => {
      const [a, b] = makeSpotIds(2);
      await request('POST', `/datasetspots/${datasetId}`,
        makeFeatureCollection([makeSpot(a, original, 'A'), makeSpot(b, original, 'B')]));
      await request('POST', '/dataset', makeDataset(datasetId, original));
      await request('DELETE', `/feature/${a}`);
      const afterFeatureDelete = {
        datasetTimestamp: nameTimestamp((await getDataset(datasetId))?.modified_timestamp, {original}),
        projectTimestamp: nameTimestamp((await getProject(projectId))?.modified_timestamp, {original}),
      };
      const sent = Date.now();
      await request('POST', '/projectdatasetdeletespot', {
        datasets: [makeDataset(datasetId, sent)],
        project: {...await getProject(projectId), modified_timestamp: sent},
        spotId: b,
      });
      return {
        afterFeatureDelete,
        afterProjectDatasetDeleteSpot: {
          datasetTimestamp: nameTimestamp((await getDataset(datasetId))?.modified_timestamp, {original, sent}),
          projectTimestamp: nameTimestamp((await getProject(projectId))?.modified_timestamp, {original, sent}),
          spotsLeft: (await getDatasetSpots(datasetId)).length,
        },
      };
    })],

  9: ['/datasetsinglespot and the dataset and project timestamps', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, original, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const sent = Date.now();
      await request('POST', `/datasetsinglespot/${datasetId}`, makeSpot(spotId, sent, 'v'));
      return {
        datasetTimestamp: nameTimestamp((await getDataset(datasetId))?.modified_timestamp, {original, sent}),
        projectTimestamp: nameTimestamp((await getProject(projectId))?.modified_timestamp, {original, sent}),
      };
    })],

  10: ['moveSpotToDataset and timestamps', () => runOnThrowawayProject(2,
    async ({datasetIds: [fromId, toId], makeSpotIds, original, projectId}) => {
      const [spotId] = makeSpotIds(1);
      await request('POST', `/datasetspots/${fromId}`, makeFeatureCollection([makeSpot(spotId, original, 'v')]));
      await request('POST', '/dataset', makeDataset(fromId, original, 'temp dataset 0'));
      const sent = Date.now();
      await request('POST', '/moveSpotToDataset', {dataset_id: toId, modified_timestamp: sent, spot_id: spotId});
      const moved = (await getDatasetSpots(toId)).find(spot => String(spot.properties.id) === String(spotId));
      const named = {original, sent};
      return {
        fromDatasetTimestamp: nameTimestamp((await getDataset(fromId))?.modified_timestamp, named),
        projectTimestamp: nameTimestamp((await getProject(projectId))?.modified_timestamp, named),
        spotMoved: !!moved && (await getDatasetSpots(fromId)).length === 0,
        spotTimestamp: nameTimestamp(moved?.properties.modified_timestamp, named),
        toDatasetTimestamp: nameTimestamp((await getDataset(toId))?.modified_timestamp, named),
      };
    })],

  11: ['Deleting a tag or memo the way the app does (sending the list without it), by URL', async () => {
    const results = {};
    for (const urlPath of PROJECT_URLS) {
      const created = Date.now() - 3600000;
      const legacyId = created * 10;  // An old numeric id, as records made before UUIDs carry
      const tags = [
        {id: 'a3f1c2de-0000-4000-8000-00000000000a', name: 'kept', type: 'geologic_unit', created_timestamp: created,
          modified_timestamp: created},
        {id: 'a3f1c2de-0000-4000-8000-00000000000b', name: 'deleted UUID', type: 'geologic_unit',
          created_timestamp: created, modified_timestamp: created},
        {id: legacyId, name: 'deleted numeric', type: 'geologic_unit'},
      ];
      const memos = [
        {id: 'b3f1c2de-0000-4000-8000-00000000000a', subject: 'kept', created_timestamp: created,
          modified_timestamp: created},
        {id: 'b3f1c2de-0000-4000-8000-00000000000b', subject: 'deleted UUID', created_timestamp: created,
          modified_timestamp: created},
        {id: legacyId + 1, subject: 'deleted numeric'},
      ];
      results[urlPath] = await runOnThrowawayProject(0, async ({projectId}) => {
        const project = await getProject(projectId);
        const res = await sendProject(urlPath, {...project, modified_timestamp: Date.now(), reports: [memos[0]],
          tags: [tags[0]]});
        const stored = await getProject(projectId);
        const describe = (list, kept) => ({
          deletedNumericCameBack: !!list?.some(item => String(item.id) === String(kept[2].id)),
          deletedUuidCameBack: !!list?.some(item => item.id === kept[1].id),
          keptOneStillThere: !!list?.some(item => item.id === kept[0].id),
        });
        return {
          memosInResponse: describe(res.json?.reports, memos),
          memosStored: describe(stored?.reports, memos),
          tagsInResponse: describe(res.json?.tags, tags),
          tagsStored: describe(stored?.tags, tags),
          startedWith: {memos: project?.reports?.length, tags: project?.tags?.length},
        };
      }, {reports: memos, tags});
    }
    return results;
  }],

  12: ['Whether a refused Spot is reported, an equal timestamp, and sending the same save twice', () =>
    runOnThrowawayProject(1, async ({datasetIds: [datasetId], makeSpotIds, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const newer = Date.now();
      await sendWebSave(projectId, datasetId, newer, [makeSpot(spotId, newer, 'newer')]);
      // The dataset newer still, so only the Spot is older
      const olderRes = await sendWebSave(projectId, datasetId, newer + 1,
        [makeSpot(spotId, newer - 300000, 'older')]);
      const responseSpot = olderRes.json?.project?.datasets?.[0]?.spots?.features?.[0]?.properties;
      const singleRes = await request('POST', `/datasetsinglespot/${datasetId}`, makeSpot(spotId, newer - 1, 'older'));
      const afterOlder = getSpotNotes(await getDatasetSpots(datasetId), spotId);
      await sendWebSave(projectId, datasetId, newer + 2, [makeSpot(spotId, newer, 'equal timestamp, other notes')]);
      const afterEqual = getSpotNotes(await getDatasetSpots(datasetId), spotId);
      const again = Date.now();
      const firstRes = await sendWebSave(projectId, datasetId, again, [makeSpot(spotId, again, 'sent twice')]);
      const secondRes = await sendWebSave(projectId, datasetId, again, [makeSpot(spotId, again, 'sent twice')]);
      return {
        refusedSpot: {
          projectdatasetsspotsStatus: olderRes.status,
          projectdatasetsspotsResponseShows: responseSpot?.notes === 'older' ? 'the refused copy, as if taken'
            : responseSpot?.notes === 'newer' ? 'the stored copy' : 'something else',
          datasetsinglespotStatus: singleRes.status,
          datasetsinglespotResponseShows: singleRes.json?.properties?.notes === 'older' ? 'the refused copy, as if taken'
            : singleRes.json?.properties?.notes === 'newer' ? 'the stored copy' : 'something else',
          stored: afterOlder,
        },
        equalTimestampWithOtherNotesTaken: afterEqual === 'equal timestamp, other notes',
        sameSaveTwice: {firstStatus: firstRes.status, secondStatus: secondRes.status,
          spotsInDataset: (await getDatasetSpots(datasetId)).length},
      };
    })],

  13: ['A newer Spot sent without one of its properties', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, original, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const first = makeSpot(spotId, original, 'v1');
      first.properties.extra_field = 'keep me?';
      await sendWebSave(projectId, datasetId, original + 1, [first]);
      const sent = Date.now();
      await sendWebSave(projectId, datasetId, sent, [makeSpot(spotId, sent, 'v2')]);
      const stored = (await getDatasetSpots(datasetId))[0]?.properties;
      return {sentPropertyUpdated: stored?.notes === 'v2', omittedPropertyKept: stored?.extra_field === 'keep me?'};
    })],

  14: ['A deleted Spot sent again from a device that has an older copy', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, original, projectId}) => {
      const [a, b, c] = makeSpotIds(3);
      await request('POST', `/datasetspots/${datasetId}`, makeFeatureCollection(
        [makeSpot(a, original, 'A'), makeSpot(b, original, 'B'), makeSpot(c, original, 'C')]));
      for (const spotId of [a, b, c]) {
        const deleted = Date.now();
        await request('POST', '/projectdatasetdeletespot', {datasets: [makeDataset(datasetId, deleted)],
          project: {...await getProject(projectId), modified_timestamp: deleted}, spotId});
      }
      // Each sent with an edit made before the delete, as a device offline at the time would have. Each is looked for
      // straight after it is sent: /datasetspots deletes the Spots it isn't sent (test 1), so it would remove the others.
      const edited = original + 1000;
      const cameBack = async spotId => getSpotNotes(await getDatasetSpots(datasetId), spotId) !== undefined;
      await sendWebSave(projectId, datasetId, Date.now(), [makeSpot(a, edited, 'A edited')]);
      const projectdatasetsspots = await cameBack(a);
      await request('POST', `/datasetsinglespot/${datasetId}`, makeSpot(b, edited, 'B edited'));
      const datasetsinglespot = await cameBack(b);
      await request('POST', `/datasetspots/${datasetId}`, makeFeatureCollection([makeSpot(c, edited, 'C edited')]));
      const olderCameBackThrough = {datasetsinglespot, datasetspots: await cameBack(c), projectdatasetsspots};
      // Then with an edit made after the delete: refused too would mean a deleted id can never be used again
      const later = Date.now();
      await sendWebSave(projectId, datasetId, later, [makeSpot(a, later, 'A edited later')]);
      await request('POST', `/datasetsinglespot/${datasetId}`, makeSpot(b, later, 'B edited later'));
      const spotsAfterNewer = await getDatasetSpots(datasetId);
      return {
        olderCopyCameBackThrough: olderCameBackThrough,
        newerCopyCameBackThrough: {
          datasetsinglespot: getSpotNotes(spotsAfterNewer, b) === 'B edited later',
          projectdatasetsspots: getSpotNotes(spotsAfterNewer, a) === 'A edited later',
        },
      };
    })],

  15: ['A deleted dataset sent again from a device that has an older copy', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], original, projectId}) => {
      await request('DELETE', `/dataset/${datasetId}`);
      const res = await request('POST', '/dataset', makeDataset(datasetId, original + 1000, 'came back'));
      const linked = ((await request('GET', `/projectDatasets/${projectId}`)).json?.datasets ?? [])
        .some(dataset => String(dataset.id) === String(datasetId));
      return {modifiedOnServer: res.json?.modified_on_server,
        datasetExistsAgain: (await request('GET', `/dataset/${datasetId}`)).status === 200, stillInProject: linked};
    })],

  16: ['What the dataset list and Spot list give back: timestamps and id types', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const sent = Date.now();
      await sendWebSave(projectId, datasetId, sent, [makeSpot(spotId, sent, 'v')]);
      const listed = ((await request('GET', `/projectDatasets/${projectId}`)).json?.datasets ?? [])
        .find(dataset => String(dataset.id) === String(datasetId));
      const dataset = await getDataset(datasetId);
      const spot = (await getDatasetSpots(datasetId))[0];
      const project = await getProject(projectId);
      return {
        listedTimestampMatchesDataset: listed?.modified_timestamp === dataset?.modified_timestamp,
        types: {
          datasetIdInDataset: typeof dataset?.id,
          datasetIdInList: typeof listed?.id,
          datasetTimestampInList: typeof listed?.modified_timestamp,
          projectId: typeof project?.id,
          projectTimestamp: typeof project?.modified_timestamp,
          spotId: typeof spot?.properties.id,
          spotTimestamp: typeof spot?.properties.modified_timestamp,
        },
      };
    })],

  17: ['Two web saves at once, each with a different Spot of the same dataset', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, projectId}) => {
      const [a, b] = makeSpotIds(2);
      const sent = Date.now();
      const statuses = (await Promise.all([
        sendWebSave(projectId, datasetId, sent, [makeSpot(a, sent, 'A')]),
        sendWebSave(projectId, datasetId, sent + 1, [makeSpot(b, sent + 1, 'B')]),
      ])).map(res => res.status);
      const spots = await getDatasetSpots(datasetId);
      return {statuses, bothSpotsSaved: getSpotNotes(spots, a) === 'A' && getSpotNotes(spots, b) === 'B'};
    })],

  18: ['An older image uploaded after a newer one', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const imageId = getNewId();
      const newer = Date.now();
      const older = newer - 300000;
      const spot = makeSpot(spotId, newer, 'v');
      spot.properties.images = [{id: imageId, image_type: 'photo'}];
      try {
        await sendWebSave(projectId, datasetId, newer, [spot]);
        const newerStatus = await uploadImage(imageId, newer, IMAGE_FILES.newer);
        const olderStatus = await uploadImage(imageId, older, IMAGE_FILES.older);
        const stored = await fetch(`${DB}/image/${imageId}`, {headers: {Authorization: auth}});
        const storedSize = (await stored.arrayBuffer()).byteLength;
        const sizes = Object.fromEntries(Object.entries(IMAGE_FILES)
          .map(([label, file]) => [label, fs.statSync(path.join(root, file)).size]));
        const listed = ((await request('GET', `/projectImages/${projectId}`)).json?.images ?? [])
          .find(image => String(image.id) === String(imageId));
        return {
          uploadStatuses: {newer: newerStatus, older: olderStatus},
          storedFile: storedSize === sizes.newer ? 'newer' : storedSize === sizes.older ? 'older'
            : 'other (resized or re-encoded)',
          listedTimestamp: nameTimestamp(listed?.modified_timestamp, {newer, older}),
        };
      }
      finally {
        await request('DELETE', `/image/${imageId}`);
      }
    })],

  19: ['A Spot stamped in the future, then a correct one', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const future = Date.now() + 7 * 24 * 3600 * 1000;
      await sendWebSave(projectId, datasetId, future, [makeSpot(spotId, future, 'future')]);
      const now = Date.now();
      await sendWebSave(projectId, datasetId, now, [makeSpot(spotId, now, 'now')]);
      const project = await getProject(projectId);
      return {
        correctCopyTaken: getSpotNotes(await getDatasetSpots(datasetId), spotId) === 'now',
        datasetTimestamp: nameTimestamp((await getDataset(datasetId))?.modified_timestamp, {future, now}),
        projectTimestamp: nameTimestamp(project?.modified_timestamp, {future, now}),
      };
    })],

  20: ['/projectdatasetsspots with a Spot sent under another dataset than the server has it in', () =>
    runOnThrowawayProject(2, async ({datasetIds: [fromId, toId], makeSpotIds, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const first = Date.now();
      await sendWebSave(projectId, fromId, first, [makeSpot(spotId, first, 'in from')]);
      const moved = first + 1000;
      const res = await sendWebSave(projectId, toId, moved, [makeSpot(spotId, moved, 'sent under to')]);
      return {
        status: res.status,
        error: res.status >= 400 ? String(res.json?.Error ?? res.json).slice(0, 200) : undefined,
        inFromDataset: getSpotNotes(await getDatasetSpots(fromId), spotId) ?? 'missing',
        inToDataset: getSpotNotes(await getDatasetSpots(toId), spotId) ?? 'missing',
      };
    })],

  21: ['DELETE /feature, then an older and a newer copy of the Spot sent again', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, projectId}) => {
      const [a, b] = makeSpotIds(2);
      const edited = Date.now();
      await sendWebSave(projectId, datasetId, edited, [makeSpot(a, edited, 'A'), makeSpot(b, edited, 'B')]);
      const deleteStatus = (await request('DELETE', `/feature/${a}`)).status;
      const goneFromDataset = getSpotNotes(await getDatasetSpots(datasetId), a) === undefined;
      // Edited before the delete, as a device offline at the time would have
      await sendWebSave(projectId, datasetId, Date.now(), [makeSpot(a, edited, 'A older')]);
      const olderCameBack = getSpotNotes(await getDatasetSpots(datasetId), a) !== undefined;
      const later = Date.now();
      await sendWebSave(projectId, datasetId, later, [makeSpot(a, later, 'A newer')]);
      return {
        deleteStatus,
        goneFromDataset,
        olderCopyCameBack: olderCameBack,
        newerCopyCameBack: getSpotNotes(await getDatasetSpots(datasetId), a) === 'A newer',
        otherSpotKept: getSpotNotes(await getDatasetSpots(datasetId), b) === 'B',
      };
    })],

  22: ['Deleting a Spot id the server never had', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], original, projectId}) => {
      const unknownId = getNewId();
      const featureDelete = await request('DELETE', `/feature/${unknownId}`);
      const sent = Date.now();
      const projectDelete = await request('POST', '/projectdatasetdeletespot', {
        datasets: [makeDataset(datasetId, sent)],
        project: {...await getProject(projectId), modified_timestamp: sent},
        spotId: unknownId,
      });
      return {
        featureDelete: {status: featureDelete.status,
          body: featureDelete.json === undefined ? undefined : String(JSON.stringify(featureDelete.json)).slice(0, 200)},
        projectDatasetDeleteSpot: {status: projectDelete.status,
          body: projectDelete.json === undefined ? undefined : String(JSON.stringify(projectDelete.json)).slice(0, 200)},
        datasetTimestamp: nameTimestamp((await getDataset(datasetId))?.modified_timestamp, {original, sent}),
      };
    })],

  23: ['moveSpotToDataset with a Spot id the server never had', () => runOnThrowawayProject(2,
    async ({datasetIds: [fromId, toId], makeSpotIds, original, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const sent = Date.now();
      const res = await request('POST', '/moveSpotToDataset', {dataset_id: toId, modified_timestamp: sent, spot_id: spotId});
      const named = {original, sent};
      return {
        status: res.status,
        body: res.json === undefined ? undefined : String(JSON.stringify(res.json)).slice(0, 200),
        spotExistsNow: (await request('GET', `/feature/${spotId}`)).status === 200,
        toDatasetSpots: (await getDatasetSpots(toId)).length,
        toDatasetTimestamp: nameTimestamp((await getDataset(toId))?.modified_timestamp, named),
        fromDatasetTimestamp: nameTimestamp((await getDataset(fromId))?.modified_timestamp, named),
        projectTimestamp: nameTimestamp((await getProject(projectId))?.modified_timestamp, named),
      };
    })],

  // A Spot moved and then deleted on a device before an upload: the device sends the delete under the dataset it was
  // moved to, while the server still has it in the one it left
  24: ['/projectdatasetdeletespot with a Spot the server has in another dataset', () => runOnThrowawayProject(2,
    async ({datasetIds: [fromId, toId], makeSpotIds, projectId}) => {
      const [spotId, otherId] = makeSpotIds(2);
      const first = Date.now();
      await sendWebSave(projectId, fromId, first,
        [makeSpot(spotId, first, 'in from'), makeSpot(otherId, first, 'other in from')]);
      const deleted = first + 1000;
      const res = await request('POST', '/projectdatasetdeletespot', {
        datasets: [makeDataset(toId, deleted)],
        project: {...await getProject(projectId), modified_timestamp: deleted},
        spotId,
      });
      const afterDelete = {
        inFromDataset: getSpotNotes(await getDatasetSpots(fromId), spotId) ?? 'missing',
        inToDataset: getSpotNotes(await getDatasetSpots(toId), spotId) ?? 'missing',
        spotExists: (await request('GET', `/feature/${spotId}`)).status === 200,
        otherSpotKept: getSpotNotes(await getDatasetSpots(fromId), otherId) === 'other in from',
      };
      // An older copy, as from a device that hadn't seen the delete, shows whether the delete was recorded
      const later = Date.now();
      await sendWebSave(projectId, fromId, later, [makeSpot(spotId, first + 500, 'older copy')]);
      return {
        status: res.status,
        body: res.json === undefined ? undefined : String(JSON.stringify(res.json)).slice(0, 200),
        afterDelete,
        olderCopyCameBack: getSpotNotes(await getDatasetSpots(fromId), spotId) === 'older copy',
      };
    })],

  // Upload This Copy, for a dataset deleted on the server: the dataset is made again, linked back to the project, and
  // its Spots sent with the timestamps they have on the device, which are older than the delete
  25: ['Putting back a deleted dataset with its Spots as they were before the delete', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, original, projectId}) => {
      const [a, b, c] = makeSpotIds(3);
      const saved = Date.now();
      await sendWebSave(projectId, datasetId, saved, [makeSpot(a, saved, 'A'), makeSpot(b, saved, 'B')]);
      const deleteRes = await request('DELETE', `/dataset/${datasetId}`);
      const afterDelete = {
        datasetExists: (await request('GET', `/dataset/${datasetId}`)).status === 200,
        spotAExists: (await request('GET', `/feature/${a}`)).status === 200,
      };
      const putBack = Date.now();
      const datasetRes = await request('POST', '/dataset', makeDataset(datasetId, putBack, 'put back'));
      await request('POST', `/projectDatasets/${projectId}`, {id: datasetId});
      // A and B as the device has them, from before the delete; C made after it
      const spotsRes = await sendWebSave(projectId, datasetId, putBack,
        [makeSpot(a, saved, 'A'), makeSpot(b, saved, 'B'), makeSpot(c, putBack, 'C')]);
      const spots = await getDatasetSpots(datasetId);
      return {
        deleteStatus: deleteRes.status,
        afterDelete,
        datasetModifiedOnServer: datasetRes.json?.modified_on_server,
        spotsStatus: spotsRes.status,
        backInDataset: {a: getSpotNotes(spots, a) ?? 'missing', b: getSpotNotes(spots, b) ?? 'missing',
          c: getSpotNotes(spots, c) ?? 'missing'},
        datasetTimestamp: nameTimestamp((await getDataset(datasetId))?.modified_timestamp, {original, putBack, saved}),
      };
    })],

  26: ['What a Spot gives back for an image\'s modified_timestamp, before and after its file is uploaded', () =>
    runOnThrowawayProject(1, async ({datasetIds: [datasetId], makeSpotIds, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const imageId = getNewId();
      const sent = Date.now();
      const uploaded = sent - 60000;
      const spot = makeSpot(spotId, sent, 'v');
      spot.properties.images = [{id: imageId, image_type: 'sketch', modified_timestamp: sent}];
      const getImage = async () => (await getDatasetSpots(datasetId)).find(s => String(s.properties.id) === String(spotId))
        ?.properties.images?.find(i => String(i.id) === String(imageId));
      const getImageTimestamp = async () => {
        const timestamp = (await getImage())?.modified_timestamp;
        return {
          type: timestamp === undefined ? 'missing' : typeof timestamp,
          value: nameTimestamp(Number(timestamp), {sent, uploaded}),
        };
      };
      try {
        await sendWebSave(projectId, datasetId, sent, [spot]);
        const beforeFile = await getImageTimestamp();
        // The file goes up with a timestamp other than the Spot's, to tell which one the Spot gives back
        const uploadStatus = await uploadImage(imageId, uploaded, IMAGE_FILES.newer);
        const afterFile = await getImageTimestamp();
        // Redrawn on a device: the Spot goes up with the image's new timestamp before the new file does
        const redrawn = Date.now();
        spot.properties.images = [{id: imageId, image_type: 'sketch', modified_timestamp: redrawn}];
        spot.properties.modified_timestamp = redrawn;
        await sendWebSave(projectId, datasetId, redrawn, [spot]);
        const redrawnImage = await getImage();
        return {
          beforeFile,
          uploadStatus,
          afterFile,
          afterSpotSentWithNewerImage: nameTimestamp(Number(redrawnImage?.modified_timestamp), {redrawn, sent, uploaded}),
        };
      }
      finally {
        await request('DELETE', `/image/${imageId}`);
      }
    })],

  // Whether the app could tell the server when a dataset was deleted, so a copy last edited before then can be refused
  27: ['DELETE /dataset with the time of the delete sent, in the URL or in a body', () => runOnThrowawayProject(2,
    async ({datasetIds: [inUrlId, inBodyId], original, projectId}) => {
      const deleted = Date.now();
      const named = {deleted, original};
      const describeDelete = async (datasetId, res) => ({
        status: res.status,
        body: res.json === undefined ? undefined : String(JSON.stringify(res.json)).slice(0, 200),
        datasetGet: await request('GET', `/dataset/${datasetId}`).then(get => ({status: get.status,
          body: get.json === undefined ? undefined : String(JSON.stringify(get.json)).slice(0, 200)})),
      });
      const inUrl = await describeDelete(inUrlId,
        await request('DELETE', `/dataset/${inUrlId}?modified_timestamp=${deleted}`));
      const inBody = await describeDelete(inBodyId,
        await request('DELETE', `/dataset/${inBodyId}`, {modified_timestamp: deleted}));
      const projectTimestamp = nameTimestamp((await getProject(projectId))?.modified_timestamp, named);
      // To tell a deleted dataset from one that never existed
      const neverExistedGet = await request('GET', `/dataset/${getNewId()}`);
      // Copies last edited before the delete, as from a device that hadn't seen it: refused only if the time was used
      const olderCameBack = async (datasetId) => {
        await request('POST', '/dataset', makeDataset(datasetId, original + 1000, 'older copy'));
        return (await request('GET', `/dataset/${datasetId}`)).status === 200;
      };
      return {
        inUrl: {...inUrl, olderCopyCameBack: await olderCameBack(inUrlId)},
        inBody: {...inBody, olderCopyCameBack: await olderCameBack(inBodyId)},
        projectTimestampAfterDeletes: projectTimestamp,
        neverExistedDatasetGet: {status: neverExistedGet.status,
          body: neverExistedGet.json === undefined ? undefined : String(JSON.stringify(neverExistedGet.json)).slice(0, 200)},
      };
    })],

  // Test 5 sent daily_setup at the top of the project, but the app keeps daily notes in the project's description
  28: ['Daily notes where the app keeps them, in the project\'s description, by URL', async () => {
    const results = {};
    for (const urlPath of PROJECT_URLS) {
      results[urlPath] = await runOnThrowawayProject(0, async ({projectId}) => {
        const dailyNote = {date: new Date().toISOString(), notes: 'daily note'};
        await sendProject(urlPath, makeProject(projectId, Date.now(),
          {description: {project_name: 'ZZ temp sync test - delete me', daily_setup: [dailyNote]}}));
        const stored = (await getProject(projectId))?.description?.daily_setup;
        return {stored: stored?.[0]?.notes === 'daily note' ? 'as sent' : stored === undefined ? 'missing' : 'other'};
      });
    }
    return results;
  }],

  // Test 12 compared only the notes in the reply: whether anything else in it tells a refused Spot from a saved one
  29: ['The whole reply to a refused Spot, beside the reply to a saved one', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const newer = Date.now();
      const savedRes = await sendWebSave(projectId, datasetId, newer, [makeSpot(spotId, newer, 'newer')]);
      const refusedRes = await sendWebSave(projectId, datasetId, newer + 1, [makeSpot(spotId, newer - 300000, 'older')]);
      const singleSavedRes = await request('POST', `/datasetsinglespot/${datasetId}`,
        makeSpot(spotId, newer + 2, 'newest'));
      const singleRefusedRes = await request('POST', `/datasetsinglespot/${datasetId}`,
        makeSpot(spotId, newer - 1, 'older'));
      // Every field in a reply, by path, with its value where it is short, so two replies can be compared
      const flatten = (value, prefix = '') => (value && typeof value === 'object'
        ? Object.entries(value).flatMap(([key, child]) => flatten(child, prefix ? `${prefix}.${key}` : key))
        : [[prefix, typeof value === 'string' && value.length > 40 ? '(long text)' : value]]);
      const compare = (saved, refused) => {
        const savedFields = Object.fromEntries(flatten(saved.json));
        const refusedFields = Object.fromEntries(flatten(refused.json));
        const paths = [...new Set([...Object.keys(savedFields), ...Object.keys(refusedFields)])];
        return {
          statuses: {saved: saved.status, refused: refused.status},
          fieldsThatDiffer: Object.fromEntries(paths.filter(key => savedFields[key] !== refusedFields[key])
            .map(key => [key, {saved: savedFields[key] ?? 'missing', refused: refusedFields[key] ?? 'missing'}])),
        };
      };
      return {
        projectdatasetsspots: compare(savedRes, refusedRes),
        datasetsinglespot: compare(singleSavedRes, singleRefusedRes),
      };
    })],

  // The app takes Project not found, for a project it synced before, as deleted on the server
  30: ['What the dataset list gives back for a deleted project and for one that never existed', async () => {
    const describe = res => ({status: res.status,
      body: res.json === undefined ? undefined : String(JSON.stringify(res.json)).slice(0, 200)});
    const deletedId = getNewId();
    await request('POST', '/project', makeProject(deletedId, Date.now()));
    await request('DELETE', `/project/${deletedId}`);
    const neverId = getNewId();
    return {
      deleted: {projectDatasets: describe(await request('GET', `/projectDatasets/${deletedId}`)),
        project: describe(await request('GET', `/project/${deletedId}`))},
      neverExisted: {projectDatasets: describe(await request('GET', `/projectDatasets/${neverId}`)),
        project: describe(await request('GET', `/project/${neverId}`))},
    };
  }],

  // Test 7 sent the older project through /project. The app also sends the whole project with each Spot save and Spot
  // delete, so those can write an older copy over a newer one as well.
  31: ['An older copy of the project, through /projectdatasetsspots and /projectdatasetdeletespot', async () => {
    const sendOlder = send => runOnThrowawayProject(1,
      async ({datasetIds: [datasetId], makeSpotIds, original, projectId}) => {
        const [spotId] = makeSpotIds(1);
        await request('POST', `/datasetspots/${datasetId}`, makeFeatureCollection([makeSpot(spotId, original, 'v')]));
        const older = original - 60000;
        const project = {...await getProject(projectId), description: {project_name: 'older copy'},
          modified_timestamp: older};
        const res = await send({datasetId, project, spotId});
        const stored = await getProject(projectId);
        return {status: res.status, olderCopyTaken: stored?.description?.project_name === 'older copy',
          storedTimestamp: nameTimestamp(stored?.modified_timestamp, {older, original})};
      });
    return {
      projectdatasetsspots: await sendOlder(({datasetId, project, spotId}) => {
        const sent = Date.now();
        return request('POST', '/projectdatasetsspots', {project: {...project,
          datasets: [{...makeDataset(datasetId, sent), spots: makeFeatureCollection([makeSpot(spotId, sent, 'v2')])}]}});
      }),
      projectdatasetdeletespot: await sendOlder(({datasetId, project, spotId}) => request('POST',
        '/projectdatasetdeletespot', {datasets: [makeDataset(datasetId, Date.now())], project, spotId})),
    };
  }],

  // The server records a delete only when a client sends it to /projectDeletions (StraboBackend's
  // ProjectDeletionsController), which no test had called. Each Spot is deleted as the app deletes one, the deletes
  // are recorded 5 minutes back, and copies edited 7 minutes back are sent again: through /projectdatasetsspots, which
  // the new app uses, and /datasetspots, which released versions use (each in a dataset of its own, as /datasetspots
  // deletes the Spots it isn't sent). The tag is sent again with the project.
  32: ['Deletes recorded through /projectDeletions, then older copies sent again', () => runOnThrowawayProject(2,
    async ({datasetIds: [newAppDatasetId, releasedDatasetId], makeSpotIds, projectId}) => {
      const [newAppSpotId, releasedSpotId] = makeSpotIds(2);
      const now = Date.now();
      const edited = now - 600000;
      const deleted = now - 300000;
      const copied = now - 420000;
      const tag = {id: 'c3f1c2de-0000-4000-8000-00000000000d', name: 'deleted', type: 'geologic_unit',
        created_timestamp: edited, modified_timestamp: edited};
      await sendWebSave(projectId, newAppDatasetId, edited, [makeSpot(newAppSpotId, edited, 'v')]);
      await sendWebSave(projectId, releasedDatasetId, edited, [makeSpot(releasedSpotId, edited, 'v')]);
      await sendProject('/project', {...await getProject(projectId), modified_timestamp: edited, tags: [tag]});
      for (const [spotId, datasetId] of [[newAppSpotId, newAppDatasetId], [releasedSpotId, releasedDatasetId]]) {
        await request('POST', '/projectdatasetdeletespot', {datasets: [makeDataset(datasetId, deleted)],
          project: {...await getProject(projectId), modified_timestamp: deleted}, spotId});
      }
      const recordRes = await request('POST', `/projectDeletions/${projectId}`, {deletions: [
        {type: 'spot', id: newAppSpotId, deleted_at: deleted},
        {type: 'spot', id: releasedSpotId, deleted_at: deleted},
        {type: 'tag', id: tag.id, deleted_at: deleted},
      ]});
      const tagGoneAfterRecord = !(await getProject(projectId))?.tags?.some(t => t.id === tag.id);
      await sendWebSave(projectId, newAppDatasetId, Date.now(), [makeSpot(newAppSpotId, copied, 'older copy')]);
      await request('POST', `/datasetspots/${releasedDatasetId}`,
        makeFeatureCollection([makeSpot(releasedSpotId, copied, 'older copy')]));
      await sendProject('/project', {...await getProject(projectId), modified_timestamp: Date.now(), tags: [tag]});
      return {
        record: {status: recordRes.status, body: String(JSON.stringify(recordRes.json)).slice(0, 200)},
        tagGoneAfterRecord,
        olderCopyCameBack: {
          datasetspots: getSpotNotes(await getDatasetSpots(releasedDatasetId), releasedSpotId) !== undefined,
          projectdatasetsspots: getSpotNotes(await getDatasetSpots(newAppDatasetId), newAppSpotId) !== undefined,
          tagThroughProject: !!(await getProject(projectId))?.tags?.some(t => t.id === tag.id),
        },
      };
    })],

  // Test 20 sent a Spot under a second dataset through /projectdatasetsspots, which saves it in both. This sends it
  // through /datasetspots, which released versions use.
  33: ['/datasetspots with a Spot sent under another dataset than the server has it in', () => runOnThrowawayProject(2,
    async ({datasetIds: [fromId, toId], makeSpotIds, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const first = Date.now();
      await sendWebSave(projectId, fromId, first, [makeSpot(spotId, first, 'in from')]);
      const res = await request('POST', `/datasetspots/${toId}`,
        makeFeatureCollection([makeSpot(spotId, first + 1000, 'sent under to')]));
      return {
        status: res.status,
        inFromDataset: getSpotNotes(await getDatasetSpots(fromId), spotId) ?? 'missing',
        inToDataset: getSpotNotes(await getDatasetSpots(toId), spotId) ?? 'missing',
      };
    })],

  // Test 32 recorded a tag delete. This records a memo and a template the same way, then sends older copies of both
  // back with the project, as a device that hadn't seen the deletes would.
  34: ['A memo and a template recorded as deleted through /projectDeletions, then sent again', () =>
    runOnThrowawayProject(0, async ({projectId}) => {
      const now = Date.now();
      const edited = now - 600000;
      const deleted = now - 300000;
      const memo = {id: 'd3f1c2de-0000-4000-8000-00000000000e', subject: 'deleted', created_timestamp: edited,
        modified_timestamp: edited};
      const template = {id: 'e3f1c2de-0000-4000-8000-00000000000f', name: 'deleted'};
      const templates = {activeMeasurementTemplates: [], measurementTemplates: [template]};
      await sendProject('/project', {...await getProject(projectId), modified_timestamp: edited, reports: [memo],
        templates});
      const recordRes = await request('POST', `/projectDeletions/${projectId}`, {deletions: [
        {type: 'report', id: memo.id, deleted_at: deleted},
        {type: 'template', id: template.id, deleted_at: deleted},
      ]});
      const hasMemo = project => !!project?.reports?.some(m => m.id === memo.id);
      const hasTemplate = project => !!project?.templates?.measurementTemplates?.some?.(t => t.id === template.id);
      const afterRecord = await getProject(projectId);
      await sendProject('/project', {...afterRecord, modified_timestamp: Date.now(), reports: [memo], templates});
      const afterSentAgain = await getProject(projectId);
      return {
        record: {status: recordRes.status, body: String(JSON.stringify(recordRes.json)).slice(0, 200)},
        goneAfterRecord: {memo: !hasMemo(afterRecord), template: !hasTemplate(afterRecord)},
        cameBackWhenSentAgain: {memo: hasMemo(afterSentAgain), template: hasTemplate(afterSentAgain)},
      };
    })],

  // The check for changes on the server to bring in reads only the project's timestamp. /myProjects gives it in one
  // short row per project, far smaller than the project itself, so it can stand in if it gives the same value as GET
  // /project, of the same type.
  35: ['The project timestamp in /myProjects beside GET /project, after a project save, a web save and a recorded delete',
    () =>
    runOnThrowawayProject(1, async ({datasetIds: [datasetId], makeSpotIds, projectId}) => {
      const compare = async () => {
        const fromProject = (await getProject(projectId))?.modified_timestamp;
        const listed = (await request('GET', '/myProjects')).json?.projects
          ?.find(project => String(project.id) === String(projectId));
        const fromList = listed?.modified_timestamp;
        return {
          isListed: !!listed,
          isSame: fromList === fromProject,
          isSameAsNumber: Number(fromList) === Number(fromProject),
          types: {list: typeof fromList, listId: typeof listed?.id, project: typeof fromProject},
        };
      };
      const [spotId] = makeSpotIds(1);
      const created = await compare();
      await sendProject('/project', {...await getProject(projectId), modified_timestamp: Date.now()});
      const afterProjectSave = await compare();
      await sendWebSave(projectId, datasetId, Date.now(), [makeSpot(spotId, Date.now(), 'v')]);
      const afterWebSave = await compare();
      // A sync records its deletes after the project goes up, so one that moved the timestamp would read as a change
      // on the server at the next check
      const beforeDelete = (await getProject(projectId))?.modified_timestamp;
      await request('POST', `/projectDeletions/${projectId}`,
        {deletions: [{type: 'spot', id: spotId, deleted_at: Date.now()}]});
      const afterRecordedDelete = await compare();
      const isTimestampMovedByRecordedDelete = (await getProject(projectId))?.modified_timestamp !== beforeDelete;
      return {afterProjectSave, afterRecordedDelete, afterWebSave, created, isTimestampMovedByRecordedDelete};
    })],

  // Tests 15 and 27 delete a dataset without recording it. Each dataset here is deleted and the delete recorded, 5
  // minutes back, then sent again: as changed 7 minutes back (one alone, one with a Spot), as changed now, and as changed
  // 7 minutes back after the delete is taken back, as Upload It Again does on a device whose clock is behind.
  36: ['A dataset delete recorded through /projectDeletions, then copies of the dataset sent again', () =>
    runOnThrowawayProject(4, async ({datasetIds, makeSpotIds, projectId}) => {
      const [olderId, olderBatchId, newerId, restoredId] = datasetIds;
      const [spotId] = makeSpotIds(1);
      const now = Date.now();
      const deleted = now - 300000;
      const copied = now - 420000;
      for (const datasetId of datasetIds) await request('DELETE', `/dataset/${datasetId}`);
      const types = (await request('GET', `/projectDeletions/${projectId}`)).json?.types;
      const recordRes = await request('POST', `/projectDeletions/${projectId}`,
        {deletions: datasetIds.map(id => ({type: 'dataset', id, deleted_at: deleted}))});
      const describe = async (datasetId, res) => ({
        status: res.status,
        modifiedOnServer: res.json?.modified_on_server,
        refused: res.json?.refused?.map(({code, type}) => `${type} ${code}`),
        isBack: (await request('GET', `/dataset/${datasetId}`)).status === 200,
      });
      const older = await describe(olderId, await request('POST', '/dataset', makeDataset(olderId, copied)));
      const olderThroughProjectdatasetsspots = await describe(olderBatchId,
        await sendWebSave(projectId, olderBatchId, copied, [makeSpot(spotId, copied, 'v')]));
      const newer = await describe(newerId, await request('POST', '/dataset', makeDataset(newerId, now)));
      const restoreRes = await request('POST', `/projectDeletions/${projectId}`,
        {deletions: [], restored: [{type: 'dataset', id: restoredId}]});
      const olderAfterRestore = await describe(restoredId,
        await request('POST', '/dataset', makeDataset(restoredId, copied)));
      return {
        isTypeListed: !!types?.includes('dataset'),
        record: {status: recordRes.status, body: String(JSON.stringify(recordRes.json)).slice(0, 200)},
        older,
        olderThroughProjectdatasetsspots,
        newer,
        restore: {status: restoreRes.status, body: String(JSON.stringify(restoreRes.json)).slice(0, 200)},
        olderAfterRestore,
      };
    })],

  // The app sends the timestamp of the server's copy it merged with, so a project changed there since is refused rather
  // than written over. It records deletes between the two, so recording one mustn't make the timestamps differ.
  37: ['POST /project with expected_modified_timestamp', () => runOnThrowawayProject(0,
    async ({original, projectId}) => {
      const send = async (name, timestamp, expected) => {
        const res = await sendProject('/project', {...await getProject(projectId), modified_timestamp: timestamp,
          description: {project_name: name}, expected_modified_timestamp: expected});
        const stored = await getProject(projectId);
        return {
          status: res.status,
          code: res.json?.code,
          replyHasServerCopy: res.json?.project ? res.json.project.description?.project_name !== name : undefined,
          taken: stored?.description?.project_name === name,
          isExpectedStored: stored?.expected_modified_timestamp !== undefined,
        };
      };
      await request('POST', `/projectDeletions/${projectId}`,
        {deletions: [{type: 'tag', id: 'tag-X', deleted_at: Date.now()}]});
      const now = Date.now();
      return {
        matchingAfterRecordedDelete: await send('matching', now, original),
        changedSince: await send('changed', now + 1, original),
        twoDaysAhead: await send('future', now + 2 * 24 * 3600 * 1000, now),
      };
    }, {tags: [{id: 'tag-X', name: 'X', modified_timestamp: 1}]})],

  // The app sends the project's id and the timestamp the server has with a Spot save or delete, to leave the rest alone
  38: ['A project of only its id and timestamp, with a Spot save and a Spot delete', () => runOnThrowawayProject(1,
    async ({datasetIds: [datasetId], makeSpotIds, original, projectId}) => {
      const [spotId] = makeSpotIds(1);
      const shortProject = {id: projectId, modified_timestamp: original};
      const describe = async (res) => {
        const project = await getProject(projectId);
        return {
          status: res.status,
          refused: res.json?.refused,
          projectKept: !!project?.description?.project_name && !!project?.preferences && project?.tags?.length === 1,
          projectTimestamp: nameTimestamp(project?.modified_timestamp, {original}),
          spotsInDataset: (await getDatasetSpots(datasetId)).length,
        };
      };
      const sent = Date.now();
      const save = await describe(await request('POST', '/projectdatasetsspots', {project: {...shortProject,
        datasets: [{...makeDataset(datasetId, sent), spots: makeFeatureCollection([makeSpot(spotId, sent, 'v')])}]}}));
      const spotDelete = await describe(await request('POST', '/projectdatasetdeletespot',
        {datasets: [makeDataset(datasetId, sent + 1)], project: shortProject, spotId}));
      return {save, spotDelete};
    }, {preferences: {keep: true}, tags: [{id: 'tag-X', name: 'X'}]})],

  // Merging a dataset changed on both sides fetches the list, then only the Spots whose timestamps differ from this
  // device's, so the two must agree with /datasetSpots, and a Spot not given back must mean it isn't in the dataset
  39: ['Spot timestamp lists, and fetching only some of a dataset\'s Spots', () => runOnThrowawayProject(2,
    async ({datasetIds: [datasetId, emptyId], makeSpotIds, projectId}) => {
      const [a, b, c] = makeSpotIds(3);
      const saved = Date.now();
      const imageId = getNewId();
      const withImage = makeSpot(a, saved, 'A');
      withImage.properties.images = [{id: imageId, image_type: 'photo', modified_timestamp: saved}];
      await sendWebSave(projectId, datasetId, saved, [withImage, makeSpot(b, saved + 1, 'B'), makeSpot(c, saved + 2, 'C')]);
      const url = `/datasetSpotTimestamps/${datasetId}`;
      const whole = await getDatasetSpots(datasetId);
      const list = await request('GET', url);
      const emptyList = await request('GET', `/datasetSpotTimestamps/${emptyId}`);
      const projectList = await request('GET', `/projectSpotTimestamps/${projectId}`);
      const sortById = spots => [...(spots ?? [])].sort((x, y) => x.id - y.id);
      const describe = res => ({
        status: res.status,
        error: res.json?.Error,
        type: res.json?.type,
        notes: res.json?.features?.map(spot => spot.properties.notes).sort(),
      });
      const some = await request('POST', url, {ids: [a, b]});
      return {
        list: {
          status: list.status,
          fields: Object.keys(list.json ?? {}),
          idTypes: {dataset: typeof list.json?.id, spot: typeof list.json?.spots?.[0]?.id,
            spotTimestamp: typeof list.json?.spots?.[0]?.modified_timestamp},
          sameAsDatasetSpots: JSON.stringify(sortById(list.json?.spots)) === JSON.stringify(sortById(whole.map(
            ({properties: {id, modified_timestamp}}) => ({id, modified_timestamp})))),
        },
        emptyDatasetList: {status: emptyList.status, spots: emptyList.json?.spots},
        unknownDatasetList: describe(await request('GET', `/datasetSpotTimestamps/${getNewId()}`)),
        projectList: {
          status: projectList.status,
          fields: Object.keys(projectList.json ?? {}),
          spotCounts: projectList.json?.datasets?.map(dataset => dataset.spots?.length).sort(),
        },
        some: {...describe(some), sameAsDatasetSpots: !!some.json?.features?.length && some.json.features.every(
          spot => JSON.stringify(spot) === JSON.stringify(whole.find(w => w.properties.id === spot.properties.id)))},
        stringIds: describe(await request('POST', url, {ids: [String(a)]})),
        withUnknownId: describe(await request('POST', url, {ids: [a, getNewId()]})),
        onlyUnknownId: describe(await request('POST', url, {ids: [getNewId()]})),
        fromAnotherDataset: describe(await request('POST', `/datasetSpotTimestamps/${emptyId}`, {ids: [a]})),
        noIds: describe(await request('POST', url, {ids: []})),
        tooManyIds: describe(await request('POST', url, {ids: Array.from({length: 1001}, (_, i) => a + i)})),
      };
    })],
};

const main = async () => {
  const results = {};
  for (const [number, [title, run]] of Object.entries(tests)) {
    if (onlyTests.length && !onlyTests.includes(number)) continue;
    console.log(`\n=== ${number}. ${title} ===`);
    const result = await run();
    console.log(JSON.stringify(result, null, 2));
    results[number] = {result, title};
  }
  // Named for the local time the run ended, so every run gets a file of its own
  const ranAt = new Date();
  const pad = number => String(number).padStart(2, '0');
  const name = `${ranAt.getFullYear()}-${pad(ranAt.getMonth() + 1)}-${pad(ranAt.getDate())}_`
    + `${pad(ranAt.getHours())}-${pad(ranAt.getMinutes())}-${pad(ranAt.getSeconds())}`;
  fs.mkdirSync(resultsDir, {recursive: true});
  const file = path.join(resultsDir, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify({ranAt: ranAt.toISOString(), testsRun: Object.keys(results), results}, null, 2)
    + '\n');
  console.log(`\nSaved to ${path.relative(root, file)}`);
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
