import React from 'react';

import {useSelector} from 'react-redux';

import QAQCButton from './QAQCButton';
import {isReadOnlyDatasetId} from '../spots/spots.helpers';

// QAQC is offered only in testing mode, on a dataset and project that can be changed. Checked here with a few small
// selectors, so the button's sync and download hooks are mounted only when it shows.
const RunQAQC = ({dataset}) => {
  /* Data Hooks */

  const isDatasetReadOnly = useSelector(state => !!state.project.datasets[dataset.id]?.isReadOnly
    || isReadOnlyDatasetId(state.project.readOnlyDatasetsIds, dataset.id));
  const isProjectReadOnly = useSelector(state => !!state.project.project?.isReadOnly);
  const isTestingMode = useSelector(state => state.project.isTestingMode);

  /* View */

  if (!isTestingMode || isProjectReadOnly || isDatasetReadOnly) return null;

  return <QAQCButton dataset={dataset}/>;
};

export default RunQAQC;
