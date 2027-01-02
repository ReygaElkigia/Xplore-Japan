import { AutomaticUniforms, Cartesian3, Cartesian4, ShaderSource, type Texture, WebGLConstants } from "cesium";

/**
 * How far beyond a white wall the picture reaches that everything is drawn into. It holds numbers from 0 to 1, but the
 * sun on glass and the lamps at night are far brighter than that. So light is kept this many times weaker, see `store`.
 */
export const ROOM = 5;

/**
 * Values that all shaders read: the light of the hour, the weather, and where the player is.
 * Cesium hands its own values (czm_...) to every shader that mentions them. Ours go the same
 * way, under the names in `NAMES`, so no model or tile has to be told that it started to rain.
 */
export const shared = {
  /** Light of the sun, or of the moon at night. The way to it is czm_lightDirectionEC. */
  sun: new Cartesian3(1.42, 1.28, 1.05),
  /** Light on something that looks up, and on something that looks down. */
  sky: new Cartesian3(0.6, 0.67, 0.78),
  bounce: new Cartesian3(0.4, 0.38, 0.35),
  /** Colours of the sky itself: overhead, over the roofs, and around a low sun. */
  zenith: new Cartesian3(0.16, 0.34, 0.68),
  horizon: new Cartesian3(0.5, 0.62, 0.77),
  glow: new Cartesian3(),
  /** What light is multiplied by before it is kept: how long the camera exposes, over `ROOM`. */
  store: 1 / ROOM,
  /** The share of the page's pixels that is drawn, along its sides. Signs are read that much finer, see screen.ts. */
  fine: 1,
  /** The way to the moon in world coordinates, and how bright it is. */
  moon: new Cartesian4(0, 0, 1, 0),
  /** 0 by day, 1 when all lamps are on. */
  night: 0,
  stars: 0,
  /** Share of the lamps that are on at this hour: in homes, in offices, and shops that are open. */
  homes: 0,
  offices: 0,
  shops: 1,
  /** Hour of the day in Japan, 0 to 24. */
  hour: 9,
  /** Seconds, for things that move. */
  time: 0,
  /** How wet the ground is, how much snow lies on it, 0 to 1. */
  wet: 0,
  snow: 0,
  /** Metres above the arrival where old snow starts to lie, and 1 / the metres until it covers everything. */
  snowline: new Cartesian3(9999, 0.001, 0),
  /** Rain and snow in the air, clouds and fog, 0 to 1. */
  rain: 0,
  flakes: 0,
  cloud: 0.35,
  fog: 0,
  /** Black clouds, 0 to 1. */
  storm: 0,
  wind: 0.2,
  /** Trees that lose their leaves: how many they have, how yellow and red those are, and how much blossom there is. */
  season: new Cartesian3(1, 0, 0),
  /** How many flowers bushes have: camellias in winter, azaleas in spring, hydrangeas when the rains come. */
  flowers: new Cartesian3(),
  /** How cold people find it, from 0 in summer to 1. */
  cold: 0,
  /** Colour of the small lamps on the trees of some avenues, and black when they are off. See climate.ts. */
  lights: new Cartesian3(),
  /** Drops of rain on the lens, 0 to 1, and how old the breath is that one sees in the cold, 0 for none. */
  lens: 0,
  breath: 0,
  /** Lightning, for a moment. */
  flash: 0,
  /** The way to where it strikes, in radians from east to the left. */
  bolt: 0,
  /** East, north and up as the camera sees them. */
  east: new Cartesian3(1, 0, 0),
  north: new Cartesian3(0, 1, 0),
  up: new Cartesian3(0, 0, 1),
  /** Metres that the camera is east, north and above the street where the player arrived. */
  player: new Cartesian3(),
  /** Heights of the ground around, the metres east and north where that picture starts, and 1 / those from one height to the next. */
  ground: undefined as Texture | undefined,
  groundAt: new Cartesian4(0, 0, 1, 1),
  /** Where a roof is over the streets around, where that picture starts, 1 / its size and the height at which it begins; and 1 while the player is below one. See roofs.ts. */
  roofs: undefined as Texture | undefined,
  roofsAt: new Cartesian4(0, 0, 1, -1e4),
  roofed: 0,
  /** Signs, plates and leaves; what large screens show; posters; shops from the inside; fronts of buildings; drinks machines; and plain noise. See pictures.ts. */
  signs: undefined as Texture | undefined,
  screens: undefined as Texture | undefined,
  art: undefined as Texture | undefined,
  inside: undefined as Texture | undefined,
  fronts: undefined as Texture | undefined,
  counter: undefined as Texture | undefined,
  grain: undefined as Texture | undefined,
  /** Lamplight on the streets around, seen from above; where it starts and 1 / its size. */
  lamps: undefined as Texture | undefined,
  lampsAt: new Cartesian3(),
  /** Beams of cars, their red lamps, and the shade below things that move, seen from above. See beams.ts. */
  beams: undefined as Texture | undefined,
  beamsAt: new Cartesian3(),
  /** Everything that moves, as the sun sees it. See shadow-maps.ts. */
  moving: undefined as Texture | undefined,
  /** Where all cars and people are and what they do, as numbers. See movers.ts. */
  cars: undefined as Texture | undefined,
  people: undefined as Texture | undefined,
  /** What is painted on them, and which parts of that are glass or give light. See sheet.ts. */
  carSkin: undefined as Texture | undefined,
  carMarks: undefined as Texture | undefined,
  peopleSkin: undefined as Texture | undefined,
  /** What the phone in the hand shows. */
  screen: undefined as Texture | undefined,
  /** The way in which the player's torch shines, as the camera sees it, and how bright it is. */
  torch: new Cartesian4(0, 0, -1, 0),
};
export type Shared = typeof shared;

