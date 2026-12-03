# Day Planner (Android app)

Shubham's personal day planner packaged as an Android app with Capacitor.

- `www/index.html` is the whole app: routine, tasks, meetings, habits, screen time, water.
- `src/bridge.js` connects it to the phone: voice input, spoken replies, reminders, and Claude (optional API key).
- The GitHub workflow `.github/workflows/day-planner-apk.yml` builds `DayPlanner.apk` on every push that changes this folder.

## Build locally

Needs Node 24, JDK 21 and the Android SDK.

```bash
npm ci
npm run sync
cd android && ./gradlew assembleDebug
```

The APK lands in `android/app/build/outputs/apk/debug/app-debug.apk`.
