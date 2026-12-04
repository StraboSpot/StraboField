import React, {useState} from 'react';
import {View} from 'react-native';

import {useDispatch, useSelector} from 'react-redux';

import {replaceMemo} from './memos.helpers';
import {getUniqueTitle, isEmpty} from '../../shared/helpers';
import SectionDivider from '../../shared/ui/SectionDivider';
import AddImageButtons from '../images/AddImageButtons';
import ImageModal from '../images/ImageModal';
import ImagesList from '../images/ImagesList';
import useImages from '../images/useImages';
import {updatedProject} from '../project/projects.slice';
import SketchModal from '../sketch/SketchModal';

const MemoImages = ({isReadOnly, setUpdatedImages, updatedImages}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const memo = useSelector(state => state.home.modalValues);
  const memos = useSelector(state => state.project.project?.reports) || [];

  const {deleteImageFile} = useImages();

  /* Local State */

  const [imageToView, setImageToView] = useState({});
  const [isImageModalVisible, setIsImageModalVisible] = useState(false);
  const [isSketchModalVisible, setIsSketchModalVisible] = useState(false);
  const [sketchImage, setSketchImage] = useState({});

  /* Event Handlers */

  const handleOpenImage = (image) => {
    setImageToView(image);
    setIsImageModalVisible(true);
  };

  const handleOpenSketch = (image) => {
    setIsImageModalVisible(false);
    setSketchImage(image);
    setIsSketchModalVisible(true);
  };

  /* Logic Helpers */

  const deleteImage = async (deletedImage) => {
    const imagesFiltered = updatedImages.filter(i => i.id !== deletedImage.id);
    if (memo?.id) await deleteImageFromMemo(deletedImage.id);
    setUpdatedImages(imagesFiltered);
    return true;
  };

  const deleteImageFromMemo = async (imageId) => {
    const filteredImages = memo.images.filter(i => i.id !== imageId);
    const editedMemo = JSON.parse(JSON.stringify(memo));
    editedMemo.modified_timestamp = Date.now();
    if (isEmpty(filteredImages)) delete editedMemo.images;
    else editedMemo.images = filteredImages;
    dispatch(updatedProject({field: 'reports', value: replaceMemo(memos, editedMemo)}));
    await deleteImageFile(imageId);
  };

  // Memo images skip editedSpotImages, so titles are made unique here instead
  const saveImagesToMemo = (newImages) => {
    setUpdatedImages((prevState) => {
      const takenTitles = prevState.map(image => image.title).filter(title => !isEmpty(title));
      return [...prevState, ...newImages.map((image) => {
        if (isEmpty(image.title)) return image;
        const title = getUniqueTitle(image.title, takenTitles);
        takenTitles.push(title);
        return {...image, title: title};
      })];
    });
  };

  const saveUpdatedImage = (updatedImage) => {
    setUpdatedImages(prevState => prevState.map(i => i.id === updatedImage.id ? updatedImage : i));
  };

  /* View */

  return (
    <View>
      <SectionDivider dividerText={'Images'}/>
      {!isReadOnly && <AddImageButtons saveImages={saveImagesToMemo}/>}
      <ImagesList
        deleteImage={deleteImage}
        images={updatedImages}
        isReadOnlyImages={isReadOnly}
        isThumbnailOnly
        onOpenImage={handleOpenImage}
        saveUpdatedImage={saveUpdatedImage}
      />

      {/* Modals */}
      <ImageModal
        deleteImage={deleteImage}
        image={imageToView}
        isReadOnly={isReadOnly}
        isVisible={isImageModalVisible}
        onOpenSketch={handleOpenSketch}
        saveUpdatedImage={saveUpdatedImage}
        setImageToView={setImageToView}
        setIsImageModalVisible={setIsImageModalVisible}
      />
      {isSketchModalVisible && (
        <SketchModal
          image={sketchImage}
          saveImages={saveImagesToMemo}
          saveUpdatedImage={saveUpdatedImage}
          setIsSketchModalVisible={setIsSketchModalVisible}
        />
      )}
    </View>
  );

};

export default MemoImages;
