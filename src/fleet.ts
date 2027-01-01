import type { Scene } from "cesium";
import { CAR_KINDS, buildCar, type CarKind, EXTRA_PIECES, FINE, layPictures, paintOf, picturesOf } from "./cars";
import { carShader, PER_CAR } from "./car-shader";
import { Movers } from "./movers";
import { randomFrom } from "./pen";
import { shared } from "./shared";
import { Sheet } from "./sheet";
import { Shell } from "./shell";
import type { Car } from "./traffic";

/** Of a hundred cars on Japanese city streets. */
const MIX: [keyof typeof CAR_KINDS & string, number][] = [["kei", 22], ["taxi", 14], ["hatch", 17], ["sedan", 15], ["van", 13], ["suv", 9], ["truck", 5], ["bus", 3], ["keiTruck", 2]];

const kinds = Object.entries(CAR_KINDS).map(([name, kind]) => ({ name, kind, pictures: picturesOf(kind) }));
const sheet = new Sheet([...kinds.flatMap(({ pictures }) => Object.values(pictures)), ...EXTRA_PIECES], FINE);
layPictures(sheet);

/** The cars that drive around the player, all in one model. */
export class Fleet {
  readonly kinds: CarKind[] = [];
  private readonly movers: Movers;
  private readonly before: { speed: number; dip: number; lean: number }[] = [];

  private constructor(scene: Scene, readonly count: number) {
    this.movers = new Movers(scene, "cars", count, PER_CAR, [25, Infinity, Infinity], [1, 2, 2, 2]);
  }

  static shader = () => carShader(sheet.height / sheet.width);
  private static painted?: Promise<void>;
  /** The paint of all cars, which is the same in every place. */
  static paint(scene: Scene, rest: () => Promise<unknown>): Promise<void> {
    return (Fleet.painted ??= sheet.paint(scene, rest).then(([skin, marks]) => void Object.assign(shared, { carSkin: skin, carMarks: marks })));
  }

  /** Paints and builds everything. `rest` lets the page draw in between. */
  static async make(scene: Scene, count: number, rest: () => Promise<unknown>, only?: string[]): Promise<Fleet> {
    await Fleet.paint(scene, rest);
    const fleet = new Fleet(scene, count);
    const random = randomFrom(4711);
    const shell = new Shell(0.2);
    // Each kind gets its share, and which car is which is left to chance.
    const total = MIX.reduce((sum, [, share]) => sum + share, 0);
    const names = MIX.flatMap(([name, share]) => Array.from({ length: Math.round((share / total) * count) }, () => name));
    while (names.length < count) names.push("kei");
    names.length = count;
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [names[i], names[j]] = [names[j], names[i]];
    }
    for (let slot = 0; slot < count; slot++) {
      const { kind, pictures } = kinds.find(({ name }) => name === (only?.[slot % only.length] ?? names[slot]))!;
      let pick = random() * kind.colors.reduce((sum, [share]) => sum + share, 0);
      const [, ...color] = kind.colors.find(([share]) => (pick -= share) < 0) ?? kind.colors[0];
      shell.slot = slot;
      buildCar(shell, sheet, kind, pictures, paintOf(color), Math.floor(random() * 1e6));
      fleet.kinds.push(kind);
      fleet.before.push({ speed: 0, dip: 0, lean: 0 });
      const { cabin } = kind;
      const at = slot * PER_CAR * 4;
      fleet.movers.values.set([cabin.seat - 0.42, cabin.dark ?? 0.8, 0, 0, cabin.front, cabin.back, cabin.half, cabin.roof, cabin.belt, cabin.seat, 0.02 + 0.96 * random(), cabin.kind ?? 0], at + 12);
      if (slot % 8 === 7) await rest();
    }
    await fleet.movers.build(shell, Fleet.shader(), fleet.kinds.map(({ metal }) => [1, Math.max(metal.front, -metal.back) + 1]));
    return fleet;
  }

  get ready(): boolean {
    return this.movers.ready;
  }
  set show(on: boolean) {
    this.movers.show = on;
  }
  destroy(): void {
    this.movers.destroy();
  }
  settle(lon: number, lat: number, height: number): void {
    this.movers.settle(lon, lat, height);
  }

  /** Shows the cars where they are now. `place` turns metres of the street net into those of the shaders. */
  update(dt: number, cars: Car[], place: (x: number, y: number, z: number) => [number, number, number], lit: number): void {
    const { movers, kinds, before } = this;
    const { values } = movers;
    movers.follow(shared.player);
    cars.forEach((car, slot) => {
      if (car.out) return movers.take(slot);
      const at = movers.put(slot, ...place(car.x, car.y, car.z), car.heading);
      const { wheel, base } = kinds[slot];
      const was = before[slot];
      // Springs: the nose goes down when it brakes, and the body leans out of a bend.
      const ease = Math.min(1, dt * 5);
      const faster = dt > 0 ? (car.speed - was.speed) / dt : 0;
      was.speed = car.speed;
      was.dip += (Math.max(-0.016, Math.min(0.026, -faster * 0.0065)) - was.dip) * ease;
      was.lean += (Math.max(-0.045, Math.min(0.045, ((car.speed ** 2 * Math.tan(car.steer)) / base) * 0.008)) - was.lean) * ease;
      values[at] = car.pitch;
      values[at + 1] = car.steer;
      values[at + 2] = (car.driven / wheel.r) % (2 * Math.PI);
      values[at + 3] = car.speed;
      values[at + 4] = (car.brakes ? 1 : 0) + (car.blinks > 0 ? 2 : 0) + (car.blinks < 0 ? 4 : 0) + (lit > 0.5 ? 8 : 0);
      values[at + 5] = was.dip;
      values[at + 6] = was.lean;
      values[at + 7] = car.share;
    });
    for (let slot = cars.length; slot < this.count; slot++) movers.take(slot);
    movers.send();
  }
}
