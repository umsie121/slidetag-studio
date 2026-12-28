# SlideTag Studio

Design up to twelve slides for a **Kodak SlideTag** (the 1.54" six-colour e-ink keychain) using photos, presets or
Claude, then send them to the tag over Bluetooth.

- **Ask Claude:** describe a frame ("a ray-traced chrome key on a chequerboard at sunset") and Claude writes the drawing
  code. Remix any frame, including the built-in ones.
- **Darkroom presets:** film-box cover, split-flap prayer board, barometer with the day's forecast, optical illusions,
  photos and headlines.
- **Made for the panel:** artwork is mapped to the panel's six inks, text stays crisp, and frames are fitted to the
  app's ~19.5 KB slot budget where possible.
- **One tap to send:** all frames go to the tag in one Bluetooth connection, the same way the Kodak app sends a slideshow.

## Run locally

You don't need to deploy a server. With Python 3 installed, open a terminal in the project directory and run:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open **http://localhost:8000/** in Chrome on the same computer. Leave the terminal running while you use the app;
press **Control-C** to stop the server. Open the HTTP address rather than `index.html` directly: Chrome blocks the
app's JavaScript modules when opened as a `file://` URL. The loopback binding makes this local server accessible only
on that computer.

## Use it

1. Open the page in a browser with Web Bluetooth: **Bluefy** on iPhone, or **Chrome** on Mac, Android or Windows.
   (Safari and other iPhone browsers can't use Bluetooth.)
2. Settings: your name, the label for the film edge, your place (for weather and prayer times), and your
   [Anthropic API key](https://console.anthropic.com/) if you want to design frames by prompt.
3. Close the Kodak Memory Link app, press the tag's button, tap **Send to keys** and pick the tag (`MS01-Find My`).

### Edit a photo

Choose **Photo** under Darkroom presets, then select an image. Drag the preview or use the position and zoom sliders to
frame it; adjust brightness, contrast and saturation to taste. Choose **Photo** for dithered tones or **Poster** for
flat ink colours without dithering. In Poster mode, increase **Poster smoothing** to reduce speckles; zero leaves the
photo unsmoothed. **Reset** restores the photo's default framing, adjustments and Photo style.

Adjustments and style are saved per frame in this browser. The preview shows the six-ink image after fitting to the
tag's storage limit; fitting may reduce detail, and physical colours may look different. Imported photos are resized and
compressed to fit browser storage, so extreme zoom may reveal softness.

**Sending replaces every photo on the tag.** Find My pairing is not touched.
If sending stops, the **Send log** below the frame code opens with the failed step and the number of frames the tag
acknowledged. The wipe may already have happened. The app spaces Bluetooth writes to reduce dropped data; transfer can
take several minutes.

## Privacy

Photos, frames, photo adjustments, settings and the API key are saved in **browser local storage**, not by the Python
server. They persist after stopping the server or restarting the browser, but are specific to the browser profile and
site address: `localhost` and `127.0.0.1`, or a different port, have separate storage. Clearing that site's browser
data removes them, including the API key; private browsing or browser storage policies may also discard them.

Photo editing and rendering happen in the browser. The API key is sent to Anthropic for prompts; latitude and longitude
are sent to Open-Meteo for the forecast. Frame code written by Claude runs in a Web Worker, which never sees the key.

## How it works

The tag speaks a small protocol over one Bluetooth LE service (`00002760-08c2-11e1-9073-0e8ac72e1001`):

| Step | Bytes |
|---|---|
| Command | `"XTE" 01 <len> <checksum> <cmd> <params>` |
| Image page | `"XTE" 02 <len16> <checksum> <pages> <index> <up to 1211 bytes>` |
| Reply | `"XTE" 04 <len> <checksum> <cmd> <FF = ok>` then a bitmap of received pages |

A slide is an `XTEK` file: 240×240 pixels at two per byte (black 0, white 1, yellow 2, red 3, blue 5, green 6), each half
run-length encoded. A slideshow send is: clock sync (`07`), play in order (`1C`), delete all (`1B` mode 3 action 5), then
for each slot: clear space (`01`), the pages, and save (`1B` mode 3, action 2, or 1 for the last, which is shown).
`js/protocol.js` has the details.

## Not affiliated

Not made by, affiliated with or endorsed by Kodak or Reto. "Kodak" and "SlideTag" are their trademarks, used only to say
what this works with. Use at your own risk.

## Licence

MIT. Prayer times use [adhan-js](https://github.com/batoulapps/adhan-js) (MIT, `vendor/adhan-LICENSE`).
