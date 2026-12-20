# Share task progress with another device

[简体中文](devices.md) · [AIHook Shell](../README.en.md) · [Nearby calls](nearby.en.md)

Open **设备** (Devices) in the desktop workbench. In **设备互联** (Device connections), choose **局域网** (Local network) or **USB 数据线** (USB cable). The receiving device needs only a browser. For voice calls or questions to a local agent, open [Nearby calls](nearby.en.md) separately. Each feature has its own pairing link and stop control.

## What the other person can see

The paired page follows the most recently submitted task. It shows the title, stage, progress and last four status updates, which may include member names. Visitors can leave messages of up to 280 characters, limited to one every two seconds per sharing session. Demo tasks carry the **演示** (Demo) label. The static example on the home screen stays private.

**Stop sharing before submitting a sensitive task.** The title uses the first 36 UTF-16 code units of your prompt, which may reveal the entire text of a short prompt. While sharing remains active, the paired page follows each new submission automatically.

## Over a trusted local network

1. Connect the desktop and receiving device to the same trusted network. Phones, tablets, computers and watches with modern JavaScript support can open the page.
2. Click **开启局域网共享** (Start LAN sharing). Scan the QR code with the receiving device. If the scanner truncates the URL, copy the full link, including the pairing code after `#`.
3. Click **停止共享** (Stop sharing) on the desktop when finished. Links expire after 15 minutes at most. Starting a new session invalidates the previous link immediately.

**LAN sharing uses plain HTTP. Anyone with the link and network access can view progress and leave messages.** Keep secrets and personal data out of titles, status updates and messages. The page reads the pairing code from the [URL fragment](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment) and sends it in an authorization header. This does not provide [HTTPS transport protection](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html#https).

The service listens temporarily on one selected private IPv4 interface. If no address is available, check Wi-Fi or Ethernet. If the page will not open, check the host firewall, guest network isolation and VPN routes. Keep the port off the public internet.

## Android over USB

1. Make sure the desktop service can find [adb from Android SDK Platform Tools](https://developer.android.com/tools/adb). Connect the phone with a data cable. Enable USB debugging and authorize only a computer you trust.
2. Choose **USB 数据线 → 扫描 USB 设备** (Scan USB devices). If the phone needs authorization, approve the prompt on the phone and scan again. Choose **连接** (Connect) for the intended device.
3. Open the pairing URL on that Android device. Its `127.0.0.1` address refers to the phone itself. A temporary USB mapping forwards the port to the desktop. Turn off Wi-Fi on the phone to check the USB path.
4. Stop sharing before unplugging. The app attempts to remove its mapping. After an unexpected exit, use [adb reverse --list](https://android.googlesource.com/platform/packages/modules/adb/+/refs/heads/main/docs/user/adb.1.md) to inspect leftover mappings. Remove only ports you can identify as part of your session.

Scanning uses `adb devices -l` and may start the local ADB server. It filters out common emulator and wireless debugging addresses. The desktop browser receives temporary device IDs in place of serial numbers. The service runs `adb reverse --no-rebind` only when you select a device. It neither installs software nor opens the phone's browser.

## iPhone, iPad and watches

If [idevice_id](https://github.com/libimobiledevice/libimobiledevice/blob/master/docs/idevice_id.1) is available, it lists USB-connected iOS devices. On macOS the scanner can also check the USB device tree when this tool is missing. USB support for iPhone and iPad is limited to detection. Use LAN sharing for progress. Watch browsers must accept the full link and run JavaScript.

## Access and verification

The paired page uses a separate port from the local management service. It can read a reduced progress summary and send text messages. It has no interface for account management, file access, tool calls or starting and stopping tasks. **在线** (Online) counts browser pages that synced in the last 12 seconds. Two tabs on the same device count twice.

Run `node --test server/devices.test.mjs` from the repository root to check pairing, expiry, shutdown, field filtering, message validation and Android forwarding. Tests use loopback networking and simulated device output. Check connectivity, USB authorization and browser compatibility on the actual devices.
