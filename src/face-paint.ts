import { CHIN, drawSkin, EYE, type Features, LEANS, lids, LOW, SIDE, type Skin, TOP } from "./face";
import type { FaceReply, FaceRequest } from "./face.worker";
import type { Pen, Point } from "./pen";
import type { Piece } from "./sheet";

/** Pixels for each centimetre compared to clothes. */
const FINE = 3.5;

const all: { features: Features; seed: number }[] = [];
let drawn: Promise<Skin>[] | undefined;
/** Draws the skin of everybody away from the thread that draws the world, since that takes a second or two. */
function drawAll(fine: number): Promise<Skin>[] {
  const worker = new Worker(new URL("./face.worker.ts", import.meta.url), { type: "module" });
  const done: ((skin: Skin) => void)[] = [];
  const skins = all.map((_, i) => new Promise<Skin>((ready) => (done[i] = ready)));
  worker.onmessage = ({ data: { i, skin } }: MessageEvent<FaceReply>) => done[i](skin);
  // Without it, the thread of the world has to do it.
  worker.onerror = () => all.forEach(({ features, seed }, i) => done[i](drawSkin(features, seed, fine)));
  worker.postMessage({ faces: all, fine } satisfies FaceRequest);
  void Promise.all(skins).then(() => worker.terminate());
  return skins;
}

/** Single hairs of the eyebrows, and lashes. */
function paintHairs(p: Pen, f: Features): void {
  const y = (v: number) => CHIN + v;
  const color = f.age > 0.5 ? "92,86,82" : "24,17,14";
  p.over(() => {
    p.c.lineCap = "round";
    for (const s of [-1, 1]) {
      const many = Math.round(150 * f.brow * (f.age > 0.5 ? 0.7 : 1));
      for (let i = 0; i < many; i++) {
        const t = p.r() ** 0.85;
        const thick = (0.62 - 0.4 * t) * (0.55 + 0.45 * f.brow);
        const mid = 12.55 + 1.05 * Math.sin(Math.min(1, t * 1.25) * 1.75) * 0.75 - 0.45 * t * t;
        const [u, v] = [1.55 + 3.9 * t, mid + (p.r() - 0.5) * thick];
        // Upright beside the nose, and lying down further out.
        const lean = (1.15 - 1.5 * t) * (v > mid ? 0.45 : 1.1) + p.between(-0.15, 0.15);
        const long = p.between(0.45, 0.8) * (1 - 0.35 * t);
        const [dx, dy] = [Math.cos(lean) * long, Math.sin(lean) * long];
        p.line(`rgba(${color},${p.between(0.35, 0.8)})`, p.between(0.035, 0.075), [s * u, y(v - dy * 0.3)], [s * (u + dx * 0.55), y(v + dy * 0.4)], [s * (u + dx), y(v + dy * 0.6)]);
      }
      if (f.lashes > 0.4)
        for (let u = -0.7; u < EYE.half; u += 0.12) {
          const [, high] = lids(f, u);
          const at: Point = [s * (EYE.s + u), y(EYE.v + f.slant * u + high + 0.05)];
          p.line("rgba(10,7,6,0.85)", 0.05, at, [at[0] + s * (0.08 + 0.16 * (u + 0.7) / 2), at[1] + 0.2 + 0.05 * u]);
        }
    }
    p.c.lineCap = "butt";
  });
}

/** The picture of a face. To its right is another one that says how the skin leans. */
export function facePiece(features: Features, seed: number): Piece {
  const mine = all.push({ features, seed }) - 1;
  let skin: Skin;
  return {
    x: -SIDE, y: CHIN + LOW, w: 2 * SIDE + LEANS, h: TOP - LOW, fine: FINE,
    ready: async (scale) => void (skin = await (drawn ??= drawAll(scale))[mine]),
    paint: (p) => {
      const picture = (data: Uint8ClampedArray<ArrayBuffer>) => new ImageData(data, skin.wide, skin.tall);
      p.print(-SIDE, CHIN + LOW, 2 * SIDE, TOP - LOW, picture(skin.colors), picture(skin.marks));
      // Eyes are marked there, so that they can close.
      p.print(-SIDE + LEANS, CHIN + LOW, 2 * SIDE, TOP - LOW, picture(skin.leans), picture(skin.eyes));
      paintHairs(p, features);
    },
  };
}