type Kind = "FLOAT" | "FLOAT_VEC3" | "FLOAT_VEC4" | "SAMPLER_2D";
/** Pictures that hold exact numbers, which phones would round otherwise. The one with shadows can only be compared with. */
const EXACT: { [name in keyof Shared]?: string } = { moving: "highp sampler2DShadow", cars: "highp sampler2D", people: "highp sampler2D" };
const NAMES: Record<keyof Shared, Kind> = {
  sun: "FLOAT_VEC3",
  sky: "FLOAT_VEC3",
  bounce: "FLOAT_VEC3",
  zenith: "FLOAT_VEC3",
  horizon: "FLOAT_VEC3",
  glow: "FLOAT_VEC3",
  store: "FLOAT",
  fine: "FLOAT",
  moon: "FLOAT_VEC4",
  night: "FLOAT",
  stars: "FLOAT",
  homes: "FLOAT",
  offices: "FLOAT",
  shops: "FLOAT",
  hour: "FLOAT",
  time: "FLOAT",
  wet: "FLOAT",
  snow: "FLOAT",
  snowline: "FLOAT_VEC3",
  rain: "FLOAT",
  flakes: "FLOAT",
  cloud: "FLOAT",
  fog: "FLOAT",
  storm: "FLOAT",
  wind: "FLOAT",
  season: "FLOAT_VEC3",
  flowers: "FLOAT_VEC3",
  cold: "FLOAT",
  lights: "FLOAT_VEC3",
  lens: "FLOAT",
  breath: "FLOAT",
  flash: "FLOAT",
  bolt: "FLOAT",
  east: "FLOAT_VEC3",
  north: "FLOAT_VEC3",
  up: "FLOAT_VEC3",
  player: "FLOAT_VEC3",
  ground: "SAMPLER_2D",
  groundAt: "FLOAT_VEC4",
  roofs: "SAMPLER_2D",
  roofsAt: "FLOAT_VEC4",
  roofed: "FLOAT",
  signs: "SAMPLER_2D",
  screens: "SAMPLER_2D",
  art: "SAMPLER_2D",
  inside: "SAMPLER_2D",
  fronts: "SAMPLER_2D",
  counter: "SAMPLER_2D",
  grain: "SAMPLER_2D",
  lamps: "SAMPLER_2D",
  lampsAt: "FLOAT_VEC3",
  beams: "SAMPLER_2D",
  beamsAt: "FLOAT_VEC3",
  moving: "SAMPLER_2D",
  cars: "SAMPLER_2D",
  people: "SAMPLER_2D",
  carSkin: "SAMPLER_2D",
  carMarks: "SAMPLER_2D",
  peopleSkin: "SAMPLER_2D",
  screen: "SAMPLER_2D",
  torch: "FLOAT_VEC4",
};

/** A list of numbers in fours, such as where all the cars are. */
export function shareList(name: string, values: Cartesian4[]): void {
  add(`czm_x${name}`, "FLOAT_VEC4", () => values, values.length);
}

/** Makes `shared.sun` known to the shaders as `czm_xSun`, and so on. Needed before the first shader. */
export function shareValues(): void {
  for (const [name, kind] of Object.entries(NAMES) as [keyof Shared, Kind][])
    add(`czm_x${name[0].toUpperCase()}${name.slice(1)}`, kind, (state) => shared[name] ?? state.frameState.context.defaultTexture, 1, EXACT[name]);
}

function add(name: string, kind: Kind, getValue: (state: { frameState: { context: { defaultTexture: Texture } } }) => unknown, size = 1, exact?: string): void {
  const Automatic = AutomaticUniforms.czm_viewport.constructor;
  const uniform = new Automatic({ size, datatype: WebGLConstants[kind], getValue });
  AutomaticUniforms[name] = uniform;
  const text = uniform.getDeclaration(name);
  ShaderSource._czmBuiltinsAndUniforms[name] = exact ? text.replace("sampler2D", exact) : text;
}
