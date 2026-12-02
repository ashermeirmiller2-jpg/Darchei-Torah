#!/usr/bin/env python3
"""Install a Shivti Go APK and request device-owner enrollment. Never resets a player."""
import argparse
import pathlib
import re
import shutil
import subprocess
import sys

PACKAGE = "com.shivtitorah.go"
COMPONENT = PACKAGE + "/.AdminReceiver"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apk", type=pathlib.Path, required=True)
    parser.add_argument("--serial", help="ADB serial; required when multiple devices are connected")
    args = parser.parse_args()
    adb = shutil.which("adb")
    if not adb:
        sys.exit("Install Android SDK Platform Tools first, or use the Chromebook browser instructions in START-HERE.md.")
    if not args.apk.is_file():
        sys.exit("APK file not found.")

    def run(*arguments, check=True):
        result = subprocess.run([adb, *(["-s", args.serial] if args.serial else []), *arguments], capture_output=True, text=True, timeout=180)
        output = (result.stdout + result.stderr).strip()
        if check and result.returncode:
            sys.exit("Setup stopped: " + output)
        return output

    devices = subprocess.run([adb, "devices"], capture_output=True, text=True, check=True).stdout
    connected = re.findall(r"^([^\s]+)\s+device$", devices, re.M)
    if not args.serial:
        if len(connected) != 1:
            sys.exit("Connect exactly one player, unlock its screen, and approve USB debugging. Use --serial if needed.")
        args.serial = connected[0]
    elif args.serial not in connected:
        sys.exit("That device is not connected or USB debugging has not been approved.")
    accounts = run("shell", "dumpsys", "account")
    if any(int(n) > 0 for n in re.findall(r"Accounts:\s*(\d+)", accounts)):
        sys.exit("Remove Google and other accounts from the player before device-owner enrollment. No data was erased.")
    print("Installing Shivti Torah…")
    result = run("install", "-r", str(args.apk.resolve()))
    if "Success" not in result:
        sys.exit("Installation was not confirmed: " + result)
    print("Checking device-owner support…")
    result = run("shell", "dpm", "set-device-owner", COMPONENT, check=False)
    policy = run("shell", "dumpsys", "device_policy")
    if not re.search(r"Device Owner[^\n]*\n(?:(?!Profile Owner).)*?com\.shivtitorah\.go", policy, re.S):
        sys.exit("Device-owner enrollment was not confirmed.\n" + result + "\nThe app is installed in test mode. Do not treat this player as locked down. No reset was performed.")
    run("shell", "am", "start", "-n", PACKAGE + "/.MainActivity")
    print("Device owner confirmed. On the player: test a shiur, Wi-Fi, and headphones. Then open Device settings → Administrator, choose a private PIN, and activate Shivti-only mode.")
    print("Activation disables USB debugging and file transfers. This tool does not activate restrictions automatically.")


if __name__ == "__main__":
    try:
        main()
    except (subprocess.SubprocessError, OSError) as error:
        sys.exit("Setup stopped: " + str(error))

