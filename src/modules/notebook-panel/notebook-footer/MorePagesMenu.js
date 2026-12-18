import React from 'react';
import {Platform, Pressable, ScrollView, Text, useWindowDimensions, View} from 'react-native';

import {ListItem} from '@rn-vui/base';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useDispatch, useSelector} from 'react-redux';

import footerStyles from './notebookFooter.styles';
import {SMALL_SCREEN} from '../../../shared/styles.constants';
import AvatarWrapper from '../../../shared/ui/avatars/AvatarWrapper';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import SectionDivider from '../../../shared/ui/SectionDivider';
import SwitchWrapper from '../../../shared/ui/SwitchWrapper';
import usePage from '../../page/usePage';
import {
  addedNotebookPageOn,
  removedNotebookPageOn,
  setMorePagesSectionsCollapsed,
  setNotebookPageVisible,
} from '../notebook.slice';

const MIN_TOP_MARGIN = 10;

const MorePagesMenu = ({
                         closeMorePagesMenu,
                         isRichSample,
                         visible,
                       }) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const notebookPagesOn = useSelector(state => state.notebook.notebookPagesOn);
  const morePagesSectionsCollapsed = useSelector(state => state.notebook.morePagesSectionsCollapsed);

  const {getRelevantPagesSections} = usePage();
  const {height: windowHeight} = useWindowDimensions();
  const insets = useSafeAreaInsets();

  /* Derived Variables */

  const sectionsToShow = getRelevantPagesSections(isRichSample);

  // The menu is pinned to the bottom of the screen, so cap it in points from the live window height: a percentage
  // cap is not re-applied when the device rotates with the menu open, and the portrait height then runs off the top
  // of the shorter landscape screen. Leave room above it for the status bar.
  const dialogBottom = footerStyles.morePagesDialog.bottom;
  const dialogStyle = {
    ...footerStyles.morePagesDialog,
    maxHeight: windowHeight - dialogBottom - Math.max(insets.top, MIN_TOP_MARGIN),
  };

  /* Logic Helpers */

  // The first section has no header, so there is nothing to fold it away with
  const isSectionShown = (title, sectionIndex) => sectionIndex === 0 || !morePagesSectionsCollapsed.includes(title);

  // Unsaved changes on the page being left were asked about as this menu opened (NotebookFooter)
  const switchPage = (key) => {
    dispatch(setNotebookPageVisible(key));
    closeMorePagesMenu();
  };

  const togglePageSwitch = (key) => {
    if (notebookPagesOn.includes(key)) dispatch(removedNotebookPageOn(key));
    else dispatch(addedNotebookPageOn(key));
  };

  /* Render Functions */

  const renderMenuItem = (page, isShowBottomDivider) => {
    return (
      <ListItem
        bottomDivider={isShowBottomDivider}
        containerStyle={footerStyles.morePagesListItem}
        key={page.key}
      >
        <ListItem.Content style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'}}>
          <Pressable
            onPress={() => switchPage(page.key)}
            style={{flex: 1, flexDirection: 'row', justifyContent: 'flex-start', alignItems: 'center'}}>
            <AvatarWrapper
              size={20}
              source={page.icon_src}
            />
            <ListItem.Title style={footerStyles.morePagesListItemTitle}>
              {page.label}
            </ListItem.Title>
            {!!page.testing && <Text style={footerStyles.morePagesListItemTesting}>Testing</Text>}
          </Pressable>
          <View style={{paddingLeft: 5, paddingRight: Platform.OS === 'web' ? 10 : 0}}>
            <SwitchWrapper onValueChange={() => togglePageSwitch(page.key)} value={notebookPagesOn.includes(page.key)}/>
          </View>
        </ListItem.Content>
      </ListItem>
    );
  };

  const renderSectionHeader = title => (
    <ListItem.Accordion
      containerStyle={footerStyles.morePagesSectionHeader}
      content={
        <ListItem.Content>
          <SectionDivider dividerText={title}/>
        </ListItem.Content>
      }
      isExpanded={!morePagesSectionsCollapsed.includes(title)}
      onPress={() => dispatch(setMorePagesSectionsCollapsed(title))}
    />
  );

  /* View */

  return (
    <ModalWrapper
      closeModal={closeMorePagesMenu}
      headerTitle={isRichSample ? 'More Sample Pages' : 'More Pages'}
      isVisible={visible}
      onBackdropPress={closeMorePagesMenu}
      overlayStyleOverride={dialogStyle}
      showActionButton={false}
      showCancelButton={false}
      showCloseButton={SMALL_SCREEN}
    >
      <View style={{flex: 1, paddingVertical: 10}}>
        <ScrollView>
          {/* The first section sits right under the modal header, so it has nothing to divide from */}
          {sectionsToShow.map((section, sectionIndex) => (
            <React.Fragment key={section.title}>
              {sectionIndex > 0 && renderSectionHeader(section.title)}
              {isSectionShown(section.title, sectionIndex)
                && section.pages.map((page, i, arr) => renderMenuItem(page, i < arr.length - 1))}
            </React.Fragment>
          ))}
        </ScrollView>
      </View>
    </ModalWrapper>
  );
};

export default MorePagesMenu;
