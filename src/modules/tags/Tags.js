import React, {useMemo, useState} from 'react';
import {View} from 'react-native';

import {useDispatch, useSelector} from 'react-redux';

import BackupTagsModal from './backup/BackupTagsModal';
import LoadTagsModal from './backup/LoadTagsModal';
import TagDetailModal from './detail/TagDetailModal';
import {GEOLOGIC_UNITS_QUERY, TAGS_QUERY} from './query/tagQuery.constants';
import {getTagsListed} from './query/tagQuery.helpers';
import {TAG_TYPES} from './tags.constants';
import TagsList from './TagsList';
import TagsOverflowMenuModal from './TagsOverflowMenuModal';
import {isEmpty} from '../../shared/helpers';
import AddButton from '../../shared/ui/buttons/AddButton';
import {MAP_EXTENT_FILTER} from '../../shared/ui/query/listQuery.constants';
import ListQueryBar from '../../shared/ui/query/ListQueryBar';
import useListQuery from '../../shared/ui/query/useListQuery';
import {PRIMARY_PAGES} from '../page/page.constants';
import {setUseContinuousTagging} from '../project/projects.slice';

const Tags = ({
                closeTagsOverflowMenu,
                isGeologicUnits,
                isOverflowMenuVisible = false,
                type,
              }) => {
  console.log('Rendering Tags...');

  /* Data Hooks */

  const dispatch = useDispatch();
  const isReadOnlyProject = useSelector(state => state.project?.project?.isReadOnly);
  const spotsInMapExtentIds = useSelector(state => state.map.spotsInMapExtentIds);
  const tags = useSelector(state => state.project.project?.tags) || [];
  const useContinuousTagging = useSelector(state => state.project.project?.useContinuousTagging);

  // Each page (Tags/Geologic Units) keeps its own filters and sort, so selecting one doesn't affect the other.
  const tagsQuery = isGeologicUnits ? GEOLOGIC_UNITS_QUERY : TAGS_QUERY;
  const {barProps, getScopeText, query} = useListQuery(tagsQuery);

  /* Local State */

  const [isBackupTagsModalVisible, setIsBackupTagsModalVisible] = useState(false);
  const [isLoadTagsModalVisible, setIsLoadTagsModalVisible] = useState(false);
  const [newTag, setNewTag] = useState(null);

  /* Derived Variables */

  const {pageKey} = tagsQuery;
  const page = PRIMARY_PAGES.find(p => p.key === pageKey);
  const label = page.label;
  const addButtonTitle = isGeologicUnits ? 'Create New Geologic Unit' : 'Create New Tag';

  /* Derived State */

  const baseTags = useMemo(() => isGeologicUnits ? tags.filter(t => t.type === TAG_TYPES.GEOLOGIC_UNIT)
      : tags.filter(t => t.type !== TAG_TYPES.GEOLOGIC_UNIT),
    [isGeologicUnits, tags],
  );
  // The map extent matters only while Map Extent is on, so the map being moved leaves the list alone otherwise
  const extentIdsFilteredBy = query.activeFilters.includes(MAP_EXTENT_FILTER) ? spotsInMapExtentIds : null;
  const tagsListed = useMemo(
    () => getTagsListed(baseTags, query, extentIdsFilteredBy),
    [baseTags, extentIdsFilteredBy, query],
  );

  /* Event Handlers */

  const handleContinuousTaggingSwitched = value => dispatch(setUseContinuousTagging(value));

  /* Logic Helpers */

  const addTag = () => setNewTag(isGeologicUnits ? {type: TAG_TYPES.GEOLOGIC_UNIT} : {type: TAG_TYPES.CONCEPT});

  /* View */

  return (
    <View style={{flex: 1}}>
      {!isReadOnlyProject && <AddButton onPress={addTag} title={addButtonTitle}/>}
      {!isEmpty(tags) && <ListQueryBar {...barProps}/>}
      <TagsList scopeText={getScopeText()} tagsListed={tagsListed} type={pageKey}/>

      {/* Menus and Modals */}
      <TagsOverflowMenuModal
        closeMenu={closeTagsOverflowMenu}
        isVisible={isOverflowMenuVisible}
        label={label}
        onAddPress={addTag}
        onBackupPress={() => setIsBackupTagsModalVisible(true)}
        onContinuousTaggingSwitched={handleContinuousTaggingSwitched}
        onLoadPress={() => setIsLoadTagsModalVisible(true)}
        useContinuousTagging={useContinuousTagging}
      />
      {isBackupTagsModalVisible && (
        <BackupTagsModal closeModal={() => setIsBackupTagsModalVisible(false)} isGeologicUnits={isGeologicUnits}/>
      )}
      {newTag && <TagDetailModal closeModal={() => setNewTag(null)} tag={newTag}/>}
      {isLoadTagsModalVisible && (
        <LoadTagsModal closeModal={() => setIsLoadTagsModalVisible(false)} isGeologicUnits={isGeologicUnits}/>
      )}
    </View>
  );
};

export default Tags;
