// CoreX: the Core studio, in its own window.
package main

import (
	"log"
	"os"
	"path/filepath"
	"runtime/debug"

	"github.com/jchv/go-webview2"
	"golang.org/x/sys/windows"
)

const site = "https://core-ihpe.onrender.com/"

func main() {
	data := filepath.Join(os.Getenv("LOCALAPPDATA"), "CoreX")
	// if the app ever closes by itself, the reason is written to this file
	os.MkdirAll(data, 0o700)
	if f, err := os.OpenFile(filepath.Join(data, "app.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
		log.SetOutput(f)
		debug.SetCrashOutput(f, debug.CrashOptions{})
	}
	w := webview2.NewWithOptions(webview2.WebViewOptions{
		AutoFocus:     true,
		DataPath:      data,
		WindowOptions: webview2.WindowOptions{Title: "CoreX", Width: 1280, Height: 800, IconId: 2, Center: true},
	})
	if w == nil {
		title, _ := windows.UTF16PtrFromString("CoreX")
		text, _ := windows.UTF16PtrFromString("CoreX needs Microsoft Edge WebView2. Install it from Microsoft's website, then open CoreX again.")
		windows.MessageBox(0, text, title, windows.MB_ICONERROR)
		return
	}
	defer w.Destroy()
	// tells the website it is running inside the studio app
	w.Init("if(location.origin+'/'===" + "'" + site + "')window.CoreXApp=true;")
	w.Navigate(site + "studio/")
	w.Run()
}
