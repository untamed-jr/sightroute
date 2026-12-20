// The app's entry point: expo-router's own entry (the phone UI), plus CarPlay.
//
// CarPlay is set up here, when the bundle loads, and not in a screen: the car can start the app
// while the phone's screens are never shown, and then nothing under `src/app` runs.
import 'expo-router/entry';

import { LiveActivityModule } from './modules/live-activity';
import { dismissLeftoverCameraNotifications } from './src/alerts/lockScreenAlerts';
import { registerCarPlay } from './src/carplay/register';
import { endLeftoverLiveActivity } from './src/liveActivity/session';
import { registerWidgets } from './src/widgets/sync';

registerCarPlay();
// No trip survives a restart of the app, so neither does its Live Activity.
endLeftoverLiveActivity(LiveActivityModule);
// Nor do its camera alerts on the Lock Screen and the watch (iPhone only; asks no permission).
void dismissLeftoverCameraNotifications();
// The Home Screen and Lock Screen widgets' count (only in builds made with the widgets flag).
registerWidgets();
