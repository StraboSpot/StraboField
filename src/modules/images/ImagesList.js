import React from 'react';
import {View} from 'react-native';

import {sortImagesByTitle} from './image.helpers';
import imageStyles from './image.styles';
import ImageCard from './ImageCard';
import useImageThumbnails from './useImageThumbnails';
import ListEmptyText from '../../shared/ui/ListEmptyText';

const ImagesList = ({
                      deleteImage,
                      images,
                      isReadOnlyImages,
                      isThumbnailOnly = false,
                      onOpenImage,
                      onOpenImageProperties,
                      onPressEmpty,
                      rockdCoverImageId,
                      saveUpdatedImage,
                      unfilteredImages,
                    }) => {
  /* Data Hooks */

  const {
    areImageThumbnailsLoading,
    imageThumbnailURIs,
    setAreImageThumbnailsLoading,
    setImageThumbnailURIs,
  } = useImageThumbnails({images});

  /* Derived Variables */

  const sortedImages = sortImagesByTitle(images);
  // An untitled image is numbered by its place among all the images of its Spot, Sample or memo, so it keeps its number
  // when a filter or search lists only some of them
  const indexById = new Map(sortImagesByTitle(unfilteredImages || images).map((image, index) => [image.id, index]));

  /* Render Functions */

  const renderImageCard = (image) => {
    return (
      <View key={image.id} style={isThumbnailOnly ? undefined : imageStyles.imageCardWrapper}>
        <ImageCard
          areImageThumbnailsLoading={areImageThumbnailsLoading}
          deleteImage={deleteImage}
          image={image}
          imageThumbnailURIs={imageThumbnailURIs}
          index={indexById.get(image.id)}
          isReadOnlyImage={isReadOnlyImages}
          isRockdCover={image.id === rockdCoverImageId}
          isThumbnailOnly={isThumbnailOnly}
          onOpenImage={onOpenImage}
          onOpenImageProperties={onOpenImageProperties}
          saveUpdatedImage={saveUpdatedImage}
          setAreImageThumbnailsLoading={setAreImageThumbnailsLoading}
          setImageThumbnailURIs={setImageThumbnailURIs}
        />
      </View>
    );
  };

  /* View */

  return (
    <View style={{flex: 1}}>
      {sortedImages.length === 0 ? <ListEmptyText onPress={onPressEmpty} text={'No Images'}/>
        : (
          <View
            style={[imageStyles.imagesListContainer, {justifyContent: isThumbnailOnly ? 'flex-start' : 'space-evenly'}]}
          >
            {sortedImages.map(renderImageCard)}
          </View>
        )
      }
    </View>
  );
};

export default React.memo(ImagesList);
