# StreamPlayer Uploader for Android

Android utility that streams a selected video file directly from the Android document provider to the GitHub Releases asset upload endpoint. It does not load the full video into memory and does not use a browser CORS request or a relay server.

## Build
The GitHub Actions workflow `.github/workflows/build-uploader-android.yml` builds a debug APK. Open Actions, run **Build Android uploader APK**, then download the `StreamPlayer-Uploader-APK` artifact.

## GitHub token
Create a fine-grained personal access token scoped only to `shalev7948/StreamPlayer`, with **Contents: Read and write**. Enter it in the app only when uploading. Do not share the token.

## Notes
- Each GitHub Release asset must be under 2 GiB.
- Keep the app open and maintain a stable network connection during upload.
- This is a first test build; upload completion must be verified with an actual video file.
