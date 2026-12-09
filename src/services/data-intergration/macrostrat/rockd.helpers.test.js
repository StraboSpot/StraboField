import {buildCheckinUpdate, getSentImageIds} from './rockd.helpers';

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

describe('getSentImageIds', () => {
  const images = [{id: 'a'}, {id: 'b'}, {id: 'c'}];

  it('uses the record the Spot keeps', () => {
    expect(getSentImageIds({properties: {images, rockd_image_ids: ['b']}}, checkin)).toEqual(['b']);
  });

  it('without a record, takes as many of the first images as Rockd holds photos', () => {
    expect(getSentImageIds({properties: {images}}, checkin)).toEqual(['a', 'b']);
    expect(getSentImageIds({properties: {images}}, {...checkin, photo: null})).toEqual(['a']);
  });
});
