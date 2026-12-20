#!/usr/bin/env python3
"""Exercise the language picker on an isolated Android emulator with AIHook installed."""
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PACKAGE = "io.aihook.nearby"
PICKER = ("EN ▾", "中 ▾")
FOLLOW = ("Follow system", "跟随系统")


class Emulator:
    def __init__(self, serial):
        if not re.fullmatch(r"emulator-\d{4,5}", serial):
            raise ValueError("Use a dedicated Android emulator serial")
        self.command = [str(Path(os.environ["ANDROID_HOME"]) / "platform-tools/adb"), "-s", serial]

    def adb(self, *args):
        return subprocess.check_output(self.command + list(args), text=True, timeout=30)

    def restart(self):
        self.adb("shell", "am", "force-stop", PACKAGE)
        self.adb("shell", "am", "start", "-W", "-n", PACKAGE + "/.MainActivity")

    def find(self, *labels):
        # Parse in memory and keep the UI out of logs, including any private invite.
        for _ in range(3):
            xml = self.adb("exec-out", "uiautomator", "dump", "/dev/tty")
            if "</hierarchy>" in xml:
                root = ET.fromstring(xml[:xml.index("</hierarchy>") + len("</hierarchy>")])
                for node in root.iter("node"):
                    if node.get("package") == PACKAGE and node.get("text") in labels:
                        return node
            time.sleep(0.5)
        raise AssertionError(f"Missing app control: {labels}")

    def tap(self, *labels):
        node = self.find(*labels)
        left, top, right, bottom = map(int, re.findall(r"\d+", node.get("bounds")))
        self.adb("shell", "input", "tap", str((left + right) // 2), str((top + bottom) // 2))

    def choose(self, *option):
        self.tap(*PICKER)
        self.tap(*option)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python3 checks/language-emulator.py emulator-5578")
    phone = Emulator(sys.argv[1])
    phone.restart()
    phone.choose(*FOLLOW)
    initial = phone.find(*PICKER).get("text")
    try:
        for option, heading in [("简体中文", "附近的伙伴"), ("English", "Nearby")]:
            phone.choose(option)
            phone.find(heading)
            phone.restart()
            phone.find(heading)
            print(f"PASS · {option} live switch and cold restart", flush=True)
    finally:
        phone.choose(*FOLLOW)
    phone.find(initial)
    phone.restart()
    phone.find(initial)
    print("PASS · restored Follow system and cold restart")
