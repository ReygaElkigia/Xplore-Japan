import { drawSkin, type Features, type Skin } from "./face";

/** Works out what the skin of faces looks like, one after the other. */
export interface FaceRequest {
  faces: { features: Features; seed: number }[];
  fine: number;
}
export interface FaceReply {
  i: number;
  skin: Skin;
}
onmessage = ({ data: { faces, fine } }: MessageEvent<FaceRequest>) =>
  faces.forEach(({ features, seed }, i) => {
    const skin = drawSkin(features, seed, fine);
    const { colors, marks, leans, eyes } = skin;
    postMessage({ i, skin } satisfies FaceReply, { transfer: [colors.buffer, marks.buffer, leans.buffer, eyes.buffer] });
  });
