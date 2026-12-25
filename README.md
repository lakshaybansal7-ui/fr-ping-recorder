# FR Ping Recorder

An Android pilot for collecting field recruiter location pings with an offline upload queue, built during my work at Snabbit. The repository includes the v0.9 Android source and selected backend code.

## How it works

1. The field recruiter enrolls the device and grants location permission.
2. A foreground service requests location updates and stores accurate fixes locally.
3. Saved pings upload in batches over HTTPS; failed uploads remain queued for retry.
4. Supabase functions validate the device token and store pings separately from daily reporting snapshots.

The app also reports limited health events so the pilot can distinguish a quiet route from a device that stopped uploading. Tracking requires participant setup and Android permissions; timing depends on the device and OS.

## Build

Open the project in Android Studio, or build with an installed Android SDK:

```bash
./gradlew :app:assembleDebug
```

The app's service host and publishable client key are placeholders in this public copy. Configure your own backend before testing enrollment or upload. No device tokens, employee enrollment lists, pings, or location exports are included.

## Repository layout

| Path | Purpose |
|---|---|
| `app/` | Android UI, foreground service, local queue, and diagnostics |
| `supabase/functions/` | Enrollment, ingestion, health, and status endpoints |
| `supabase/migrations/` | Database objects used by the pilot |
| `gas-sync/`, `status-sheet/` | Reporting integrations and checks |

This is a redacted portfolio copy. The backend functions need project-specific configuration and authorized data to run.
