# AIHook Nearby for iPhone and iPad

[简体中文](README.md) · [AIHook Shell](../../README.en.md) · [Nearby calls](../../docs/nearby.en.md)

This SwiftUI client runs on iOS and iPadOS 17 or later. Install it from source using Xcode on a Mac. The repository includes the Xcode project and the client uses only system frameworks.

## Language and downloads in 0.5.0

Tap the globe in the upper-right corner and choose **System**, **简体中文** or **English**. The first launch follows the preferred system language. All Chinese variants use Simplified Chinese and other languages use English. The choice takes effect immediately and survives a restart. Existing status messages, dictation and speech playback follow your choice. Names, drafts and agent replies stay in their original language. Switching during dictation stops recognition and keeps the current draft.

iOS chooses its permission language from system or per-app settings. The in-app selector leaves iOS settings, the system share sheet and keyboard unchanged.

- **AIHook-Nearby-0.5.0-iOS-Project.zip** contains the Xcode project. Extract it and open `AIHook.xcodeproj`. Installing on a physical device requires your own signing team.
- **AIHook-Nearby-0.5.0-iOS-Simulator.zip** works only in iOS Simulator on a Mac. It cannot run on a physical iPhone or iPad. Start one iOS 17 or later simulator. Drag `AIHook.app` into the simulator or run the following from the extracted folder containing the app.

```sh
xcrun simctl install booted AIHook.app
xcrun simctl launch booted local.aihook.nearby
```

## Install and join a room

1. Open [AIHook.xcodeproj](AIHook.xcodeproj) in Xcode and select the **AIHook** target. In **Signing & Capabilities**, select your development team and change the bundle identifier if needed. Choose your paired device as the run destination and click **Run**.
2. Join the same trusted Wi-Fi network as the computer. Start a [nearby room](../../docs/nearby.en.md) on the desktop. On your iPhone or iPad, tap **Search Wi-Fi**, allow local network access and select the host. You can also select **Scan QR**, paste a complete link under **Enter invite** or open an invitation received via AirDrop.
3. Compare the last eight characters of the certificate fingerprint with the value on the desktop. **Cancel if they differ.** For a discovered host, enter the six-digit pairing code from the desktop. Choose a name other members can recognize and tap **Join**.
4. Select a contact to place a call. The recipient can accept with **Answer** or decline. Allow microphone access for voice calls. Audio starts once the call connects. You can mute or hang up. Keep the app in the foreground, as switching to the background leaves the room.

To invite someone, tap **AirDrop or share invite** and choose a recipient in the system share sheet. They need the client and a connection to the same host. The link contains the pairing code and expires 15 minutes after the desktop opens the room, or sooner if the room closes. Forwarding it does not extend that time. Keep links and screenshots private. AirDrop delivers the invitation. The host supplies the contact list, and the app does not enumerate nearby AirDrop users or Bluetooth devices.

## Ask a local agent

The host must explicitly share a local Ollama model. Select that agent and type a question, or tap **Voice input** for on-device Mandarin or US English dictation. The app requests microphone and speech recognition access when you start dictation. Tap again to stop or wait for the 45-second limit. Review the draft, edit as needed and send it. Enable **Read answers aloud** to hear replies on the device.

If on-device recognition is unavailable, you can still type or use keyboard dictation. The keyboard uses its own privacy settings. The app's speech recognizer requires local processing and does not fall back to online recognition. Only the text you send goes to the host for the model to process. The host limits each question to 1,200 UTF-16 code units and the room to 30 questions in total.

## Troubleshooting

- If no host appears, check **Settings → Privacy & Security → Local Network** and confirm the router allows devices to reach one another. When Bonjour multicast is blocked but direct connections work, try the QR code or full invitation link.
- QR scanning requires camera permission and support for VisionKit scanning. Paste a link if scanning is unavailable.
- If the code expires or the fingerprint changes, get a fresh invitation directly from the current desktop host and compare the fingerprint again.

## Network, audio and privacy

- A manual search browses `_aihook._tcp.` over Bonjour for up to 15 seconds. The client accepts only RFC 1918 private IPv4 addresses from an invitation or a service TXT record. Check the advertised fingerprint independently.
- Each connection uses a new ephemeral `URLSession`. The client rejects redirects and checks the target IP, port and full SHA-256 digest of the leaf certificate's DER bytes before joining over WSS. It leaves system trust settings unchanged and does not save pairing codes or question history.
- Calls use mono 16 kHz signed 16-bit little-endian PCM. The client sends 20 ms frames and accepts 20–80 ms frames. The host relays audio and can access its contents. Muting pauses transmission. Hanging up, an audio interruption, disconnecting or moving the app to the background releases the microphone.

See Apple's guides to [local network privacy](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy), [server trust validation](https://developer.apple.com/documentation/foundation/performing-manual-server-trust-authentication) and [on-device speech recognition](https://developer.apple.com/documentation/speech/sfspeechrecognitionrequest/requiresondevicerecognition).

## Regression checks

The loopback test needs the desktop host from the full repository. Install the repository's Node dependencies and Xcode command-line tools. From the repository root on a Mac, run the loopback test.

```sh
node mobile/ios/Regression/run.mjs
```

The script compiles the production Swift networking, resampling and audio framing code. It checks frame length and levels after converting synthetic inputs at 8, 16, 44.1 and 48 kHz to 16 kHz. It then starts a temporary host bound only to `127.0.0.1` with discovery disabled. Two Swift clients test invitation parsing, rejection of a mismatched fingerprint, WSS pairing, contacts, rejecting and accepting calls, synthetic two-way audio, hangup and a simulated agent exchange.

The test uses no real model or microphone. Its loopback address initializer is compiled only on macOS with `LOCAL_REGRESSION` enabled.

In the standalone project, select an iPhone simulator and run **Product → Test** in Xcode. The tests cover language selection, localized privacy descriptions, speech locale, invitation validation and unchanged user content. The UI test changes languages, verifies an existing error message and relaunches the app to check persistence. To build without signing, run these commands from the project directory.

```sh
xcodebuild -project AIHook.xcodeproj -scheme AIHook -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build-for-testing
xcodebuild -project AIHook.xcodeproj -scheme AIHook -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build
```

For acceptance testing, use two physical devices on the same network. Check invitation delivery, rejection of a wrong fingerprint, two-way speech, muting and disappearance of the microphone indicator after hangup. Confirm that each English or Mandarin draft stays on the device until you send it.

If you change the file list, you can use XcodeGen and [project.yml](project.yml) to regenerate the project.
