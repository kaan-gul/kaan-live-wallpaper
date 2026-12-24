# MMU KAAN Live Wallpaper

**English** | [Türkçe](README.tr.md)

A 3D live wallpaper for [Lively Wallpaper](https://www.rocksdanister.com/lively/) on Windows. The Turkish fighter jet MMU KAAN flies in formation with the Kızılelma and ANKA-3 drones above the clouds, and their noses follow your mouse. You can also turn on a jet sound in the background.

![The aircraft turn their noses towards the mouse](images/tanitim.gif)

| Sunset | Day | Night |
|---|---|---|
| ![Sunset](images/gun-batimi.jpg) | ![Day](images/gunduz.jpg) | ![Night](images/gece.jpg) |

## Installation

1. Install Lively Wallpaper on Windows.
2. Download `kaan-live-wallpaper.zip` from the **Releases** section of this repository.
3. Drag the zip into the Lively window without extracting it.
4. Click the **MMU KAAN** card in the library.

To try it without Lively, open the [live demo](https://kaan-gul.github.io/kaan-live-wallpaper/wallpaper/) in a desktop browser. It takes a few seconds to load.

## Settings

Right-click the card and choose **Customize**. The labels in Lively are in Turkish; this table lists them in the same order:

| Setting | What it does |
|---|---|
| Sky | Automatic by time of day, sunset, day or night |
| Flight speed | How fast the clouds move past |
| Afterburner | Flame strength. Higher values also make the sound harsher |
| Formation flight | When off, KAAN flies alone |
| Aircraft spacing | Distance between the aircraft |
| Mouse sensitivity | How strongly the noses follow the mouse |
| Gliding motion | How much the aircraft sway |
| Size | Size of the aircraft |
| Horizontal position | Moves the aircraft left or right |
| Jet sound | Off (0) by default, try around 40 |
| Frame rate limit | 30, 60 or 144 |
| Image quality | Normal (lowest GPU use), High or Ultra |

If your computer struggles, set the quality to "Normal" and the frame rate limit to 30. If Lively is set to play audio only on the desktop, the sound stops when you switch to another window.

## Building from source

Requires Node.js.

```
npm ci
npm run build
```

The output is written to `wallpaper/app.js`.

| File | Contents |
|---|---|
| `src/main.js` | Scene, formation flight, mouse following, Lively settings |
| `src/sky.js` | Sky and clouds |
| `src/aircraft.js` | Kızılelma and ANKA-3 models |
| `src/sound.js` | Jet sound (generated in code, not a recording) |

## Credits and license

- **KAAN model:** ["KAAN - Milli Muharip Uçak - KAAN 3D MODEL"](https://sketchfab.com/3d-models/kaan-milli-muharip-ucak-kaan-3d-model-43fd80d277bf40aea2cac1cc4d9de46e) by [Özcan Özaltın](https://sketchfab.com/ozcan_36), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Modified: landing gear and external stores removed, textures recompressed and some of them downscaled, canopy made opaque. See [THIRD_PARTY.md](wallpaper/THIRD_PARTY.md) (in Turkish).
- **Code:** [MIT](LICENSE). The MIT license does not cover the KAAN model, the logos or the brand names.

This is an unofficial fan project. It is not affiliated with TUSAŞ (Turkish Aerospace) or Baykar. Names and logos belong to their respective owners.
