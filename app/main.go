// Core for Windows. Opens the Core website in its own Microsoft Edge app window,
// and registers core:// links so the website's Play button can open the app.
package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const site = "https://core-ihpe.onrender.com/"

func setKey(path, name, value string) {
	k, _, err := registry.CreateKey(registry.CURRENT_USER, path, registry.SET_VALUE)
	if err != nil {
		return
	}
	defer k.Close()
	k.SetStringValue(name, value)
}

// core:// links open this file (for this Windows user only, no admin rights needed)
func register() {
	exe, err := os.Executable()
	if err != nil {
		return
	}
	setKey(`Software\Classes\core`, "", "URL:Core")
	setKey(`Software\Classes\core`, "URL Protocol", "")
	setKey(`Software\Classes\core\shell\open\command`, "", `"`+exe+`" "%1"`)
}

func browser() string {
	for _, program := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
		for _, root := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
			if dir := os.Getenv(root); dir != "" {
				path := filepath.Join(dir, program)
				if _, err := os.Stat(path); err == nil {
					return path
				}
			}
		}
	}
	return ""
}

func fail(message string) {
	title, _ := windows.UTF16PtrFromString("Core")
	text, _ := windows.UTF16PtrFromString(message)
	windows.MessageBox(0, text, title, windows.MB_ICONERROR)
}

func main() {
	register()
	url := site + "?app=1"
	// only known links are accepted; nothing from the link is passed on
	if len(os.Args) > 1 && strings.HasPrefix(os.Args[1], "core://play/sky-obby") {
		url += "&play=1#/games/sky-obby"
	}
	path := browser()
	if path == "" {
		fail("Core needs Microsoft Edge or Google Chrome. Install one, then open Core again.")
		return
	}
	// its own profile, so you stay logged in to Core separately from your browser
	err := exec.Command(path, "--app="+url,
		"--user-data-dir="+filepath.Join(os.Getenv("LOCALAPPDATA"), "Core", "Profile"),
		"--no-first-run", "--no-default-browser-check", "--start-maximized").Start()
	if err != nil {
		fail("Core couldn't open: " + err.Error())
	}
}
