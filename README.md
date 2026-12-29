Developed by :   Naveen Savanur   |   Dec 05, 2026   |   ver v01.2-20261205

# YouTube WASD Navigator

A lightweight, cross-browser Manifest V3 extension that lets you navigate `youtube.com` using your left hand (`W`, `A`, `S`, `D`, `Enter`, `Q`), just like an Amazon Fire Stick or TV remote.

## Controls

- **`W` / `A` / `S` / `D`**: Move the highlight up, left, down, or right across video thumbnails, playlists, Shorts, filter chips, channel tabs, and sidebar items.
- **`Enter`** (or **`F`** outside a video page): Play the highlighted video or open the selected tab/chip/playlist. Inside a video, `F` keeps YouTube's native fullscreen toggle.
- **`Q`**: Exit fullscreen when in fullscreen mode, or go back to the previous page (`history.back()`).
- **`E`**: Go forward to the next page (`history.forward()`).
- **`R`**: Reload the current page.
- **`Esc`**: Clear the current highlight.

### Smart Guards
- Automatically pauses when typing in YouTube's search bar, comments, or any text input.
- Ignores modifier combinations (`Ctrl+W`, `Ctrl+S`, `Ctrl+D`, `Ctrl+A`, etc.) so normal browser shortcuts continue working.
- Built-in YouTube player shortcuts (`J`, `K`, `L`, `Space`, `F`, `M`, etc.) remain untouched.

## Installation

### Brave / Chrome / Edge / Opera / Vivaldi (Chromium)
1. Open `brave://extensions` (or `chrome://extensions`, `edge://extensions`).
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this project folder (`Youtube Navigator`).
4. Open [YouTube](https://www.youtube.com) and press `W`, `A`, `S`, or `D` to start navigating!

### Firefox
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**.
3. Select `manifest.json` from this project folder.

-------------------------------------------------------------------------------------------------------------------------------------------------------------------------

### Screenshot

<img width="389" height="617" alt="Youtube Navigator" src="https://github.com/user-attachments/assets/160a3208-adcd-4769-9c83-325ad201a4ca" />
