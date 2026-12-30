# Xplore Japan

Walk through a 3D map of Japan in the browser. Pick a place from the list, or click anywhere on the map, and explore on foot.

The buildings, signs and trees come from [Project PLATEAU](https://www.mlit.go.jp/plateau/), the Japanese government's open 3D city data. They are streamed live around the player, so nothing has to be downloaded first and no API key is needed.

**Try it: https://reygaelkigia.github.io/Xplore-Japan/**

## Run it

```sh
npm install
npm run dev
```

`npm run build` writes a static site to `dist`, which any web host can serve. Every push to `main` publishes the site to GitHub Pages.

## Controls

| | Keyboard and mouse | Touch |
|---|---|---|
| Walk | W A S D or arrow up/down | Left stick |
| Run | Hold Shift | Push the stick to the edge |
| Jump | Space | |
| Look | Drag, or click once to use the mouse (Esc to release); Q and E turn | Drag |

## Good to know

- Detail varies by city. PLATEAU covers about 260 municipalities in detail. Buildings without photos in the data get generic windows, which are not real.
- Facade photos were taken from aircraft, so signs and shopfronts at eye level can be blurry.
- PLATEAU's streaming service is run as a trial, without a guarantee that it stays available.
- Most laptops with two graphics chips run browsers on the slower one. On Windows, set your browser to "High performance" under Settings > System > Display > Graphics for a sharper picture.

## Code

| File | What it does |
|---|---|
| `src/places.ts` | The places in the list. Add new ones here |
| `src/walker.ts` | Walking, gravity and collisions |
| `src/streaming.ts` | Loads and unloads city data around the player |
| `src/textures.ts`, `src/compress.worker.ts` | Compress facade photos for the graphics chip, so they stay sharp and fit in memory |
| `src/shaders.ts` | Sunlight and shadows on the city, and windows for buildings without photos |
| `src/atmosphere.ts` | Sky, clouds, haze, contact shadows and asphalt |
| `src/quality.ts` | Lowers resolution and effects when frames take too long |
| `src/world.ts` | Globe, terrain and imagery |
| `src/main.ts` | Connects the map, travel and walking |
| `scripts/build-catalog.mjs` | Rebuilds `public/data/tilesets.json` with `npm run catalog` |

## Data credits

3D city models, terrain and aerial photos: Project PLATEAU, Ministry of Land, Infrastructure, Transport and Tourism (CC BY 4.0). Maps and aerial photos: [GSI tiles](https://maps.gsi.go.jp/development/ichiran.html), Geospatial Information Authority of Japan. The credits shown in the app are required and must stay visible.
