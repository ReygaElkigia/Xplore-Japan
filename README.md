# Xplore Japan

Walk through a 3D copy of Japan in the browser, seen through your own eyes. Press Play to start where you were last, or open the map to travel to a famous place or to any other spot in the country.

The buildings come from [Project PLATEAU](https://www.mlit.go.jp/plateau/), the Japanese government's open 3D city data. The streets come from the national map, and the trees in parks and gardens from aerial photos. Everything is streamed live around the player, so nothing has to be downloaded first and no API key is needed.

The clock follows Japan: it gets light and dark when it does there, lamps and shop signs go on in the evening, and the weather changes while you walk. Cars drive on the left and stop at red lights, and people walk along the pavements, wait at crossings and step aside for each other. Cherries bloom in spring, ginkgos turn yellow in autumn, and snow stays on the ground where winters are cold enough.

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
| Look | Move the mouse, or Q and E to turn | Drag |
| Map, for fast travel | M | Map button |
| Menu, which also stops the walk | Esc | Menu button |

The map can be used with the keyboard, too: the arrow keys move it, plus and minus zoom, and Enter picks the spot in the middle.

## Settings

"Auto" picks the graphics from the graphics chip, memory and kind of device, and lowers the detail when frames come too slowly. You can also choose Low to Ultra, or set the resolution, view distance, street objects, number of cars and people, shadows, shading in corners, reflections and smooth edges yourself. Frames per second can be left on Auto, limited to 30 or 60, or not limited.

To look around, the mouse is captured while you walk. If you would rather hold a button and drag, choose that under "Looking around", where you also set how fast the view turns.

The time of day can follow the clock in Japan, run fast, or stand still at an hour you pick. Weather and season change by themselves unless you choose them. Choices are remembered in the browser.

## Good to know

- Building shapes, streets and their widths are real. Windows, shops and signs are made up, and so are all surfaces: they are drawn by the app, not photographed.
- Road markings are the real ones around Shibuya Crossing, Senso-ji, Minato Mirai, Kabukicho, Akihabara and Ginza, where they were surveyed. Elsewhere they follow the usual rules.
- The time and the season are those in Japan. The weather is not: it follows how often it rains or snows there in each month.
- Wall colours come from real photos where the data has them. Everything else you see is drawn by the app.
- Famous sights are models made for this app: Senso-ji, the castles of Osaka, Himeji and Matsue, Tokyo Tower, Skytree, the TV towers of Nagoya and Sapporo, Tokyo Station, the dome in Hiroshima, and the screens, gates and giant signs of Shibuya, Dotonbori, Kabukicho, Akihabara, Ginza, Gion and Kamakura. Position and size are close to the real ones, the details are simplified.
- Signs and adverts use made-up names and drawings. The real ones are brands, logos and characters that belong to others.
- Many subway entrances, lifts and bus shelters stand at their real places: those that the city data has as small buildings, and those that were surveyed around Shibuya Crossing, Kabukicho, Senso-ji and Minato Mirai. Which way the stairs lead is mostly a guess. Where no real ones are known, entrances are placed by rule beside the crossings near a platform. You can look down the stairs, but not go down.
- Poles, wires, lamps, drains, vending machines and street trees are placed by rules along the real streets, not where the real ones stand. So are cars, people and traffic lights. Trees away from the streets stand where the aerial photos show them.
- Water lies where the map has it. Its walls, walks and railings, and the bridges over it, are made by rules from the map and the shape of the ground. Well-known ones, such as Azuma Bridge or the wooden bridges of the castles, are of their real kind, but not copies.
- From November on, small lamps light up the trees of ten avenues that are known for it, such as Jozenji Avenue in Sendai. Their dates are about those of the last years.
- The 5th Station of Mount Fuji and its shops are built after the aerial photo, because the city data ends below the mountain.
- Some houses are on the map but missing in the city data. Those are built from their outlines, with a guess at their height.
- You can see about 240 metres on "Medium", so that it runs on laptops without a graphics card. Some landmarks have a longer view. Set this per place with `view` in `src/places.ts`.
- PLATEAU's streaming service is run as a trial, without a guarantee that it stays available.
- Most laptops with two graphics chips run browsers on the slower one. On Windows, set your browser to "High performance" under Settings > System > Display > Graphics for a sharper picture.

## Code

| File | What it does |
|---|---|
| `src/places.ts` | The places in the list. Add new ones here |
| `src/main.ts` | The way through the game: title, travel, walking, and the menu in between |
| `src/map.ts`, `src/panel.ts` | The map for fast travel, and its search, filters and list |
| `src/stage.ts` | Everything in 3D, put together around the player |
| `src/input.ts` | Keyboard, mouse and touch |
| `src/walker.ts`, `src/solid.ts` | Walking and gravity, and what stands in the way |
| `src/body.ts`, `src/body-shape.ts`, `src/body-shader.ts`, `src/body.worker.ts`, `src/gait.ts` | The player's own body, and how it walks |
| `src/streaming.ts` | Loads and unloads city data around the player |
| `src/map-data.ts`, `src/survey.ts` | Read the vector map and the surveyed road markings |
| `src/land.ts`, `src/land.worker.ts`, `src/relief.ts` | The shape of the ground, with the roads made level |
| `src/road-plan.ts`, `src/road-paint.ts` | Tar, kerbs, gutters, drains, paving and markings of the streets |
| `src/woods.ts`, `src/woods-plan.ts`, `src/plants.ts`, `src/avenue.ts` | Trees, bushes and hedges, how they grow, and the rows along the avenues |
| `src/crowns.ts` | Finds trees on aerial photos |
| `src/squares.ts` | The squares around the player in which streets and trees are made and shown |
| `src/ground.ts`, `src/ground.worker.ts` | Paint the rest of the ground: grass, water, squares and yards |
| `src/street.ts`, `src/street-plan.ts`, `src/street-things.ts`, `src/street-details.ts`, `src/street-sheet.ts` | Poles, wires, lamps, signs, machines, bicycles and shelters along the streets |
| `src/kiosks.ts` | Subway entrances and lifts, and where they and the bus shelters stand |
| `src/shaders.ts`, `src/facade.ts`, `src/fronts.ts`, `src/interiors.ts`, `src/signs.ts`, `src/pictures.ts` | Walls, windows, shops with rooms behind the glass, roofs and shop signs |
| `src/uses.ts` | What the city data says a building is used for, and which ones belong to a castle |
| `src/houses.ts` | Houses that are on the map but missing in the city data |
| `src/waters.ts`, `src/quays.ts` | Rivers, moats and ponds, and the walls, walks and railings along them |
| `src/decks.ts`, `src/spans.ts`, `src/bridges.ts` | Where bridges start and end, how they are built, and which bridges of the city data they replace |
| `src/shore-plan.ts`, `src/riverside.ts` | Put all that together around the player |
| `src/daylight.ts`, `src/climate.ts`, `src/weather.ts`, `src/atmosphere.ts` | The clock and the light in Japan, the seasons of a place, the weather, sky, clouds, rain, snow and mist |
| `src/look.ts` | What a camera does with all that light: glare, dark corners, reflections, film |
| `src/lamps.ts`, `src/ground-light.ts`, `src/beams.ts` | Light of lamps on the streets, and of cars |
| `src/life.ts`, `src/net.ts`, `src/lanes.ts`, `src/walkways.ts`, `src/signals.ts` | Cars and people around the player, the lanes and walks they use, and the traffic lights |
| `src/walls.ts`, `src/footprints.ts` | Where the walls of the city stand, so that streets, cars and people keep clear of them |
| `src/traffic.ts`, `src/fleet.ts`, `src/cars.ts`, `src/car-paint.ts`, `src/car-shader.ts` | How cars drive, and how they look |
| `src/strollers.ts`, `src/crowd.ts`, `src/people.ts`, `src/people-sheet.ts`, `src/people-shader.ts` | How people walk, how they move, and how they look |
| `src/face.ts`, `src/face-paint.ts`, `src/face.worker.ts` | Their faces |
| `src/landmarks.ts` | Puts our own models in place of the plain blocks in the city data |
| `src/sensoji.ts`, `src/castle.ts`, `src/tower.ts`, `src/brick.ts`, `src/station.ts`, `src/attractions.ts` | Those models, and where they stand |
| `src/temple.ts`, `src/temple-paint.ts`, `src/billboards.ts`, `src/model-paint.ts` | Their shapes, patterns, lettering and screens |
| `src/mesh.ts`, `src/shell.ts`, `src/movers.ts`, `src/parts.ts`, `src/sheet.ts`, `src/pen.ts` | Tools to build models, draw parts of them and paint pictures |
| `src/shapes.ts`, `src/triangles.ts`, `src/random.ts` | Geometry: lines and areas on the map, and the triangles of a model. Random numbers that are the same every time |
| `src/shared.ts`, `src/shader-queue.ts`, `src/draw-order.ts` | Values for all shaders, and what is prepared and drawn when |
| `src/settings.ts`, `src/quality.ts` | The settings window, the guess at what suits the device, and "Auto" |
| `src/textures.ts`, `src/photo.worker.ts`, `src/unpacking.ts` | Take wall colours from photos, and spare the page needless work while city data loads |
| `src/world.ts` | The scene, its terrain and imagery |
| `scripts/build-catalog.mjs` | Rebuilds `public/data/tilesets.json` with `npm run catalog` |
| `scripts/build-survey.mjs` | Rebuilds `public/data/markings` and `public/data/things.json` from the surveyed streets |
| `scripts/find-kiosks.mjs` | Rebuilds `public/data/kiosks.json`: which small buildings of the city data are subway entrances, lifts or bus shelters |
| `scripts/plateau.mjs` | What these three need to read the city data |
| `scripts/measure-widths.js` | Measures the space between houses for `public/data/widths.json`, and finds missing houses for `public/data/missing.json` |

## Data credits

3D city models, terrain and aerial photos: Project PLATEAU, Ministry of Land, Infrastructure, Transport and Tourism (CC BY 4.0). Maps, road data and aerial photos: [GSI tiles](https://maps.gsi.go.jp/development/ichiran.html), Geospatial Information Authority of Japan. The credits shown in the app are required and must stay visible.
