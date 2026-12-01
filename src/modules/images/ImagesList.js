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
                      saveUpdatedImage,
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

  /* Render Functions */

  const renderImageCard = (image, index) => {
    return (
      <View key={image.id} style={isThumbnailOnly ? undefined : imageStyles.imageCardWrapper}>
        <ImageCard
          areImageThumbnailsLoading={areImageThumbnailsLoading}
          deleteImage={deleteImage}
          image={image}
          imageThumbnailURIs={imageThumbnailURIs}
          index={index}
          isReadOnlyImage={isReadOnlyImages}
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
            {sortedImages.map((image, index) => renderImageCard(image, index))}
          </View>
        )
      }
    </View>
  );
};

export default React.memo(ImagesList);
