import React, {useContext, useState} from 'react';
import {Text, View} from 'react-native';

import {useSelector} from 'react-redux';

import MorePagesMenu from './MorePagesMenu';
import footerStyle from './notebookFooter.styles';
import {isEmpty} from '../../../shared/helpers';
import * as themes from '../../../shared/styles.constants';
import {BLACK, PRIMARY_ACCENT_COLOR} from '../../../shared/styles.constants';
import ClearButton from '../../../shared/ui/buttons/ClearButton';
import IconButton from '../../../shared/ui/buttons/IconButton';
import OutlineButton from '../../../shared/ui/buttons/OutlineButton';
import {NOTEBOOK_PAGES} from '../../page/page.constants';
import usePage from '../../page/usePage';
import UploadModal from '../../project/backup/UploadModal';
import useBackupUpload from '../../project/backup/useBackupUpload';
import LinkSampleModal from '../../samples/LinkSampleModal';
import {SAMPLE_IGSN_KEY} from '../../samples/samples.constants';
import sampleStyles from '../../samples/samples.styles';
import useLinkSampleAction from '../../samples/useLinkSampleAction';
import useSamples from '../../samples/useSamples';
import {LeavePageContext} from '../LeavePageContext';

const NotebookFooter = ({
                          isReadOnly,
                          isRichSample,
                          openPage,
                          registerGetValues,
                          sampleChangesRef,
                          selectedSample,
                        }) => {
  /* Data Hooks */

  const isOwner = useSelector(state => state.project.project?.isOwner);
  const notebookPagesOn = useSelector(state => state.notebook.notebookPagesOn);
  const pagesState = useSelector(state => state.notebook.visibleNotebookPagesStack);
  const spot = useSelector(state => state.spot.selectedSpot);
  const {confirmLeavePage, hasUnsavedPageChanges} = useContext(LeavePageContext);

  const {getAllRelevantPages} = usePage();
  const {closeUploadModal, isUploadAutoStart, isUploadModalVisible, startUploadFromStatus} = useBackupUpload();
  const {createRichSample, openSamplePage, openUploadedSamplePage} = useSamples();
  const {
    closeLinkSampleModal,
    isLinkOrUnlinkDisabled,
    isLinkSampleModalVisible,
    isLinked,
    isLinkSampleHidden,
    linkOrUnlinkSample,
  } = useLinkSampleAction(
    sampleChangesRef);

  /* Local State */

  const [isMorePagesMenuVisible, setIsMorePagesMenuVisible] = useState(false);

  /* Derived Variables */

  const pagesToShow = getAllRelevantPages(isRichSample);
  const notebookPagesValidOn = notebookPagesOn.filter(i => pagesToShow.find(p => p.key === i));
  const notebookPageVisible = !isEmpty(pagesState) && pagesState.slice(-1)[0];
  const sampleIGSN = selectedSample?.[SAMPLE_IGSN_KEY];
  // Anyone may view an existing IGSN, but getting one registers and changes the sample, which only the project
  // owner may do and only when the Spot is not read only. A project with no isOwner, from before the server sent
  // it, is taken to be the user's own.
  const isGetIGSNHidden = !sampleIGSN && (isOwner === false || isReadOnly);
  // The notebook is only about 400 wide even on a tablet, too narrow for three titles beside their icons, so each
  // icon goes above a shorter title
  const sampleButtonProps = {
    containerStyle: footerStyle.sampleButtonContainer,
    iconContainerStyle: footerStyle.sampleButtonIcon,
    iconPosition: 'top',
    titleStyle: footerStyle.sampleButtonTitle,
  };

  /* Event Handlers */

  // The new sample is made from whatever is typed in the open sample form, not from the stored version, so an
  // edit that was never saved is carried into the conversion rather than left behind on a Spot that is about to
  // give the sample up. Taking the values also leaves nothing unsaved to prompt about, which the conversion
  // could only have asked once the Spot the answer belonged to had already been replaced.
  const convertToRichSample = async () => {
    try {
      const editedSample = await registerGetValues?.current?.();
      createRichSample(spot, editedSample || selectedSample);
    }
    catch (err) {
      // The form refused the values and has said why, so leave the sample as it is for the fields to be fixed
      console.error('Sample not converted to a rich sample', err);
    }
  };

  // A sample kept on its parent Spot is uploaded with that Spot, so it is the parent that has to be on the server
  const onIGSNPressed = () => openSamplePage(selectedSample.id, startUploadFromStatus, spot?.properties?.id);

  /* Logic Helpers */

  const getPageIcon = (key) => {
    const page = NOTEBOOK_PAGES.find(p => p.key === key);
    return notebookPageVisible === key ? page.icon_pressed_src : page.icon_src;
  };

  // Picking a page there leaves this one, so its changes are asked about as the menu opens
  const openMorePagesMenu = async () => {
    if (hasUnsavedPageChanges() && !await confirmLeavePage()) return;
    setIsMorePagesMenuVisible(true);
  };

  /* View */

  return (
    <View style={footerStyle.footerContainer}>
      {(!isEmpty(selectedSample) && !isRichSample) ? (
        // A sample kept on its parent Spot has no notebook menu of its own to link it from, so it is linked here
        <>
          <View style={[footerStyle.footerIconContainer, footerStyle.sampleButtonsContainer]}>
            {/* Adding data and linking both rewrite the sample, so a read-only Spot offers neither */}
            {!isReadOnly && (
              <OutlineButton
                {...sampleButtonProps}
                icon={{
                  color: PRIMARY_ACCENT_COLOR,
                  name: 'add',
                  size: 20,
                }}
                onPress={convertToRichSample}
                title={'Add Data'}
              />
            )}
            {!isGetIGSNHidden && (
              <OutlineButton
                {...sampleButtonProps}
                icon={{
                  color: PRIMARY_ACCENT_COLOR,
                  name: sampleIGSN ? 'barcode-outline' : 'add-circle-outline',
                  size: 20,
                  type: 'ionicon',
                }}
                onPress={onIGSNPressed}
                title={sampleIGSN ? 'IGSN Data' : 'Get IGSN'}
              />
            )}
            {!isReadOnly && !isLinkSampleHidden && (
              <OutlineButton
                {...sampleButtonProps}
                disabled={isLinkOrUnlinkDisabled}
                icon={{
                  color: PRIMARY_ACCENT_COLOR,
                  name: isLinked ? 'unlink' : 'link',
                  size: 20,
                  type: 'ionicon',
                }}
                onPress={linkOrUnlinkSample}
                title={isLinked ? 'Unlink' : 'Link Sample'}
              />
            )}
          </View>
          {!isReadOnly && !isLinkSampleHidden && isLinkOrUnlinkDisabled && (
            <Text style={[sampleStyles.offlineNote, {paddingBottom: 8, paddingTop: 0}]}>
              Linking a sample needs an internet connection
            </Text>
          )}
        </>
      ) : (
        <>
          <View
            style={notebookPagesValidOn.length <= 6 ? footerStyle.footerIconContainer : footerStyle.footerIconContainerWrap}
          >
            {notebookPagesValidOn.map(key => (
              <IconButton
                key={key}
                onPress={() => openPage(key)}
                source={getPageIcon(key)}
                testID={`notebook-footer-${key}`}
              />
            ))}
            <ClearButton
              onPress={openMorePagesMenu}
              title={'MORE'}
              titleProps={{style: {color: BLACK, fontSize: themes.MEDIUM_TEXT_SIZE}}}
            />
          </View>
          <MorePagesMenu
            closeMorePagesMenu={() => setIsMorePagesMenuVisible(false)}
            isRichSample={isRichSample}
            visible={isMorePagesMenuVisible}
          />
        </>
      )}
      {/* Kept out of the sample's buttons, which go once linking makes the sample a Spot of its own */}
      <LinkSampleModal
        closeModal={closeLinkSampleModal}
        isVisible={isLinkSampleModalVisible}
      />
      {/* Offered by Get IGSN when the sample's parent Spot is not on the server yet */}
      {isUploadModalVisible && (
        <UploadModal
          afterUploadActionTitle={sampleIGSN ? 'View IGSN' : 'Get IGSN'}
          autoStart={isUploadAutoStart}
          closeModal={closeUploadModal}
          isVisible={isUploadModalVisible}
          onAfterUploadActionPressed={() => openUploadedSamplePage(selectedSample.id, spot?.properties?.id)}
        />
      )}
    </View>
  );
};

export default NotebookFooter;
