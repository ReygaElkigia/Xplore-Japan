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
| Settings | O | Settings button |

## Settings

"Auto" picks the graphics from the graphics chip, memory and kind of device, and lowers the detail when frames come too slowly. You can also choose Low to Ultra, or set the resolution, view distance, street objects, shadows and smooth edges yourself. Frames per second can be left on Auto, limited to 30 or 60, or not limited. Choices are remembered in the browser.

## Good to know

- The city is drawn in the style of a game. Building shapes, streets and their widths are real. Windows, shops, signs and road markings are made up.
- Wall colours come from real photos where the data has them. Everything else you see is drawn by the app.
- Famous sights are models made for this app: Senso-ji, the castles of Osaka, Himeji and Matsue, Tokyo Tower, Skytree, the TV towers of Nagoya and Sapporo, Tokyo Station, the dome in Hiroshima, and the screens, gates and giant signs of Shibuya, Dotonbori, Kabukicho, Akihabara, Ginza, Gion and Kamakura. Position and size are close to the real ones, the details are simplified.
- Signs and adverts use made-up names and drawings. The real ones are brands, logos and characters that belong to others.
- Poles, wires, lamps, vending machines, parked cars and street trees are placed by rules along the real streets, not where the real ones stand.
- You can see about 240 metres on "Medium", so that it runs on laptops without a graphics card. Some landmarks have a longer view. Set this per place with `view` in `src/places.ts`.
- PLATEAU's streaming service is run as a trial, without a guarantee that it stays available.
- Most laptops with two graphics chips run browsers on the slower one. On Windows, set your browser to "High performance" under Settings > System > Display > Graphics for a sharper picture.

## Code

| File | What it does |
|---|---|
| `src/places.ts` | The places in the list. Add new ones here |
| `src/walker.ts` | Walking, gravity and collisions |
| `src/streaming.ts` | Loads and unloads city data around the player |
| `src/ground.ts`, `src/ground.worker.ts` | Paint roads, pavements, grass and water from the official vector map |
| `src/land.ts`, `src/land.worker.ts`, `src/relief.ts` | The shape of the ground, with the roads made level |
| `src/map-data.ts` | Reads the vector map, and holds the streets that are paved or closed to cars |
| `src/street.ts`, `src/street-plan.ts`, `src/street-things.ts` | Poles, wires, lamps, signs, cars and trees along the streets |
| `src/signs.ts` | The shop signs |
| `src/landmarks.ts` | Puts our own models in place of the plain blocks in the city data |
| `src/sensoji.ts`, `src/castle.ts`, `src/tower.ts`, `src/brick.ts`, `src/attractions.ts` | Those models, and where they stand |
| `src/temple.ts`, `src/temple-paint.ts`, `src/billboards.ts`, `src/model-paint.ts`, `src/mesh.ts` | Their shapes, patterns, lettering and screens |
| `src/textures.ts` | Takes wall colours from photos |
| `src/shaders.ts` | Walls, windows, shops and roofs, with sunlight and shadows |
| `src/atmosphere.ts` | Sky, clouds, and the mist where the view ends |
| `src/settings.ts` | The settings window, and the guess at what suits the device |
| `src/quality.ts` | Applies the settings, and adjusts them on "Auto" |
| `src/world.ts` | Globe, terrain and imagery |
| `src/main.ts` | Connects the map, travel and walking |
| `scripts/build-catalog.mjs` | Rebuilds `public/data/tilesets.json` with `npm run catalog` |

## Data credits

3D city models, terrain and aerial photos: Project PLATEAU, Ministry of Land, Infrastructure, Transport and Tourism (CC BY 4.0). Maps, road data and aerial photos: [GSI tiles](https://maps.gsi.go.jp/development/ichiran.html), Geospatial Information Authority of Japan. The credits shown in the app are required and must stay visible.
