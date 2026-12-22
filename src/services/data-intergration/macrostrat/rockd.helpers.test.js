import {
  buildCheckinUpdate,
  getPendingUploads,
  getPhotoRecord,
  getRemovedPhotos,
  getRockdCoverImageId,
  getRockdPhotos,
  hasChangesNotInRockd,
  withUploadsDone,
} from './rockd.helpers';

const checkin = {
  checkin_id: 123,
  notes: 'Old name',
  rating: 4,
  lat: 1,
  lng: 2,
  status: 2,
  photo: 98,
  created: '2026-12-01T10:00:00Z',
  observations: [
    {obs_id: 1, rocks: {notes: 'old'}, fossils: {}, minerals: {}, orientation: {strike: 10}},
    {obs_id: 2, photo: 99, rocks: {}, fossils: {}, minerals: {}, orientation: {}},
  ],
};

const converted = {
  notes: 'New name',
  rating: 0,
  lat: 3,
  lng: 4,
  created: '2026-12-07T15:30:00Z',
  observations: [{new_obs_id: 'x', rocks: {notes: 'new'}, minerals: {minerals: []}, orientation: {strike: 120}}],
};

describe('buildCheckinUpdate', () => {
  it('changes the Spot fields and keeps the rest of the check-in', () => {
    const update = buildCheckinUpdate(checkin, converted, 'tok');
    expect(update).toMatchObject({
      token: 'tok', checkin_id: '123', notes: 'New name', rating: 4, lat: 3, lng: 4,
      created: '2026-12-07T15:30:00Z', private: true, photo: '98',
    });
  });

  it('replaces the data observation, keeps the photo observation and sends every id as a string', () => {
    const [dataObs, photoObs] = buildCheckinUpdate(checkin, converted, 'tok').observations;
    expect(dataObs).toEqual(
      {obs_id: '1', rocks: {notes: 'new'}, fossils: {}, minerals: {minerals: []}, orientation: {strike: 120}});
    expect(photoObs).toEqual({...checkin.observations[1], obs_id: '2', photo: '99'});
  });

  it('adds the data as a new observation, without an obs_id, when the check-in has none', () => {
    const update = buildCheckinUpdate({...checkin, observations: [checkin.observations[1]]}, converted, 'tok');
    expect(update.observations).toHaveLength(2);
    expect(update.observations[0]).not.toHaveProperty('obs_id');
  });

  it('empties the data observation when the Spot no longer has data', () => {
    const [dataObs] = buildCheckinUpdate(checkin, {...converted, observations: []}, 'tok').observations;
    expect(dataObs).toEqual({obs_id: '1', rocks: {}, fossils: {}, minerals: {}, orientation: {}});
  });

  it('makes a public check-in public again', () => {
    expect(buildCheckinUpdate({...checkin, status: 1}, converted, 'tok').private).toBe(false);
  });
});

describe('buildCheckinUpdate with new images', () => {
  const newImages = [{id: 555}, {id: 666}];

  it('adds each new image as a photo observation without an obs_id, after the existing ones', () => {
    const {observations, photo} = buildCheckinUpdate(checkin, converted, 'tok', newImages);
    expect(photo).toBe('98');
    expect(observations.map(obs => obs.obs_id)).toEqual(['1', '2', undefined, undefined]);
    expect(observations[2]).toEqual(
      {new_obs_id: '555_123', photo: '555.jpg', rocks: {}, fossils: {}, minerals: {}, orientation: {}});
    expect(observations[3].photo).toBe('666.jpg');
  });

  it('makes the first new image the cover when the check-in has none', () => {
    const {observations, photo} = buildCheckinUpdate({...checkin, photo: null}, converted, 'tok', newImages);
    expect(photo).toBe('555.jpg');
    expect(observations.slice(2).map(obs => obs.photo)).toEqual(['666.jpg']);
  });
});

