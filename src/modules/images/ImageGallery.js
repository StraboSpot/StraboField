import React, {useCallback, useMemo, useState} from 'react';
import {SectionList, View} from 'react-native';

import {useNavigation} from '@react-navigation/native';
import {useDispatch} from 'react-redux';

import imageStyles from './image.styles';
import ImagesList from './ImagesList';
import {isEmpty} from '../../shared/helpers';
import ListEmptyText from '../../shared/ui/ListEmptyText';
import SectionDividerWithRightButton from '../../shared/ui/SectionDividerWithRightButton';
import {setLoadingStatus} from '../home/home.slice';
import {PAGE_KEYS} from '../page/pageKeys.constants';
import ActiveDatasetsSummary from '../project/datasets/ActiveDatasetsSummary';
import {getSampleTitle} from '../samples/samples.helpers';
import SpotQuery from '../spots/SpotQuery';
import useSpots from '../spots/useSpots';

const SECTIONS_PER_PAGE = 30;
let sortedSpotsWithImages = [];

const ImageGallery = ({openDatasetsPage, openSpotInNotebook}) => {
  console.log('Rendering ImageGallery...');

  /* Data Hooks */

  const dispatch = useDispatch();

  const navigate = useNavigation();

  const {getActiveSpotsObj, isSpotReadOnly} = useSpots();

  /* Local State */

  const activeSpotsObj = useMemo(() => getActiveSpotsObj(), [getActiveSpotsObj]);
  const activeSpots = useMemo(() => Object.values(activeSpotsObj), [activeSpotsObj]);

  const [scopeText, setScopeText] = useState('');
  const [spotsSorted, setSpotsSorted] = useState(activeSpots);
  const [visibleSectionCount, setVisibleSectionCount] = useState(SECTIONS_PER_PAGE);

  const scopeSuffix = scopeText ? ` ${scopeText}` : '';
  const filterPrefix = scopeText ? 'Filtered Results: ' : '';

  const resetAndSetSpotsSorted = useCallback((val) => {
    setVisibleSectionCount(SECTIONS_PER_PAGE);
    setSpotsSorted(val);
  }, []);

  /* Event Handlers */

  const handleOpenImage = async (image) => {
    dispatch(setLoadingStatus({view: 'home', bool: true}));
    console.log('Opening image', image.id, '...');
    navigate.navigate('ImageSlider', {selectedImage: image, sortedSpotsWithImages: sortedSpotsWithImages});
    dispatch(setLoadingStatus({view: 'home', bool: false}));
  };

  /* Logic Helpers */

  const loadMoreSections = useCallback(() => {
    setVisibleSectionCount(prev => prev + SECTIONS_PER_PAGE);
  }, []);

  /* Render Functions */

  const renderImagesInSpot = (images, section) => {
    const isReadOnly = isSpotReadOnly(section.spot);
    return (
      <ImagesList
        images={images}
        isReadOnlyImages={isReadOnly}
        isThumbnailOnly
        onOpenImage={handleOpenImage}
      />
    );
  };

  const renderNoImagesText = () => {
    return (
      <>
        <ActiveDatasetsSummary openDatasetsPage={openDatasetsPage}/>
        <ListEmptyText text={'No Images in Active Datasets'}/>
      </>
    );
  };

  const renderSectionHeader = ({spot}) => {
    return (
      <SectionDividerWithRightButton
        buttonTitle={spot.properties?.isSample ? 'View in Sample' : 'View In Spot'}
        dividerText={spot.properties?.isSample ? getSampleTitle(spot) : spot.properties.name || 'Unknown'}
        onPress={() => openSpotInNotebook(spot, PAGE_KEYS.IMAGES)}
      />
    );
  };

  /* View */
  const renderSpotsWithImages = () => {
    const spotsWithImages = JSON.parse(JSON.stringify(spotsSorted.filter(spot => !isEmpty(spot.properties.images))));
    sortedSpotsWithImages = spotsWithImages.map((spot) => {
      const sortedImages = JSON.parse(JSON.stringify(spot.properties.images))
        .sort((imgA, imgB) => (imgA?.title?.toString() || 'UntitledA')
          .localeCompare(imgB?.title?.toString() || 'UntitledB'));  // alphabetize by name
      return {...spot, properties: {...spot.properties, images: sortedImages}};
    });
    let count = 0;
    const allSpotsAsSections = sortedSpotsWithImages.reduce((acc, spot) => {
      count += spot.properties.images.length;
      return [...acc, {spot: spot, data: [spot.properties.images]}];
    }, []);
    const spotsAsSections = allSpotsAsSections.slice(0, visibleSectionCount);

    return (
      <>
        <SpotQuery
          activeSpots={activeSpots}
          isImagesSearch={true}
          setScopeText={setScopeText}
          setSpotsSorted={resetAndSetSpotsSorted}
        />
        {isEmpty(spotsAsSections) ? (
          <>
            <ActiveDatasetsSummary openDatasetsPage={openDatasetsPage}/>
            <ListEmptyText text={`No Images${scopeSuffix}`}/>
          </>
        ) : (
          <View style={imageStyles.galleryImageContainer}>
            <ActiveDatasetsSummary
              countText={`${filterPrefix}${count + (count === 1 ? ' Image' : ' Images')}${scopeSuffix}`}
              openDatasetsPage={openDatasetsPage}
            />
            <SectionList
              keyExtractor={(item, index) => item + index}
              onEndReached={loadMoreSections}
              onEndReachedThreshold={0.5}
              renderItem={({item, section}) => renderImagesInSpot(item, section)}
              renderSectionHeader={({section}) => renderSectionHeader(section)}
              sections={spotsAsSections}
              stickySectionHeadersEnabled={true}
            />
          </View>
        )}
      </>
    );
  };

  /* View */

  const hasImages = activeSpots.some(spot => !isEmpty(spot.properties.images));
  return hasImages ? renderSpotsWithImages() : renderNoImagesText();
};

export default ImageGallery;
