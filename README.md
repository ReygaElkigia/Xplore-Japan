# Xplore Japan

Walk through a 3D copy of Japan in the browser, seen through your own eyes. Press Start walking to begin where you were last, pick another stop with the arrows on the station sign, or open the map to travel to any spot in the country. A small map in the corner shows the streets around you while you walk.

The buildings come from [Project PLATEAU](https://www.mlit.go.jp/plateau/), the Japanese government's open 3D city data. The streets come from the national map, and the trees in parks and gardens from aerial photos. Everything is streamed live around the player, so nothing has to be downloaded first and no API key is needed.

The clock follows Japan: it gets light and dark when it does there, lamps and shop signs go on in the evening, most shops take in their goods and pull down their shutters at night, and the weather changes while you walk. Cars drive on the left and stop at red lights, and people walk along the pavements, wait at crossings and step aside for each other. Cherries bloom in spring, ginkgos turn yellow in autumn, and snow stays on the ground where winters are cold enough.

All famous places are stops of one long railway line from Hokkaido to Okinawa, and the menus look like its stations: a name board for each place, a route map, and a ticket for the trip. The line is made up.

Most of what you hear was recorded on the streets of Japan: crowds, food stalls, roads, trains, birds and a temple bell. Sounds come from where things are, and change with the place, the hour, the weather and the season.

You carry a backpack with a clear umbrella, a camera, a torch, and a phone that shows the streets around you. Buy drinks from the machines and snacks from the shops, collect the stamp of each famous place, draw a fortune slip at a temple, sit down on a bench, or greet people and see what they answer.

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
| Look | Move the mouse, or Q and E to turn | Swipe |
| Backpack | B, or 1 to 4 for the umbrella, camera, torch and phone | Backpack button |
| Use what you hold, or put it away | Click, or X | Buttons at the lower right |
| Zoom with the camera | Mouse wheel | Two fingers |
| Use what is near: machines, shops, bins, benches, stamps and people | F | Button above the stick |
| Map, for fast travel | M | Map button |
| Menu, which also stops the walk | Esc | Menu button |
| Full screen | Its sign in both menus | The same |

The map can be used with the keyboard, too: the arrow keys move it, plus and minus zoom, and Enter picks the spot in the middle.

## Settings

"Auto" picks the graphics from the graphics chip, memory and kind of device, and lowers the detail when frames come too slowly: first the resolution, then the shadows, and on a slow device also how far you can see and how many people there are. You can also choose Low to Ultra, or set the resolution, view distance, street objects, number of cars and people, shadows, shading in corners, reflections and smooth edges yourself. Frames per second can be left on Auto, limited to 30 or 60, or not limited. With the graphics on Auto, "Max" makes the picture a little less sharp where a fast screen gets more frames from that.

To look around, the mouse is captured while you walk. If you would rather hold a button and drag, choose that under "Looking around", where you also set how fast the view turns.

On phones, a walk fills the screen and turns sideways. On computers it does when you ask for it with the sign in the menus, or under "Graphics". Chrome and Edge then still open the menu with Esc, and leave the full screen when you hold that key. Elsewhere, Esc does both at once. Browsers on the iPhone do not let a website fill the screen, so there the sign explains how to put the game on the home screen, from where it opens without the bars of the browser.

The time of day can follow the clock in Japan, run fast, or stand still at an hour you pick. Weather and season change by themselves unless you choose them. There is a volume for everything, and one each for the streets and the weather, for voices, and for steps and things. Choices are remembered in the browser, and so are your photos, your stamps and what is in your backpack.

## Good to know

- Building shapes, streets and their widths are real. Windows and shops are made up, and so are all surfaces: they are drawn by the app, not photographed.
- Road markings are the real ones around Shibuya Crossing, Senso-ji, Minato Mirai, Kabukicho, Akihabara and Ginza, where they were surveyed. Elsewhere they follow the usual rules.
- The time and the season are those in Japan. The weather is not: it follows how often it rains or snows there in each month.
- Wall colours come from real photos where the data has them.
- Famous sights are models made for this app: Senso-ji, the castles of Osaka, Himeji and Matsue, Tokyo Tower, Skytree, the TV towers of Nagoya and Sapporo, Tokyo Station, the dome in Hiroshima, and the screens, gates and giant signs of Shibuya, Dotonbori, Kabukicho, Akihabara, Ginza, Gion and Kamakura. Position and size are close to the real ones, the details are simplified.
- Posters, shop signs and video screens show photographs of Japan and its food, and posters and prints of its past. Everybody may use these: they are in the public domain or under CC0, and [src/art/README.md](src/art/README.md) lists each of them. The shops, prices, films and concerts on them are made up, and so are the names of drinks and snacks. The adverts, logos and characters of today belong to others, and may not be copied.
- The map and the 3D city were measured in different years, so some houses of the city stand in a street of the map. There the street gets narrower, leads through the house, or ends at a few posts.
- In the city data, the roofs over shopping streets, platforms and petrol stations are solid blocks. The app opens them and puts them on posts. Footbridges are plain shapes in there, which get steps, handrails and paint.
- The official terrain is too coarse for the yards of a town. The app makes them about as high as the street in front, so that no shop stands in the ground or over it. It also fills the pits where somebody was building when the land was measured. Houses on a slope that would still be buried get higher walls.
- The decks in front of Sendai Station are left out, because their files are of up to 120 MB.
- Nearly all sounds are recordings that everybody may use, in the public domain or under CC0. [src/sounds/README.md](src/sounds/README.md) lists each of them. The app itself works out the wind, sparrows, the cicadas of high summer, and signals. There is no music, and no melody of a station, a shop or an advert.
- The stamps are drawn by the app, not copies of the real ones. Neither are the fortune slips, which only follow the usual form.
- Many subway entrances, lifts and bus shelters stand at their real places: those that the city data has as small buildings, and those that were surveyed around Shibuya Crossing, Kabukicho, Senso-ji and Minato Mirai. Which way the stairs lead is mostly a guess. Where no real ones are known, entrances are placed by rule beside the crossings near a platform. You can look down the stairs, but not go down.
- Poles, wires, lamps, drains, vending machines and street trees are placed by rules along the real streets, not where the real ones stand. So are cars, people and traffic lights. Trees away from the streets stand where the aerial photos show them.
- Water lies where the map has it, and streets beside it are no wider than the land. Its walls, walks and railings, and the bridges over it, are made by rules from the map and the shape of the ground. Well-known ones, such as Azuma Bridge or the wooden bridges of the castles, are of their real kind, but not copies.
- From November on, small lamps light up the trees of ten avenues that are known for it, such as Jozenji Avenue in Sendai. Their dates are about those of the last years.
- The 5th Station of Mount Fuji and its shops are built after the aerial photo, because the city data ends below the mountain.
- Some houses are on the map but missing in the city data. Those are built from their outlines, with a guess at their height.
- You can see about 240 metres on "Medium", so that it runs on laptops without a graphics card. Some landmarks have a longer view. Set this per place with `view` in `src/places.ts`.
- PLATEAU's streaming service is run as a trial, without a guarantee that it stays available.
- The main menu only comes once the place behind it is there. After fifteen seconds you need not wait any longer, and a browser that asks websites to save data gets the menu with a photo at once.
- The first visit takes longer than later ones, because the browser has to prepare the graphics for your device.
- When the connection drops, everything that is missing is asked for again for half a minute, and the ground, posters and screens for as long as it takes.
- To stay fast, the app only loads the city around you, only draws the houses that you can see, gives the ground no more points than its shape needs, and keeps the shadows of all that stands still for a while. Only what moves gets a new shadow in every frame. Below full resolution, the picture is stretched along its edges, so that signs and roofs stay sharp.
- Most laptops with two graphics chips run browsers on the slower one. On Windows, set your browser to "High performance" under Settings > System > Display > Graphics for a sharper picture.

## Code

| File | What it does |
|---|---|
| `src/places.ts` | The places in the list. Add new ones here |
| `src/main.ts` | The way through the game: title, travel, walking, and the menu in between |
| `index.html`, `src/style.css` | All signs, menus and windows, and the logo that turns while things load, also before the code is there |
| `src/progress.ts` | How far the next place has loaded |
| `src/full-screen.ts` | Fills the screen, and turns it sideways on phones |
| `public/app.webmanifest`, `public/icon-*.png` | What a phone needs to put the game on its home screen |
| `src/map.ts`, `src/panel.ts` | The map for fast travel, and its search, filters and list |
| `src/line.ts`, `src/board.ts`, `src/compass.ts`, `src/icons.ts` | The railway line that joins all places, its name boards, the compass at the top, and the pictograms |
| `src/stage.ts` | Everything in 3D, put together around the player |
| `src/input.ts` | Keyboard, mouse and touch |
| `src/walker.ts`, `src/solid.ts` | Walking and gravity, and what stands in the way |
| `src/body.ts`, `src/body-shape.ts`, `src/body-shader.ts`, `src/body.worker.ts`, `src/gait.ts` | The player's own body, and how it walks |
| `src/hands.ts`, `src/holding.ts`, `src/grip.ts`, `src/pose.ts` | What the player does with their hands, and how these hold something |
| `src/items.ts`, `src/held-shapes.ts`, `src/held-shader.ts`, `src/labels.ts` | What there is to carry, eat and drink, and how it looks |
| `src/bag.ts`, `src/bag-menu.ts`, `src/shop-menu.ts`, `src/cards.ts`, `src/portraits.ts` | The backpack, the shops, and the pictures of things in both |
| `src/phone.ts`, `src/viewfinder.ts`, `src/album.ts` | The map on the phone, the camera, and the photos |
| `src/nearby.ts`, `src/handles.ts`, `src/counter.ts` | What one can use on the street, and the fronts of the machines |
| `src/stamps.ts`, `src/stamp-stand.ts`, `src/fortunes.ts`, `src/greetings.ts` | The stamps and the stand they lie on, the fortune slips, and what people say |
| `src/sound.ts`, `src/sound-desk.ts` | All sounds: when one hears them, how loud, and from where |
| `src/recordings.ts`, `src/sounds/` | The recordings, and where they come from |
| `src/sound-makers.ts`, `src/sound.worker.ts` | Make the few sounds that are not recorded |
| `src/streaming.ts`, `src/tile-picker.ts` | Load and unload city data around the player, and choose what is needed |
| `src/patience.ts`, `src/patient-worker.ts` | Ask again for files that got lost on the way, or did not come because the connection dropped, and start workers anew when theirs did not |
| `src/map-data.ts`, `src/survey.ts` | Read the vector map and the surveyed road markings, and fit the streets between houses and shores |
| `src/land.ts`, `src/land.worker.ts`, `src/relief.ts`, `src/plots.ts` | The shape of the ground, with the roads made level, and the land at the houses about as high as the street |
| `src/ground-nodes.ts` | How high the street is in front of each house, for shaders and for what hangs on walls |
| `src/road-plan.ts`, `src/carpet.ts`, `src/road-paint.ts` | Tar, kerbs, gutters, drains, paving and markings of the streets |
| `src/doorsteps.ts` | Strips of pavement where the houses of the city stand right at a road, or in it |
| `src/woods.ts`, `src/woods-plan.ts`, `src/plants.ts`, `src/avenue.ts` | Trees, bushes and hedges, how they grow, and the rows along the avenues |
| `src/crowns.ts` | Finds trees on aerial photos |
| `src/squares.ts` | The squares around the player in which streets and trees are made and shown |
| `src/ground.ts`, `src/ground.worker.ts` | Paint the rest of the ground: grass, water, squares and yards |
| `src/street.ts`, `src/street-plan.ts`, `src/street-things.ts`, `src/street-details.ts`, `src/street-sheet.ts` | Poles, wires, lamps, signs, machines, bicycles and shelters along the streets |
| `src/kiosks.ts` | Subway entrances and lifts, and where they and the bus shelters stand |
| `src/shaders.ts`, `src/facade.ts`, `src/fronts.ts`, `src/interiors.ts`, `src/signs.ts`, `src/pictures.ts` | Walls, windows, shops with rooms behind the glass, roofs and shop signs |
| `src/art.ts`, `src/art/`, `src/typefaces.ts` | Posters, signs and screens, where their pictures come from, and the typefaces for all that the app writes itself |
| `src/bays.ts`, `src/frontage.ts` | Which shop or door is where on a wall, and what hangs there or stands in front |
| `src/wall-fit.ts`, `src/wall-fit.worker.ts`, `src/wall-fitter.ts` | Measure the walls of the city, so that shops, signs and windows fit between corners, roofs and the houses next door, and a shop goes on around a corner |
| `src/opening.worker.ts`, `src/carving.ts`, `src/canopies.ts`, `src/passages.ts`, `src/ways.ts`, `src/canopy-look.ts` | Open the roofs over shopping streets, and lead streets through the houses that stand on them |
| `src/roofs.ts` | Where a roof keeps out rain and snow |
| `src/uphill.ts` | Gives houses that the land would hide higher walls |
| `src/house-order.ts`, `src/houses-in-view.ts` | Draw only the houses that one can see |
| `src/uses.ts` | What the city data says a building is used for, and which ones belong to a castle |
| `src/houses.ts` | Houses that are on the map but missing in the city data |
| `src/waters.ts`, `src/quays.ts` | Rivers, moats and ponds, and the walls, walks and railings along them |
| `src/decks.ts`, `src/spans.ts`, `src/bridges.ts` | Where bridges over water start and end, how they are built, which bridges of the city data they replace, and where that data lacks a piece of one |
| `src/bridge-fit.ts`, `src/bridge-look.ts` | Build all other bridges of the city data anew, with steps, railings and paint |
| `src/shore-plan.ts`, `src/riverside.ts` | Put all that together around the player |
| `src/daylight.ts`, `src/climate.ts`, `src/weather.ts`, `src/atmosphere.ts` | The clock and the light in Japan, the seasons of a place, the weather, sky, clouds, rain, snow and mist |
| `src/look.ts`, `src/lens.ts` | What a camera does with all that light: glare, dark corners, reflections, film. Drops on the lens |
| `src/screen.ts` | Brings the picture onto the page, and makes it sharp again when it has fewer pixels |
| `src/shadow-maps.ts`, `src/shadow-shader.ts` | The shadows of the sun and the moon |
| `src/lamps.ts`, `src/ground-light.ts`, `src/beams.ts` | Light of lamps on the streets, and of cars |
| `src/life.ts`, `src/net.ts`, `src/lanes.ts`, `src/walkways.ts`, `src/signals.ts` | Cars and people around the player, the lanes and walks they use, and the traffic lights |
| `src/footprints.ts` | Where the walls of the city stand, so that streets, cars and people keep clear of them |
| `src/traffic.ts`, `src/fleet.ts`, `src/cars.ts`, `src/car-paint.ts`, `src/car-shader.ts` | How cars drive, and how they look |
| `src/strollers.ts`, `src/crowd.ts`, `src/people.ts`, `src/people-sheet.ts`, `src/people-shader.ts` | How people walk, how they move, and how they look |
| `src/face.ts`, `src/face-paint.ts`, `src/face.worker.ts` | Their faces |
| `src/landmarks.ts` | Puts our own models in place of the plain blocks in the city data |
| `src/sensoji.ts`, `src/castle.ts`, `src/tower.ts`, `src/brick.ts`, `src/station.ts`, `src/attractions.ts` | Those models, and where they stand |
| `src/temple.ts`, `src/temple-paint.ts`, `src/billboards.ts`, `src/model-paint.ts` | Their shapes, patterns, lettering and screens |
| `src/mesh.ts`, `src/shell.ts`, `src/movers.ts`, `src/parts.ts`, `src/sheet.ts`, `src/pen.ts` | Tools to build models, draw parts of them and paint pictures |
| `src/shapes.ts`, `src/triangles.ts`, `src/random.ts` | Geometry: lines and areas on the map, and the triangles of a model. Random numbers that are the same every time |
| `src/shared.ts`, `src/shader-queue.ts`, `src/swatches.ts`, `src/draw-order.ts` | Values for all shaders, and what is prepared and drawn when |
| `src/settings.ts`, `src/quality.ts` | The settings window, the guess at what suits the device, and "Auto" |
| `src/textures.ts`, `src/photo.worker.ts`, `src/unpacking.ts`, `src/plain-files.ts` | Take wall colours from photos, read the files of the city, and spare the page needless work while they load |
| `src/world.ts` | The scene, its terrain and imagery |
| `scripts/build-catalog.mjs` | Rebuilds `public/data/tilesets.json` with `npm run catalog` |
| `scripts/build-survey.mjs` | Rebuilds `public/data/markings` and `public/data/things.json` from the surveyed streets |
| `scripts/find-kiosks.mjs` | Rebuilds `public/data/kiosks.json`: which small buildings of the city data are subway entrances, lifts or bus shelters |
| `scripts/plateau.mjs` | What these three need to read the city data |
| `scripts/measure-widths.js` | Measures the space between houses for `public/data/widths.json`, and finds missing houses for `public/data/missing.json` |

## Data credits

3D city models, terrain and aerial photos: Project PLATEAU, Ministry of Land, Infrastructure, Transport and Tourism (CC BY 4.0). Maps, road data and aerial photos: [GSI tiles](https://maps.gsi.go.jp/development/ichiran.html), Geospatial Information Authority of Japan. The credits shown in the app are required and must stay visible. Sounds: see [src/sounds/README.md](src/sounds/README.md). Posters, signs and screens: see [src/art/README.md](src/art/README.md).
