// Core for Windows: opens the Core website in its own window.
package main

import (
	"os"
	"path/filepath"
	"unsafe"

	"github.com/jchv/go-webview2"
	"golang.org/x/sys/windows"
)

const site = "https://core-ihpe.onrender.com/"

func main() {
	w := webview2.NewWithOptions(webview2.WebViewOptions{
		AutoFocus: true,
		// keeps you logged in between launches
		DataPath: filepath.Join(os.Getenv("LOCALAPPDATA"), "Core"),
		WindowOptions: webview2.WindowOptions{Title: "Core", Width: 1100, Height: 750, IconId: 2, Center: true},
	})
	if w == nil {
		title, _ := windows.UTF16PtrFromString("Core")
		text, _ := windows.UTF16PtrFromString("Core needs Microsoft Edge WebView2. Install it from Microsoft's website, then open Core again.")
		windows.MessageBox(0, text, (*uint16)(unsafe.Pointer(title)), windows.MB_ICONERROR)
		return
	}
	defer w.Destroy()
	// tells the website it is running inside the app
	w.Init("if(location.origin+'/'===" + "'" + site + "')window.CoreApp=true;")
	w.Navigate(site)
	w.Run()
}
