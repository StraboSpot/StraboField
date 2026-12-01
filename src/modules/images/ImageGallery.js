import React, {useCallback, useMemo, useState} from 'react';
import {SectionList, View} from 'react-native';

import {useNavigation} from '@react-navigation/native';
import {useDispatch, useSelector} from 'react-redux';

import {sortImagesByTitle} from './image.helpers';
import imageStyles from './image.styles';
import ImagesList from './ImagesList';
import {isEmpty} from '../../shared/helpers';
import ListEmptyText from '../../shared/ui/ListEmptyText';
import SectionDividerWithRightButton from '../../shared/ui/SectionDividerWithRightButton';
import {setActiveModal, setLoadingStatus, setModalValues} from '../home/home.slice';
import {MODAL_KEYS, PAGE_KEYS} from '../page/pageKeys.constants';
import ActiveDatasetsSummary from '../project/datasets/ActiveDatasetsSummary';
import {getReportsToList} from '../reports/reports.helpers';
import {getParentsBySampleId, getSampleTitle} from '../samples/samples.helpers';
import SpotQuery from '../spots/SpotQuery';
import {PICKER_KEYS} from '../spots/spots.constants';
import {canFiltersShowMemoImages, canFiltersShowSpotImages} from '../spots/spots.helpers';
import useSpots from '../spots/useSpots';

const SECTIONS_PER_PAGE = 30;

