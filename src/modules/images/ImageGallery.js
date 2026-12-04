import React, {useCallback, useMemo, useState} from 'react';
import {SectionList, Text, View} from 'react-native';

import {useNavigation} from '@react-navigation/native';
import {useDispatch, useSelector} from 'react-redux';

import {sortImagesByTitle} from './image.helpers';
import imageStyles from './image.styles';
import ImagesList from './ImagesList';
import {IMAGES_QUERY} from './query/imageQuery.constants';
import {
  canFiltersShowMemoImages,
  canFiltersShowSpotImages,
  getMemosWithImagesMatching,
  getSpotsWithImagesMatching,
} from './query/imageQuery.helpers';
import {isEmpty} from '../../shared/helpers';
import ListEmptyText from '../../shared/ui/ListEmptyText';
import ListQueryBar from '../../shared/ui/query/ListQueryBar';
import useListQuery from '../../shared/ui/query/useListQuery';
import SectionDividerWithRightButton from '../../shared/ui/SectionDividerWithRightButton';
import {setActiveModal, setLoadingStatus, setModalValues} from '../home/home.slice';
import {getMemosToList} from '../memos/memos.helpers';
import {MODAL_KEYS, PAGE_KEYS} from '../page/pageKeys.constants';
import ActiveDatasetsSummary from '../project/datasets/ActiveDatasetsSummary';
import {getParentsBySampleId, getSampleTitle} from '../samples/samples.helpers';
import useSpotsListed from '../spots/query/useSpotsListed';
import useSpots from '../spots/useSpots';

const MEMOS_SOURCE_TEXT = 'Project Memos';
const SECTIONS_PER_PAGE = 30;

