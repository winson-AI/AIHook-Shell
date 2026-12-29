# Nearby calls

[简体中文](nearby.md) · [AIHook Shell](../README.en.md) · [v0.19.0 release](https://github.com/winson-AI/AIHook-Shell/releases/tag/v0.19.0)

Use a computer running AIHook Shell to host a room for phones, tablets, desktop browsers and compatible devices on the same network. Members can call each other or ask a local model a question if the host shares one. Keep the desktop service running even for phone-to-phone calls. To share task progress instead, see [Device connections](devices.en.md).

![Nearby discovery on the desktop](nearby.png)

## Install a mobile client

Desktop v0.19.0 includes the unchanged mobile downloads from v0.5.0. If you already have that version on your phone, keep using it.

Install the client before opening a room. Each room lasts at most 15 minutes.

| Device | Installation |
| --- | --- |
| Android 8.0 or later | [Download the v0.5.0 APK](https://github.com/winson-AI/AIHook-Shell/releases/download/v0.19.0/AIHook-Nearby-0.5.0-Android.apk) and follow the [Android guide](../mobile/android/README.en.md). |
| iPhone or iPad running iOS or iPadOS 17 or later | Open [AIHook.xcodeproj](../mobile/ios/AIHook.xcodeproj) in Xcode on a Mac. Select your signing team and device, then run the app. See the [iOS guide](../mobile/ios/README.en.md). |
| HarmonyOS 6.0.1 or later | Follow the [HarmonyOS guide](../mobile/harmony/README.en.md) to sign and install the native project for your device in DevEco Studio. The project ZIP requires a build and a valid signing profile. |

## Make your first Wi-Fi call

1. **Open a room.** Start the [desktop workbench](../README.en.md). Click the phone icon at the top right or choose **设备 → 附近通话** (Devices → Nearby calls). Name the computer. For an optional model, first add one under **智能体 → 扫描本机智能体** (Agents → Scan local agents), then select it in the call window. Click **开启附近发现** (Start nearby discovery). Grant local network access if prompted.
2. **Pair your phone.** Join the same trusted Wi-Fi network. In the mobile app, tap **查找附近的主机** (Find nearby hosts) or **搜索 Wi-Fi** (Search Wi-Fi) on iOS. Select the matching room. Compare the last eight characters of the certificate fingerprint on both screens. If they match, enter the desktop's six-digit pairing code and join. The contact list appears after pairing. Each desktop browser tab that joins counts as a separate member.
3. **Invite a second person.** Copy the invitation link or scan the QR code on iOS. Use [AirDrop](https://support.apple.com/en-us/119857) or [Quick Share](https://support.google.com/android/answer/9286773) from the system share sheet where available. If the app does not open, paste the entire `aihook://join?…` link in the client. It contains the code and certificate fingerprint. Anyone on the network with the link can join and forward it. Protect the clipboard and screenshots.
4. **Place a call.** Click **呼叫** (Call) beside a device. The recipient chooses **接听** (Answer). Allow microphone access when prompted. Both people can now talk, mute or hang up. Unanswered calls time out after 30 seconds. Keep mobile apps in the foreground. On the desktop, closing the active call window hangs up. Closing it while idle still allows incoming calls.
5. **Close the room.** Click **关闭附近发现** (Stop nearby discovery). This disconnects all members and invalidates the invitation. The 15-minute room limit also ends active calls. Reopening the room creates a new invitation.

## Connect a HarmonyOS device over USB

![HarmonyOS USB discovery on the desktop](harmony-usb.png)

1. Install DevEco Studio on the Mac and connect one Huawei device with a data cable. Authorize USB debugging for this Mac. In **附近通话** (Nearby calls), select **鸿蒙 USB** (HarmonyOS USB), optionally select a model and click **开启 USB 发现** (Start USB discovery). The first HDC connection may take several seconds.
2. In **AIHook 附近** on the phone, tap **查找 USB 主机** (Find USB host). Compare the last eight fingerprint characters and enter the six-digit code. Alternatively, paste the USB invitation from the desktop. Pair again each time you open a new room.
3. Click **关闭 USB 发现** (Stop USB discovery) on the computer before unplugging. The host listens only on loopback. HDC uses reverse port forwarding for discovery and encrypted calls in this room. USB mode neither advertises on the LAN nor forwards the workbench management port.

## Talk to a local model

By default the room supports device calls only. When the host explicitly selects a [local Ollama model](connectors.en.md#local-discovery-and-ollama), members can call it, type or dictate a question, review the text and send it. Use read-aloud to hear the answer. Each question is independent. The model receives only the submitted question and has no access to workbench tasks, attachments, tools or accounts.

Device calls carry live audio. Agent conversations use speech recognition and speech synthesis. In-app English or Mandarin dictation creates an editable draft on supported devices with the required language pack. HarmonyOS uses Core Speech Kit for local recognition and playback. iOS checks [on-device recognition support](https://developer.apple.com/documentation/speech/sfspeechrecognizer/supportsondevicerecognition), and Android 12 or later checks for an [on-device speech recognizer](https://developer.android.com/reference/android/speech/SpeechRecognizer#createOnDeviceSpeechRecognizer(android.content.Context)). If either service is unavailable, type or use keyboard dictation. The keyboard's settings determine how it processes speech.

The room allows 30 questions in total, each up to 1,200 UTF-16 code units. The model serves one call at a time. Wait for active workbench tasks, scans or agent check-ins to finish. A large model may take time to load. A recognized credit or token exhaustion signal closes the room without switching accounts.

## Troubleshooting

- **The host list is empty.** macOS advertises `_aihook._tcp.` via Bonjour. iOS uses [NetServiceBrowser](https://developer.apple.com/documentation/foundation/netservicebrowser) and Android uses [Network Service Discovery](https://developer.android.com/develop/connectivity/wifi/use-nsd). Check local network permission, the firewall and guest Wi-Fi isolation. If multicast or Bonjour advertising is unavailable, use the QR code or paste a link. Wi-Fi needs a private IPv4 interface. macOS uses the system `/usr/bin/openssl`. Linux uses OpenSSL 3+ at the same path by default. On Windows, set `AIHOOK_OPENSSL` to the absolute local path of a trusted OpenSSL 3+ executable before starting the host.
- **The invitation fails.** Confirm that the host is still running, the invitation is current and both devices are on the same subnet. Reopen the room after switching networks. If the fingerprints differ, stop and get a new invitation directly from the trusted desktop. System sharing only delivers the invitation. Both devices still need network access to the host.
- **No sound.** Check the audio input and output, mute controls, microphone permission and speech packages. Open the workbench at [the default loopback address](http://127.0.0.1:4387/) or your configured local port. Browser [microphone access](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) requires a secure context. The progress page has no call controls.
- **A device is missing.** Phones, speakers and other devices must run a client or implement the protocol below. AIHook does not enumerate Bluetooth peripherals, AirDrop users or arbitrary network services, and cannot dial telephone numbers.

## Data flow and client protocol

Wi-Fi mode opens a temporary WSS port on the chosen LAN interface. HarmonyOS USB mode binds it to loopback. The desktop browser connects through a separate loopback port. Mobile clients verify the temporary TLS certificate's SHA-256 fingerprint.

**The desktop host decrypts and relays calls. Calls have no end-to-end encryption.** The AIHook service does not save recordings or question history. Members can see each other's chosen names, which do not prove identity. Use trusted hosts, devices and networks.

1. DNS-SD TXT records contain `addr` and `fp`. A Wi-Fi invitation contains `host` (private IPv4 address), `port`, `fp` (hexadecimal SHA-256 of the leaf certificate in DER format) and `pin` (pairing code). Confirm the fingerprint independently before sending the code. A room holds up to ten members including the desktop and optional agent.
2. Connect to `wss://<host>:<port>/nearby`. Within seven seconds, send `{"type":"join","name":"Phone","pin":"123456"}` with the actual code. A `welcome` message includes the initial roster. Later `peers` messages update it. Each member has an `id`, `name` and `kind`. Failed pairing attempts are rate-limited.
3. Send `{"type":"call","to":"member-id"}`. The caller receives `ringing` and the recipient gets `incoming`. The recipient sends `accept` or `reject` as the message type. Once both sides receive `connected`, either can send binary audio frames. Send `hangup` to end the call. Release the microphone on `ended` or disconnection.
4. Use mono 16 kHz signed 16-bit little-endian PCM in frames of 20–80 ms. A 640-byte frame is recommended. The agent answers automatically and accepts only text questions such as `{"type":"ask","text":"What is 17 + 28?"}`. Read `text` from an `answer` message or `message` from an `error`.

## Regression checks

From the repository root, run the server and browser tests.

```sh
npm test
npm run build && npm run test:ui
```

Server tests cover certificates, pairing limits, declining and accepting calls, two-way audio frames, model exchanges, disconnection and expiry. The UI test uses synthetic audio in two Chrome pages to check permission timing, muting and microphone release on hangup. On macOS, run `AIHOOK_TEST_BONJOUR=local node --test server/nearby.test.mjs` for local-only Bonjour discovery. Use the mobile guides above to check actual Wi-Fi discovery, USB pairing, microphones and speakers on physical devices.