const ImageGallery = ({openDatasetsPage, openSpotInNotebook}) => {
  console.log('Rendering ImageGallery...');

  /* Data Hooks */

  const dispatch = useDispatch();
  const imagesFilter = useSelector(state => state.mainMenu.listFilters?.[PICKER_KEYS.IMAGES]);
  const reports = useSelector(state => state.project.project?.reports);
  const spots = useSelector(state => state.spot.spots);
  const {straboUserId} = useSelector(state => state.user);

  const navigate = useNavigation();

  const {getActiveSpotsObj, isSpotReadOnly} = useSpots();

  /* Local State */

  const activeSpotsObj = useMemo(() => getActiveSpotsObj(), [getActiveSpotsObj]);
  const activeSpots = useMemo(() => Object.values(activeSpotsObj), [activeSpotsObj]);
  // The memos this user may see that hold images, most recently edited first as on the Memos page
  const reportsWithImages = useMemo(
    () => getReportsToList(reports, straboUserId).filter(report => !isEmpty(report.images)), [reports, straboUserId]);
  const parentsBySampleId = useMemo(() => getParentsBySampleId(spots), [spots]);

  const [reportsFiltered, setReportsFiltered] = useState([]);
  const [scopeText, setScopeText] = useState('');
  const [spotsSorted, setSpotsSorted] = useState(activeSpots);
  const [visibleSectionCount, setVisibleSectionCount] = useState(SECTIONS_PER_PAGE);

  /* Derived Variables */

  // The listed Spots and memos with their images in title order, the sections drawn from them - Spots then memos,
  // each Sample under its parent - and how many images came from each source. Paging through the sections leaves all
  // of it alone.
  const {sections, sortedReportsWithImages, sortedSpotsWithImages, sourceCounts} = useMemo(() => {
    // Each Sample follows its parent Spot, in the parent's order, so its images sit with the Spot it was taken at. A
    // Sample whose parent isn't in the results stays where the sort put it.
    const spotsById = new Map(spotsSorted.map(spot => [String(spot.properties.id), spot]));
    const spotsInParentOrder = spotsSorted.flatMap((spot) => {
      if (spot.properties.isSample) {
        const parent = parentsBySampleId[spot.properties.id];
        return parent && !parent.properties.isSample && spotsById.has(String(parent.properties.id)) ? [] : [spot];
      }
      const sampleSpots = (spot.properties.samples || []).map(sample => spotsById.get(String(sample.id)))
        .filter(sampleSpot => sampleSpot?.properties.isSample);
      return [spot, ...sampleSpots];
    });
    const gotSortedSpotsWithImages = spotsInParentOrder.filter(spot => !isEmpty(spot.properties.images))
      .map(spot => ({...spot, properties: {...spot.properties, images: sortImagesByTitle(spot.properties.images)}}));
    const gotSortedReportsWithImages = reportsFiltered.map(
      report => ({...report, images: sortImagesByTitle(report.images)}));
    const counts = {Spots: 0, Samples: 0, Memos: 0};
    gotSortedSpotsWithImages.forEach((spot) => {
      counts[spot.properties.isSample ? 'Samples' : 'Spots'] += spot.properties.images.length;
    });
    gotSortedReportsWithImages.forEach((report) => {
      counts.Memos += report.images.length;
    });
    return {
      sections: [
        ...gotSortedSpotsWithImages.map(spot => ({spot: spot, data: [spot.properties.images]})),
        ...gotSortedReportsWithImages.map(report => ({report: report, data: [report.images]})),
      ],
      sortedReportsWithImages: gotSortedReportsWithImages,
      sortedSpotsWithImages: gotSortedSpotsWithImages,
      sourceCounts: counts,
    };
  }, [parentsBySampleId, reportsFiltered, spotsSorted]);

  const activeFilters = Array.isArray(imagesFilter) ? imagesFilter : [];
  const scopeSuffix = scopeText ? ` ${scopeText}` : '';
  const filterPrefix = scopeText ? 'Filtered Results: ' : '';
  const count = sourceCounts.Spots + sourceCounts.Samples + sourceCounts.Memos;
  // Without a filter, say where the images come from, e.g. "12 Images: 8 in Spots · 3 in Samples · 1 in Memos". The
  // counts are of images, so each needs its "in". A filter's own phrase takes that place once one is set.
  const sources = Object.entries(sourceCounts).filter(([, sourceCount]) => sourceCount > 0);
  let countText = `${filterPrefix}${count + (count === 1 ? ' Image' : ' Images')}${scopeSuffix}`;
  let countBreakdown;
  if (!scopeText) {
    if (sources.length === 1) countText += ` in ${sources[0][0]}`;
    else countBreakdown = sources.map(([source, sourceCount]) => `${sourceCount} in ${source}`);
  }
  // Memos belong to the project rather than a dataset, so the datasets line names them as a source of their own.
  // Each source is named only while the filters can show its images.
  const isMemosSourceShown = !isEmpty(reportsWithImages) && canFiltersShowMemoImages(activeFilters);
  const extraSourceText = isMemosSourceShown ? 'Memos: Whole Project' : undefined;
  const isDatasetsHidden = !canFiltersShowSpotImages(activeFilters);

  const resetAndSetSpotsSorted = useCallback((val) => {
    setVisibleSectionCount(SECTIONS_PER_PAGE);
    setSpotsSorted(val);
  }, []);

  /* Event Handlers */

  const handleOpenImage = async (image) => {
    dispatch(setLoadingStatus({view: 'home', bool: true}));
    console.log('Opening image', image.id, '...');
    navigate.navigate('ImageSlider', {
      selectedImage: image,
      sortedReportsWithImages: sortedReportsWithImages,
      sortedSpotsWithImages: sortedSpotsWithImages,
    });
    dispatch(setLoadingStatus({view: 'home', bool: false}));
  };

  // A listed memo may hold only the images that passed the filters, so the memo itself is opened
  const handleOpenReport = (reportId) => {
    dispatch(setModalValues(reports.find(report => report.id === reportId)));
    dispatch(setActiveModal({modal: MODAL_KEYS.NOTEBOOK.REPORTS}));
  };

  /* Logic Helpers */

  const loadMoreSections = useCallback(() => {
    setVisibleSectionCount(prev => prev + SECTIONS_PER_PAGE);
  }, []);

  /* Render Functions */

  // Memo images are read only here - the cards would save a rename or delete to a Spot, so they're edited in the memo
  const renderImagesInSection = (images, section) => {
    const isReadOnly = section.report ? true : isSpotReadOnly(section.spot);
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

  const renderSectionHeader = ({report, spot}) => {
    if (report) {
      return (
        <SectionDividerWithRightButton
          buttonTitle={'View in Memo'}
          dividerText={report.subject || 'No Subject'}
          onPress={() => handleOpenReport(report.id)}
        />
      );
    }
    const isSample = spot.properties?.isSample;
    const parent = isSample && parentsBySampleId[spot.properties.id];
    return (
      <SectionDividerWithRightButton
        buttonTitle={isSample ? 'View in Sample' : 'View In Spot'}
        dividerText={isSample ? getSampleTitle(spot) : spot.properties.name || 'Unknown'}
        onPress={() => openSpotInNotebook(spot, PAGE_KEYS.IMAGES)}
        subtitle={parent && `In ${parent.properties.name || 'Unknown'}`}
      />
    );
  };

  const renderSpotsWithImages = () => {
    const isEmptyResult = isEmpty(sections);
    return (
      <>
        <SpotQuery
          activeSpots={activeSpots}
          isImagesSearch={true}
          reports={reportsWithImages}
          setReportsFiltered={setReportsFiltered}
          setScopeText={setScopeText}
          setSpotsSorted={resetAndSetSpotsSorted}
        />
        <ActiveDatasetsSummary
          countBreakdown={isEmptyResult ? undefined : countBreakdown}
          countText={isEmptyResult ? undefined : countText}
          extraSourceText={extraSourceText}
          isDatasetsHidden={isDatasetsHidden}
          openDatasetsPage={openDatasetsPage}
        />
        {isEmptyResult ? <ListEmptyText text={`No Images${scopeSuffix}`}/> : (
          <View style={imageStyles.galleryImageContainer}>
            <SectionList
              keyExtractor={(item, index) => item + index}
              onEndReached={loadMoreSections}
              onEndReachedThreshold={0.5}
              renderItem={({item, section}) => renderImagesInSection(item, section)}
              renderSectionHeader={({section}) => renderSectionHeader(section)}
              sections={sections.slice(0, visibleSectionCount)}
              stickySectionHeadersEnabled={true}
            />
          </View>
        )}
      </>
    );
  };

  /* View */

  const hasImages = activeSpots.some(spot => !isEmpty(spot.properties.images)) || !isEmpty(reportsWithImages);
  return hasImages ? renderSpotsWithImages() : renderNoImagesText();
};

export default ImageGallery;
