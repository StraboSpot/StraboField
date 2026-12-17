import {StyleSheet} from 'react-native';

const syncModalStyles = StyleSheet.create({
  // With each line's own padding (overlayStyles.contentText), the 10 around the old upload modal's text
  descriptionContainer: {
    padding: 5,
  },
  descriptionText: {
    textAlign: 'left',
  },
  gridItem: {
    alignItems: 'center',
    height: 75, // Set height of each grid item
    justifyContent: 'center',
    margin: '1.5%', // To add space between grid items
    width: '30%', // Width of each item (a bit less than 33.33% to leave space between)
  },
  imageUploadingProgressContainer: {
    padding: 10,
  },
  messageContainer: {
    padding: 10,
  },
  messageText: {
    textAlign: 'center',
  },
  projectText: {
    paddingTop: 20,
  },
  statusContainer: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
});

export default syncModalStyles;
