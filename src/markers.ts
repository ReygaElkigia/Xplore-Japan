import { Cartesian3, EllipsoidalOccluder, type Scene, SceneTransforms } from "cesium";
import type { Place } from "./places";

/** Clickable place names pinned to the globe. Names that would overlap become dots. */
export class Markers {
  private items: { place: Place; position: Cartesian3; el: HTMLButtonElement; width: number }[] = [];

  constructor(
    private readonly scene: Scene,
    private readonly root: HTMLElement,
    private readonly onPick: (place: Place) => void,
  ) {}

  show(places: Place[]): void {
    this.items = places.map((place) => {
      const el = document.createElement("button");
      el.type = "button";
      el.setAttribute("aria-label", `Walk in ${place.name}`);
      el.onclick = () => this.onPick(place);
      const label = document.createElement("span");
      label.textContent = place.name;
      el.append(label);
      return { place, position: Cartesian3.fromDegrees(place.lon, place.lat, 50), el, width: 0 };
    });
    this.root.replaceChildren(...this.items.map((i) => i.el));
    for (const item of this.items) item.width = item.el.offsetWidth;
  }

  update(): void {
    const occluder = new EllipsoidalOccluder(this.scene.globe.ellipsoid, this.scene.camera.positionWC);
    const taken: [number, number, number][] = [];
    for (const { position, el, width } of this.items) {
      const p = occluder.isPointVisible(position) ? SceneTransforms.worldToWindowCoordinates(this.scene, position) : undefined;
      el.hidden = !p;
      if (!p) continue;
      const left = p.x - 16;
      const top = p.y - 16;
      const clash = taken.some(([x, y, w]) => left < x + w && x < left + width && Math.abs(y - top) < 26);
      el.classList.toggle("dot", clash);
      taken.push([left, top, clash ? 24 : width]);
      el.style.transform = `translate(${left}px, ${top}px)`;
    }
  }
}