describe('getRockdPhotos', () => {
  const images = [{id: 'a'}, {id: 'b'}, {id: 'c'}];

  it('uses the record the Spot keeps', () => {
    const rockdPhotos = [{image_id: 'b', obs_id: '7'}];
    expect(getRockdPhotos({properties: {images, rockd_photos: rockdPhotos}}, checkin)).toBe(rockdPhotos);
  });

  it('gives the images in an older record no observation', () => {
    expect(getRockdPhotos({properties: {images, rockd_image_ids: ['b']}}, checkin))
      .toEqual([{image_id: 'b', obs_id: null}]);
  });

  it('without a record, takes as many of the first images as Rockd holds photos, with no observation', () => {
    expect(getRockdPhotos({properties: {images}}, checkin).map(photo => photo.image_id)).toEqual(['a', 'b']);
    expect(getRockdPhotos({properties: {images}}, {...checkin, photo: null})).toEqual([{image_id: 'a', obs_id: null}]);
  });
});

describe('getPhotoRecord', () => {
  it('pairs each image with the observation Rockd put its photo in, and the cover with none, each waiting for its file',
    () => {
      const response = {success: {data: {photos: [
        {local_id: 'b.jpg', type: 'observation', id: 62267},
        {local_id: 'a.jpg', type: 'checkin', id: 43785},
        {local_id: 'c.jpg', type: 'observation', id: 62266},
      ]}}};
      expect(getPhotoRecord(response, [{id: 'a'}, {id: 'b'}, {id: 'c'}], 'a.jpg')).toEqual([
        {image_id: 'b', obs_id: '62267', upload: {id: 62267, type: 'observation'}},
        {image_id: 'a', obs_id: null, cover: true, upload: {id: 43785, type: 'checkin'}},
        {image_id: 'c', obs_id: '62266', upload: {id: 62266, type: 'observation'}},
      ]);
    });

  it('records nothing when Rockd lists no photos', () => {
    expect(getPhotoRecord({success: {data: {}}}, [{id: 'a'}], 'a.jpg')).toEqual([]);
  });
});

describe('buildCheckinUpdate with removed images', () => {
  const withPhotoData = {
    ...checkin,
    observations: [...checkin.observations, {obs_id: 3, photo: 100, rocks: {notes: 'kept'}, fossils: {}, minerals: {},
      orientation: {}}],
  };

  it('leaves out a removed photo observation that has nothing else', () => {
    const {observations} = buildCheckinUpdate(checkin, converted, 'tok', [], ['2']);
    expect(observations.map(obs => obs.obs_id)).toEqual(['1']);
  });

  it('keeps a removed photo observation that has data of its own, without its photo', () => {
    const {observations} = buildCheckinUpdate(withPhotoData, converted, 'tok', [], ['3']);
    expect(observations[2]).toMatchObject({obs_id: '3', photo: null, rocks: {notes: 'kept'}});
  });

  it('sends no observations when the only one is removed', () => {
    const photoOnly = {...checkin, observations: [checkin.observations[1]]};
    expect(buildCheckinUpdate(photoOnly, {...converted, observations: []}, 'tok', [], ['2']).observations)
      .toEqual([]);
  });
});

describe('getRemovedPhotos', () => {
  const twoPhotos = {...checkin, observations: [{obs_id: 7, photo: 71}, {obs_id: 5, photo: 51}]};
  const rockdPhotos = [{image_id: 'cover', obs_id: null}, {image_id: 'b', obs_id: '7'}, {image_id: 'c', obs_id: '5'}];

  it('finds the observation of each image the Spot no longer has, whatever order Rockd lists them in', () => {
    expect(getRemovedPhotos(rockdPhotos, twoPhotos, [{id: 'cover'}, {id: 'b'}])).toEqual([rockdPhotos[2]]);
    expect(getRemovedPhotos(rockdPhotos, twoPhotos, [{id: 'cover'}, {id: 'c'}])).toEqual([rockdPhotos[1]]);
  });

  it('never removes the cover or an image whose observation is unknown', () => {
    const unknown = [...rockdPhotos, {image_id: 'd', obs_id: null}];
    expect(getRemovedPhotos(unknown, twoPhotos, [{id: 'b'}, {id: 'c'}])).toEqual([]);
  });

  it('skips an observation that is already gone from Rockd', () => {
    expect(getRemovedPhotos(rockdPhotos, {...checkin, observations: [{obs_id: 7, photo: 71}]}, [{id: 'b'}]))
      .toEqual([]);
  });
});

