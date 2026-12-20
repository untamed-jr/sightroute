// The app's entry point: expo-router's own entry (the phone UI), plus CarPlay.
//
// CarPlay is set up here, when the bundle loads, and not in a screen: the car can start the app
// while the phone's screens are never shown, and then nothing under `src/app` runs.
import 'expo-router/entry';

import { registerCarPlay } from './src/carplay/register';

registerCarPlay();
