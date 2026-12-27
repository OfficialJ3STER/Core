// Core for Windows: opens the Core website in its own window,
// and registers core:// links so the website's Play button can open the app.
package main

import (
	"log"
	"os"
	"path/filepath"
	"regexp"
	"runtime/debug"
	"unsafe"

	"github.com/jchv/go-webview2"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const site = "https://core-ihpe.onrender.com/"

// built-in games, or p123 for a published one
var link = regexp.MustCompile(`^core://play/(sky-obby|sword-arena|p[0-9]{1,9})/?$`)

func setKey(path, name, value string) {
	k, _, err := registry.CreateKey(registry.CURRENT_USER, path, registry.SET_VALUE)
	if err != nil {
		log.Println(err)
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

// closeOld closes a Core window that's already open, so there's only one at a time
func closeOld() {
	user32 := windows.NewLazySystemDLL("user32.dll")
	class, _ := windows.UTF16PtrFromString("webview")
	title, _ := windows.UTF16PtrFromString("Core")
	old, _, _ := user32.NewProc("FindWindowW").Call(uintptr(unsafe.Pointer(class)), uintptr(unsafe.Pointer(title)))
	if old != 0 {
		user32.NewProc("PostMessageW").Call(old, 0x0010 /* WM_CLOSE */, 0, 0)
	}
}

func main() {
	data := filepath.Join(os.Getenv("LOCALAPPDATA"), "Core")
	// if the app ever closes by itself, the reason is written to this file
	os.MkdirAll(data, 0o700)
	if f, err := os.OpenFile(filepath.Join(data, "app.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
		log.SetOutput(f)
		debug.SetCrashOutput(f, debug.CrashOptions{})
	}
	log.Println("Core started")

	register()
	url := site + "?app=1"
	// only known links are accepted; nothing from the link is passed on
	if len(os.Args) > 1 {
		if found := link.FindStringSubmatch(os.Args[1]); found != nil {
			url += "&play=1#/games/" + found[1]
			closeOld()
		}
	}

	w := webview2.NewWithOptions(webview2.WebViewOptions{
		AutoFocus: true,
		// keeps you logged in between launches
		DataPath: data,
		WindowOptions: webview2.WindowOptions{Title: "Core", Width: 1100, Height: 750, IconId: 2, Center: true},
	})
	if w == nil {
		title, _ := windows.UTF16PtrFromString("Core")
		text, _ := windows.UTF16PtrFromString("Core needs Microsoft Edge WebView2. Install it from Microsoft's website, then open Core again.")
		windows.MessageBox(0, text, title, windows.MB_ICONERROR)
		return
	}
	defer w.Destroy()
	// tells the website it is running inside the app
	w.Init("if(location.origin+'/'===" + "'" + site + "')window.CoreApp=true;")
	w.Navigate(url)
	w.Run()
	log.Println("Core closed normally")
}