describe('getRockdCoverImageId', () => {
  const rockdPhotos = [{image_id: 'b', obs_id: '7'}, {image_id: 'a', obs_id: null, cover: true}];

  it('gives the image marked as the cover', () => {
    expect(getRockdCoverImageId({properties: {rockd_checkin_id: 1, rockd_photos: rockdPhotos}})).toBe('a');
  });

  it('gives none for a Spot not in Rockd, or with a record that never marked the cover', () => {
    expect(getRockdCoverImageId({properties: {rockd_photos: rockdPhotos}})).toBeUndefined();
    expect(getRockdCoverImageId({properties: {rockd_checkin_id: 1, rockd_image_ids: ['a']}})).toBeUndefined();
    const olderRecord = [{image_id: 'a', obs_id: null}, {image_id: 'b', obs_id: null}, {image_id: 'c', obs_id: '7'}];
    expect(getRockdCoverImageId({properties: {rockd_checkin_id: 1, rockd_photos: olderRecord}})).toBeUndefined();
  });

  it('takes the one image without an observation in a record kept before the cover was marked', () => {
    const unmarked = [{image_id: 'a', obs_id: null}, {image_id: 'b', obs_id: '7'}];
    expect(getRockdCoverImageId({properties: {rockd_checkin_id: 1, rockd_photos: unmarked}})).toBe('a');
  });
});

describe('hasChangesNotInRockd', () => {
  const spot = properties => ({properties: {rockd_checkin_id: 1, ...properties}});

  it('is false once the Spot is as it was when last sent', () => {
    expect(hasChangesNotInRockd(spot({modified_timestamp: 5, rockd_synced_timestamp: 5}))).toBe(false);
  });

  it('is true once the Spot is changed after it was sent, or when it was sent before the sync time was kept', () => {
    expect(hasChangesNotInRockd(spot({modified_timestamp: 6, rockd_synced_timestamp: 5}))).toBe(true);
    expect(hasChangesNotInRockd(spot({modified_timestamp: 6}))).toBe(true);
  });

  it('is false for a Spot not in Rockd', () => {
    expect(hasChangesNotInRockd({properties: {modified_timestamp: 6}})).toBe(false);
  });
});

describe('getPendingUploads', () => {
  const imageA = {id: 'a', modified_timestamp: 1};
  const rockdPhotos = [
    {image_id: 'a', obs_id: '1', upload: {id: 1, type: 'observation'}},
    {image_id: 'b', obs_id: '2'},
    {image_id: 'gone', obs_id: '3', upload: {id: 3, type: 'observation'}},
  ];

  it('gives where to send each file Rockd is still waiting for, with its image', () => {
    expect(getPendingUploads({properties: {images: [imageA, {id: 'b'}], rockd_photos: rockdPhotos}}))
      .toEqual([{id: 1, type: 'observation', image: imageA}]);
  });

  it('leaves out an image the Spot no longer has, and a Spot with no record', () => {
    expect(getPendingUploads({properties: {images: [{id: 'b'}], rockd_photos: rockdPhotos}})).toEqual([]);
    expect(getPendingUploads({properties: {images: [imageA]}})).toEqual([]);
  });
});

describe('withUploadsDone', () => {
  it('stops waiting for the files of the images given and keeps the rest waiting', () => {
    const rockdPhotos = [
      {image_id: 'a', obs_id: '1', upload: {id: 1, type: 'observation'}},
      {image_id: 'b', obs_id: null, cover: true, upload: {id: 9, type: 'checkin'}},
      {image_id: 'c', obs_id: '3'},
    ];
    expect(withUploadsDone(rockdPhotos, ['a', 'c'])).toEqual([
      {image_id: 'a', obs_id: '1'},
      {image_id: 'b', obs_id: null, cover: true, upload: {id: 9, type: 'checkin'}},
      {image_id: 'c', obs_id: '3'},
    ]);
  });
});
