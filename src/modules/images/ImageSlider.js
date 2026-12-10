import React, {useMemo, useState} from 'react';
import {ActivityIndicator, Platform, View} from 'react-native';

import {Image} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import imageStyles from './image.styles';
import imageSliderStyles from './imageSlider.styles';
import {getDisplayedVersion, getResizedImageURI, getLocalImageURI} from './imageURIs.helpers';
import ImageZoomAndPanWrapper from './ImageZoomAndPanWrapper';
import useImages from './useImages';
import placeholderImage from '../../assets/images/noimage.jpg';
import {isEmpty} from '../../shared/helpers';
import {MEDIUMGREY} from '../../shared/styles.constants';
import ClearButton from '../../shared/ui/buttons/ClearButton';
import IconButton from '../../shared/ui/buttons/IconButton';
import {useWindowSize} from '../../shared/ui/useWindowSize';
import {setActiveModal, setModalValues} from '../home/home.slice';
import {MODAL_KEYS, PAGE_KEYS} from '../page/pageKeys.constants';
import {setSelectedSpot} from '../spots/spots.slice';

const ImageSlider = ({route, navigation}) => {
  console.log('Rendering ImageSlider...');

  /* Data Hooks */
  const dispatch = useDispatch();
  const imageFileVersions = useSelector(state => state.connections.imageFileVersions);
  const memos = useSelector(state => state.project.project?.reports);
  const spots = useSelector(state => state.spot.spots);

  const {doesImageExistOnDevice} = useImages();
  const {width, height} = useWindowSize();

  /* Local State */

  const [imageIndex, setImageIndex] = useState(undefined);
  const [imageURI, setImageURI] = useState(undefined);
  const [isImageLoading, setIsImageLoading] = useState(true);

  /* Derived State */

  const imagesObj = useMemo(() => {
    const spotImages = route.params.sortedSpotsWithImages.flatMap(
      spot => (spot.properties.images || []).map(image => ({image: image, spotId: spot.properties.id})));
    const memoImages = (route.params.sortedMemosWithImages || []).flatMap(
      memo => memo.images.map(image => ({image: image, memoId: memo.id})));
    return [...spotImages, ...memoImages];
  }, [route.params.sortedMemosWithImages, route.params.sortedSpotsWithImages]);

  /* Event Handlers */

  const onPressNext = () => updateImage(imageIndex === imagesObj.length - 1 ? 0 : imageIndex + 1);

  const onPressPrevious = () => updateImage(imageIndex === 0 ? imagesObj.length - 1 : imageIndex - 1);

  /* Logic Helpers */

  // Opens the Spot holding the image, or the memo
  const openImageOwner = () => {
    console.log('openImageOwner getCurrentIndex', imageIndex);
    const {memoId, spotId} = imagesObj[imageIndex];
    // navigate would push a second Home (and map) here instead of returning to the existing one so use popTo.
    if (memoId) {
      const memo = memos.find(m => m.id === memoId);
      if (!memo) return; // Deleted or synced away since the slider opened
      navigation.popTo('HomeScreen');
      dispatch(setModalValues(memo));
      dispatch(setActiveModal({modal: MODAL_KEYS.NOTEBOOK.MEMOS}));
    }
    else {
      navigation.popTo('HomeScreen', {pageKey: PAGE_KEYS.OVERVIEW});
      dispatch(setSelectedSpot(spots[spotId]));
    }
  };

  const setSource = async (image) => {
    try {
      if (Platform.OS === 'web') setImageURI(getResizedImageURI(image.id, width, height, image.modified_timestamp));
      else {
        const res = await doesImageExistOnDevice(image.id);
        if (res) setImageURI(getLocalImageURI(image.id, getDisplayedVersion(image, imageFileVersions)));
        else {
          setImageURI(undefined);
          setIsImageLoading(false);
        }
      }
    }
    catch (err) {
      setImageURI(undefined);
      setIsImageLoading(false);
    }
  };

  const updateImage = (i) => {
    setIsImageLoading(true);
    setImageIndex(i);
    setSource(imagesObj[i].image);
  };

  /* View */

  if (isEmpty(imageIndex)) {
    const startIndex = imagesObj.map(i => i.image.id).indexOf(route.params.selectedImage.id);
    setImageIndex(startIndex);
    setSource(route.params.selectedImage);
    return null;
  }

  return (
    <View>
      <View pointerEvents={'box-none'} style={imageSliderStyles.buttonsContainer}>
        <IconButton
          onPress={openImageOwner}
          source={require('../../assets/icons/NotebookNavButton.png')}
          style={imageStyles.imageModalButtons}
        />
        <IconButton
          onPress={() => navigation.goBack()}
          source={require('../../assets/icons/Close.png')}
          style={imageStyles.imageModalButtons}
        />
      </View>
      <ImageZoomAndPanWrapper>
        <Image
          PlaceholderContent={isImageLoading ? <ActivityIndicator/>
            : <Image source={placeholderImage} style={imageStyles.thumbnail}/>}
          containerStyle={[imageStyles.thumbnailImageContainer, Platform.OS === 'web' ? {width: width, height: height}
            : {width: '100%', height: '100%'}]}
          onError={() => {
            if (imageURI) setIsImageLoading(false);
          }}
          onLoadEnd={() => {
            if (imageURI) setIsImageLoading(false);
          }}
          placeholderStyle={imageStyles.placeholderImage}
          resizeMode={'contain'}
          source={imageURI && {uri: imageURI}}
        />
      </ImageZoomAndPanWrapper>
      <View pointerEvents={'box-none'} style={imageSliderStyles.navButtonsContainer}>
        <ClearButton
          icon={{
            containerStyle: {borderRadius: 50, borderWidth: 1, backgroundColor: MEDIUMGREY},
            name: 'chevron-back',
            size: 40,
            type: 'ionicon',
          }}
          onPress={onPressPrevious}
        />
        <ClearButton
          icon={{
            containerStyle: {borderRadius: 50, borderWidth: 1, backgroundColor: MEDIUMGREY},
            name: 'chevron-forward',
            size: 40,
            type: 'ionicon',
          }}
          onPress={onPressNext}
        />
      </View>
    </View>
  );
};

export default ImageSlider;