const ImageGallery = ({openDatasetsPage, openSpotInNotebook}) => {
  console.log('Rendering ImageGallery...');

  /* Data Hooks */

  const dispatch = useDispatch();
  const memos = useSelector(state => state.project.project?.reports);
  const {owner_straboUserId} = useSelector(state => state.project.project) || {};
  const spots = useSelector(state => state.spot.spots);
  const {straboUserId} = useSelector(state => state.user);

  const navigate = useNavigation();

  const {getActiveSpotsObj, isSpotReadOnly} = useSpots();
  const {barProps, getScopeText, query} = useListQuery(IMAGES_QUERY);

  /* Local State */

  const activeSpots = Object.values(getActiveSpotsObj());
  // The memos this user may see that hold images, most recently edited first as on the Memos page until the page's
  // sort puts them in its own order
  const memosWithImages = useMemo(
    () => getMemosToList(memos, straboUserId, owner_straboUserId).filter(memo => !isEmpty(memo.images)),
    [memos, owner_straboUserId, straboUserId]);
  const parentsBySampleId = useMemo(() => getParentsBySampleId(spots), [spots]);
  const memosListed = useMemo(() => getMemosWithImagesMatching(memosWithImages, query), [query, memosWithImages]);
  const spotsListed = useSpotsListed(activeSpots, query, getSpotsWithImagesMatching);

  const [isMemosAtTop, setIsMemosAtTop] = useState(false);
  // How many sections are shown, kept with the query they were paged in for, so a new search, filter or sort starts
  // the list again from its first page in the same render
  const [paging, setPaging] = useState({query, sectionCount: SECTIONS_PER_PAGE});

  /* Derived Variables */

  // The listed Spots and memos with their images in title order, the sections drawn from them - Spots then memos,
  // each Sample under its parent - and how many images came from each source. With both listed, the list is split
  // into a Spots group and a memos group, and an empty section between them holds the memos' line. Its header sticks
  // like the others, so the line pushes the last Spot's header off the top rather than scrolling away under it.
  // Paging through the sections leaves all of it alone.
  const {isGroupsDivided, sections, sortedMemosWithImages, sortedSpotsWithImages, sourceCounts} = useMemo(() => {
    // Each Sample follows its parent Spot, in the parent's order, so its images sit with the Spot it was taken at. A
    // Sample whose parent isn't in the results stays where the sort put it.
    const spotsById = new Map(spotsListed.map(spot => [String(spot.properties.id), spot]));
    const spotsInParentOrder = spotsListed.flatMap((spot) => {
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
    const gotSortedMemosWithImages = memosListed.map(memo => ({...memo, images: sortImagesByTitle(memo.images)}));
    const counts = {Spots: 0, Samples: 0, Memos: 0};
    gotSortedSpotsWithImages.forEach((spot) => {
      counts[spot.properties.isSample ? 'Samples' : 'Spots'] += spot.properties.images.length;
    });
    gotSortedMemosWithImages.forEach((memo) => {
      counts.Memos += memo.images.length;
    });
    const isDivided = !isEmpty(gotSortedSpotsWithImages) && !isEmpty(gotSortedMemosWithImages);
    return {
      isGroupsDivided: isDivided,
      sections: [
        ...gotSortedSpotsWithImages.map(spot => ({spot: spot, data: [spot.properties.images]})),
        ...isDivided ? [{isMemosLine: true, data: []}] : [],
        ...gotSortedMemosWithImages.map(memo => ({memo: memo, data: [memo.images]})),
      ],
      sortedMemosWithImages: gotSortedMemosWithImages,
      sortedSpotsWithImages: gotSortedSpotsWithImages,
      sourceCounts: counts,
    };
  }, [memosListed, parentsBySampleId, spotsListed]);

  const {activeFilters} = query;
  const visibleSectionCount = paging.query === query ? paging.sectionCount : SECTIONS_PER_PAGE;
  const count = sourceCounts.Spots + sourceCounts.Samples + sourceCounts.Memos;
  const scopeText = getScopeText(count);
  const scopeSuffix = scopeText ? ` ${scopeText}` : '';
  const filterPrefix = scopeText ? 'Filtered Results: ' : '';
  // Divided groups are each labeled with their own counts: in a bar above the list naming the group at the top, and in
  // the memos' line, so the first memo doesn't read as one more Spot. The counts are of images, so each needs its "in".
  const spotsGroupText = ['Spots', 'Samples'].filter(source => sourceCounts[source] > 0)
    .map(source => `${sourceCounts[source]} in ${source}`).join(' · ');
  const memosGroupText = `${sourceCounts.Memos} in ${MEMOS_SOURCE_TEXT}`;
  // The total, followed in a single group without a filter by where the images come from, e.g. "11 Images: 8 in
  // Spots · 3 in Samples". Divided groups carry those counts themselves, and a filter's own phrase takes their place.
  const sources = Object.entries(sourceCounts).filter(([, sourceCount]) => sourceCount > 0);
  let countText = `${filterPrefix}${count + (count === 1 ? ' Image' : ' Images')}${scopeSuffix}`;
  let countBreakdown;
  if (!scopeText && !isGroupsDivided) {
    if (sources.length === 1) countText += ` in ${sources[0][0]}`;
    else countBreakdown = sources.map(([source, sourceCount]) => `${sourceCount} in ${source}`);
  }
  // Memos belong to the project rather than a dataset, so the datasets line names them as a source of their own.
  // Each source is named only while the filters can show its images.
  const isMemosSourceShown = !isEmpty(memosWithImages) && canFiltersShowMemoImages(activeFilters);
  const extraSourceText = isMemosSourceShown ? MEMOS_SOURCE_TEXT : undefined;
  const isDatasetsHidden = !canFiltersShowSpotImages(activeFilters);

  /* Event Handlers */

  const handleOpenImage = async (image) => {
    dispatch(setLoadingStatus({view: 'home', bool: true}));
    console.log('Opening image', image.id, '...');
    navigate.navigate('ImageSlider', {
      selectedImage: image,
      sortedMemosWithImages: sortedMemosWithImages,
      sortedSpotsWithImages: sortedSpotsWithImages,
    });
    dispatch(setLoadingStatus({view: 'home', bool: false}));
  };

  // Which group is at the top of the list, for the bar above it. The memos' line counts as theirs, so the bar never
  // shows the Spots' counts above it. Never replaced, as the list does not allow a new onViewableItemsChanged once it
  // is drawn.
  const handleViewableItemsChanged = useCallback(({viewableItems}) => {
    if (isEmpty(viewableItems)) return;
    const {section} = viewableItems[0];
    setIsMemosAtTop(!!section.memo || !!section.isMemosLine);
  }, []);

  // A listed memo may hold only the images that passed the filters, so the memo itself is opened
  const handleOpenMemo = (memoId) => {
    const memo = memos.find(m => m.id === memoId);
    if (!memo) return; // Deleted or synced away since the list was built
    dispatch(setModalValues(memo));
    dispatch(setActiveModal({modal: MODAL_KEYS.NOTEBOOK.MEMOS}));
  };

  /* Logic Helpers */

  const loadMoreSections = useCallback(() => {
    setPaging({query, sectionCount: visibleSectionCount + SECTIONS_PER_PAGE});
  }, [query, visibleSectionCount]);

  /* Render Functions */

  const renderGroupDivider = (text, style) => {
    return (
      <View style={[imageStyles.groupDivider, style]}>
        <View style={imageStyles.groupDividerLine}/>
        <Text style={imageStyles.groupDividerText}>{text}</Text>
        <View style={imageStyles.groupDividerLine}/>
      </View>
    );
  };

  // Memo images are read only here - the cards would save a rename or delete to a Spot, so they're edited in the memo.
  // A section may hold only the images that passed the filters, so the list is also given all of the Spot's or memo's.
  const renderImagesInSection = (images, section) => {
    const isReadOnly = section.memo ? true : isSpotReadOnly(section.spot);
    const unfilteredImages = section.memo ? memos.find(memo => memo.id === section.memo.id)?.images
      : spots[section.spot.properties.id]?.properties.images;
    return (
      <ImagesList
        images={images}
        isReadOnlyImages={isReadOnly}
        isThumbnailOnly
        onOpenImage={handleOpenImage}
        unfilteredImages={unfilteredImages}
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

  const renderSectionHeader = ({isMemosLine, memo, spot}) => {
    if (isMemosLine) return renderGroupDivider(memosGroupText);
    if (memo) {
      return (
        <SectionDividerWithRightButton
          buttonTitle={'View in Memo'}
          dividerText={memo.subject || 'No Subject'}
          onPress={() => handleOpenMemo(memo.id)}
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
        <View style={{paddingBottom: 10}}>
          <ListQueryBar {...barProps}/>
        </View>
        <ActiveDatasetsSummary
          countBreakdown={isEmptyResult ? undefined : countBreakdown}
          countText={isEmptyResult ? undefined : countText}
          extraSourceText={extraSourceText}
          isDatasetsHidden={isDatasetsHidden}
          openDatasetsPage={openDatasetsPage}
        />
        {isEmptyResult ? <ListEmptyText text={`No Images${scopeSuffix}`}/> : (
          <View style={imageStyles.galleryImageContainer}>
            {isGroupsDivided
              && renderGroupDivider(isMemosAtTop ? memosGroupText : spotsGroupText, imageStyles.groupDividerBar)}
            <SectionList
              keyExtractor={(item, index) => item + index}
              onEndReached={loadMoreSections}
              onEndReachedThreshold={0.5}
              onViewableItemsChanged={handleViewableItemsChanged}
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

  const hasImages = activeSpots.some(spot => !isEmpty(spot.properties.images)) || !isEmpty(memosWithImages);
  return hasImages ? renderSpotsWithImages() : renderNoImagesText();
};

export default ImageGallery;
