import React, {useState} from 'react';
import {Platform, ScrollView, Text, TouchableOpacity, View} from 'react-native';

import {Icon} from '@rn-vui/base';
import DeviceInfo from 'react-native-device-info';

import styles from './about.styles';
import RELEASE_NOTES, {COMMIT_BASE_URL, RELEASES_URL} from '../../../assets/releaseNotes';
import {VERSION_NUMBER} from '../../../shared/app.constants';
import {openUrl} from '../../../shared/helpers';
import {PRIMARY_ACCENT_COLOR} from '../../../shared/styles.constants';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';

// The "x.y" a version belongs to; the What's New modal lists only releases in the running one
const getMinorVersion = version => version.split('.').slice(0, 2).join('.');

// A special test build carries a placeholder version of 100.0.0 or above, which is never pushed. Unless the notes
// have an entry for that version of its own, it has the same new features as the newest release in the notes (the
// first entry), so the What's New modal shows that one's
const isTestBuildVersion = version => Number(version.split('.')[0]) >= 100;

// Compare two "x.y.z" version strings; returns true if a <= b.
const isVersionAtMost = (a, b) => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0);
  }
  return true;
};

const About = () => {
  const [isReleaseNotesVisible, setIsReleaseNotesVisible] = useState(false);

  // Only show notes for the running minor version (e.g. every 2.32.x on 2.32.1), and only releases at or
  // below the running build (guards against the bundled file getting ahead of the app during an rc). In dev
  // builds, also show the not-yet-shipped release (flagged "unreleased") so we can preview the next version's
  // highlights. Earlier minor versions are on the GitHub releases page.
  const hasOwnNotes = RELEASE_NOTES.some(entry => entry.version === VERSION_NUMBER);
  const isTestBuild = isTestBuildVersion(VERSION_NUMBER) && !hasOwnNotes && RELEASE_NOTES.length > 0;
  const notesVersion = isTestBuild ? RELEASE_NOTES[0].version : VERSION_NUMBER;
  const releases = RELEASE_NOTES
    .map(entry => ({...entry, isUnreleased: !isVersionAtMost(entry.version, notesVersion)}))
    .filter(entry => entry.isUnreleased
      ? __DEV__
      : getMinorVersion(entry.version) === getMinorVersion(notesVersion));

  // A test build with notes of its own is built on top of the rc branch, so it also has every change in the newest
  // release in the notes, the RC beta: list that release's minor version after the test build's own notes
  const rcVersion = isTestBuildVersion(VERSION_NUMBER) && hasOwnNotes
    ? RELEASE_NOTES.find(entry => !isTestBuildVersion(entry.version))?.version
    : undefined;
  const rcReleases = rcVersion
    ? RELEASE_NOTES.filter(entry => !isTestBuildVersion(entry.version)
      && getMinorVersion(entry.version) === getMinorVersion(rcVersion))
    : [];

  const hasReleaseNotes = releases.length > 0 || rcReleases.length > 0;

  // Give each bullet's lead-in (the text before the first colon) a medium weight so it stands out
  // without competing with the version headers. Bullets with no colon render as plain text.
  const renderHighlight = (highlight) => {
    const colonIndex = highlight.indexOf(':');
    if (colonIndex === -1) return highlight;
    return (
      <>
        <Text style={styles.releaseNoteLabel}>{highlight.slice(0, colonIndex + 1)}</Text>
        {highlight.slice(colonIndex + 1)}
      </>
    );
  };

  const renderRelease = release => (
    <View key={release.version} style={styles.releaseVersionSection}>
      <Text style={styles.releaseSeriesHeading}>
        {release.version}
        {release.isUnreleased && <Text style={styles.releaseUnreleasedTag}>{'  · unreleased'}</Text>}
      </Text>
      {release.groups.length === 0
        ? <Text style={styles.releaseNoteEmpty}>No user-facing highlights</Text>
        : release.groups.map(group => (
          <View key={group.title} style={styles.releaseGroup}>
            <Text style={styles.releaseGroupHeading}>{group.title}</Text>
            {group.items.map((highlight, index) => (
              <View key={index} style={styles.releaseNoteRow}>
                <Text style={styles.releaseNoteBullet}>{'•'}</Text>
                <Text style={styles.releaseNoteText}>{renderHighlight(highlight.text)}</Text>
                {highlight.commit && (
                  <TouchableOpacity
                    hitSlop={{bottom: 8, left: 8, right: 8, top: 8}}
                    onPress={() => openUrl(`${COMMIT_BASE_URL}${highlight.commit}`).catch(() => {
                    })}
                    style={styles.commitLink}
                  >
                    <Icon color={PRIMARY_ACCENT_COLOR} name={'logo-github'} size={16} type={'ionicon'}/>
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </View>
        ))}
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.versionRow}>
        <Text style={styles.versionText}>Version: {VERSION_NUMBER}</Text>
        {hasReleaseNotes && (
          <TouchableOpacity
            hitSlop={{bottom: 10, left: 10, right: 10, top: 10}}
            onPress={() => setIsReleaseNotesVisible(true)}
            style={styles.infoIcon}
          >
            <Icon color={PRIMARY_ACCENT_COLOR} name={'information-circle-outline'} size={22} type={'ionicon'}/>
          </TouchableOpacity>
        )}
      </View>
      {Platform.OS !== 'web' && <Text style={styles.buildText}>Build: {DeviceInfo.getBuildNumber()}</Text>}
      <ScrollView>
        <Text style={styles.heading}>📌 About StraboField</Text>
        <Text style={styles.paragraph}>
          <Text style={styles.bold}>StraboField</Text> is a powerful tool for collecting and organizing geologic field
          data. It allows users to create and manage spatial "Spots" — points, lines, or polygons that store geologic
          observations.
          {'\n\n'}
          Spots can be:
          {'\n'}• GPS-referenced using your device
          {'\n'}• Drawn directly on the map
          {'\n'}• Placed on field images you capture
          {'\n\n'}
          You can also organize interpretations using <Text style={styles.bold}>Tags</Text> — flexible labels like
          *geologic units*, *metamorphic grade*, or *fold generations* that apply to multiple spots across varied areas.
        </Text>

        <Text style={styles.heading}>🔗 Integration & Sharing</Text>
        <Text style={styles.paragraph}>
          StraboField works seamlessly with the open-source <Text style={styles.bold}>StraboSpot.org</Text> platform,
          supported by the <Text style={styles.bold}>National Science Foundation</Text>. You can:
          {'\n\n'}• Upload your field data to your online account
          {'\n'}• Export everything locally to your device's file system
        </Text>

        <Text style={styles.heading}>🗺️ Custom & Offline Maps</Text>
        <Text style={styles.paragraph}>
          Enhance your fieldwork with custom basemaps from:
          {'\n'}• StraboSpot My Maps
          {'\n'}• MapWarper
          {'\n'}• Mapbox Studio
          {'\n\n'}
          All maps — including built-in and custom — can be downloaded for full offline use in the field.
        </Text>
      </ScrollView>
      {/* Prior releases is the footer action rather than a link in the body: ModalWrapper's body doesn't
       reliably take touches, and a lone action button gets the stretched layout that always fits */}
      <ModalWrapper
        actionTitle={'View Prior Releases on GitHub'}
        closeModal={() => setIsReleaseNotesVisible(false)}
        headerTitle={'What\'s New'}
        isVisible={isReleaseNotesVisible}
        onActionPressed={() => openUrl(RELEASES_URL).catch(() => {
        })}
        overlayStyleOverride={styles.releaseNotesOverlay}
        showCancelButton={false}
        showCloseButton
      >
        <View style={styles.releaseNotesContainer}>
          {isTestBuild && (
            <Text style={styles.testBuildNote}>
              All new features are the same as the {notesVersion} build.
            </Text>
          )}
          {releases.map(renderRelease)}
          {rcReleases.length > 0 && (
            <Text style={styles.testBuildNote}>
              The changes also in the {rcVersion} beta are reflected here too.
            </Text>
          )}
          {rcReleases.map(renderRelease)}
          <TouchableOpacity
            onPress={() => openUrl(RELEASES_URL).catch(() => {
            })}
            style={styles.allReleasesLink}
          >
            <Icon color={PRIMARY_ACCENT_COLOR} name={'logo-github'} size={16} type={'ionicon'}/>
            <Text style={styles.allReleasesLinkText}>See notes for earlier versions on GitHub</Text>
          </TouchableOpacity>
        </View>
      </ModalWrapper>
    </View>
  );
};

export default About;
