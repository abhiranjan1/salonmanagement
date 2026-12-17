// @react-native-firebase modules auto-initialize from the native
// GoogleService-Info.plist (iOS) / google-services.json (Android) files —
// no JS config object needed, unlike the web SDK. Import the modules you
// use directly in each screen, e.g.:
//
//   import firestore from "@react-native-firebase/firestore";
//   import functions from "@react-native-firebase/functions";
//   import auth from "@react-native-firebase/auth";
//
// This file centralizes emulator wiring for local development only.
import firestore from "@react-native-firebase/firestore";
import functionsModule from "@react-native-firebase/functions";
import auth from "@react-native-firebase/auth";

const USE_EMULATORS = __DEV__; // flip off to test against a real project from a dev build

export function connectEmulatorsIfNeeded(hostIp: string) {
  if (!USE_EMULATORS) return;
  firestore().useEmulator(hostIp, 8080);
  functionsModule().useEmulator(hostIp, 5001);
  auth().useEmulator(`http://${hostIp}:9099`);
}
