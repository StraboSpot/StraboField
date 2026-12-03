import React, {useState} from 'react';
import {KeyboardAvoidingView, Linking, Platform, Pressable, Text, View} from 'react-native';

import {useDispatch, useSelector} from 'react-redux';

import signInStyles from './signIn.styles';
import useSignIn from './useSignIn';
import {PASSWORD_TEST, USERNAME_TEST} from '../../../dev-test-logins';
import * as themes from '../../shared/styles.constants';
import {SECONDARY_BACKGROUND_COLOR, WHITE} from '../../shared/styles.constants';
import ActionButton from '../../shared/ui/buttons/ActionButton';
import OutlineButton from '../../shared/ui/buttons/OutlineButton';
import CustomEndpoint from '../../shared/ui/CustomEndpoint';
import MessageModal from '../../shared/ui/modals/MessageModal';
import ConnectionRequiredMessage from '../../shared/ui/text/ConnectionRequiredMessage';
import TextInput from '../../shared/ui/TextInput';
import {openedMessageModal} from '../home/home.slice';
import SplashScreen from '../splash-screen/SplashScreen';

const SignIn = ({navigation}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const isEndpointSelected = useSelector(state => state.connections.databaseEndpoint.isSelected);
  const isOnline = useSelector(state => state.connections.isOnline);

  const {guestSignIn, signIn} = useSignIn();

  /* Local State */

  const [loading, setLoading] = useState(false);
  const [password, setPassword] = useState(__DEV__ ? PASSWORD_TEST : '');
  const [username, setUsername] = useState(__DEV__ ? USERNAME_TEST : '');

  /* Derived Variables */

  // Show the sign-in form when a custom database endpoint is selected (reachability is only known on the login
  // attempt) or when the public Internet is reachable.
  const isSignInAvailable = isEndpointSelected || isOnline.isInternetReachable;

  /* Event Handlers */

  // Some iOS devices refuse to open the link, so say where to go instead.
  const handleForgotPassword = () => Linking.openURL('https://strabospot.org/forgotpassword').catch((err) => {
    console.error('Error opening forgot password page', err);
    dispatch(openedMessageModal({
      message: 'Your device could not open a browser. To reset your password, go to strabospot.org/forgotpassword.',
      title: 'Forgot Password',
    }));
  });

  const handleGuestSignIn = async () => {
    await guestSignIn();
    console.log('GUEST SIGN IN');
  };

  const handleRegister = () => navigation.navigate('SignUp');

  const handleSignIn = async () => {
    try {
      setLoading(true);
      await signIn(username, password, setUsername, setPassword);
      setLoading(false);
    }
    catch (err) {
      setLoading(false);
    }
  };

  /* Render Functions */

  const renderInputs = () => {
    return (
      <>
        <TextInput
          autoCapitalize={'none'}
          autoCorrect={false}
          keyboardType={'email-address'}
          onChangeText={val => setUsername(val.toLowerCase())}
          placeholder={'Email'}
          placeholderTextColor={themes.MEDIUMGREY}
          returnKeyType={'go'}
          style={signInStyles.input}
          testID={'sign-in-username'}
          value={username || ''}
        />
        <TextInput
          autoCapitalize={'none'}
          onChangeText={val => setPassword(val)}
          onSubmitEditing={handleSignIn}
          placeholder={'Password'}
          placeholderTextColor={themes.MEDIUMGREY}
          returnKeyType={'go'}
          secureTextEntry={true}
          style={signInStyles.input}
          testID={'sign-in-password'}
          value={password || ''}
        />
        <Pressable
          onPress={handleForgotPassword}
          style={({pressed}) => ({
            opacity: pressed ? 0.5 : 1,
          })}
        >
          <Text style={
                  {
                    color: themes.PRIMARY_ACCENT_COLOR,
                    fontSize: themes.MEDIUM_TEXT_SIZE,
                    fontWeight: 'bold',
                    // textAlign: 'right',
                  }
                }>
            Forgot Password
          </Text>
        </Pressable>
      </>
    );
  };

  const renderButtons = () => {
    return (
      <View style={signInStyles.buttonsContainer}>
        <View>
          {isSignInAvailable ? (
            <ActionButton
              disabled={username === '' || password === '' || !isSignInAvailable}
              isLoading={loading}
              onPress={handleSignIn}
              title={'Log In'}
            />
          ) : <ConnectionRequiredMessage actionText={'log in'}/>}
          <View style={{flexDirection: 'row'}}>
            <OutlineButton
              backgroundColor={SECONDARY_BACKGROUND_COLOR}
              onPress={handleGuestSignIn}
              title={'Continue as Guest'}
            />
            {isOnline.isInternetReachable && !isEndpointSelected && (
              <OutlineButton
                backgroundColor={SECONDARY_BACKGROUND_COLOR}
                onPress={handleRegister}
                title={'Register'}
              />
            )}
          </View>
        </View>
      </View>
    );
  };

  /* View */

  return (
    <SplashScreen>
      <KeyboardAvoidingView
        behavior={'padding'}
        enabled={Platform.OS === 'ios'}
        style={{flex: 1}}
      >
        <View style={{marginTop: 20}}>
          <View style={signInStyles.signInContainer}>
            {isSignInAvailable && renderInputs()}
            {renderButtons()}
            <CustomEndpoint
              containerStyles={{width: '80%'}}
              textStyles={{color: WHITE, fontSize: 14, textAlign: 'center'}}
            />
          </View>
          <MessageModal/>
        </View>
      </KeyboardAvoidingView>
    </SplashScreen>
  );
};

export default SignIn;
