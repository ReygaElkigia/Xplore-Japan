import { LINE, numberOf, type Region, type Stop } from "./line";
import { CATEGORIES, type Place, PLACES, SEASONS } from "./places";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]>, ...inside: (Node | string)[]) => {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...inside);
  return made;
};

/** One row of the list: a stretch of the line, or a stop on it. */
const row = ({ color }: Region, ...inside: (Node | string)[]) => {
  const li = el("li", {}, ...inside);
  li.style.setProperty("--stop", color);
  return li;
};

/** The search box, filters and result list. Reports the matches and choices. Gives back what marks the chosen place in the list. */
export function setupPanel(onFilter: (matches: Place[]) => void, onPick: (place: Place) => void): (place?: Place) => void {
  const search = $<HTMLInputElement>("search");
  const selects = {
    city: $<HTMLSelectElement>("city"),
    category: $<HTMLSelectElement>("category"),
    season: $<HTMLSelectElement>("season"),
  };
  const fill = (select: HTMLSelectElement, label: string, values: readonly string[]) =>
    select.append(new Option(label, ""), ...values.map((v) => new Option(v, v)));
  fill(selects.city, "All", [...new Set(PLACES.map((p) => p.city))].sort());
  fill(selects.category, "All", CATEGORIES);
  fill(selects.season, "Any", SEASONS);

  const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f-]/g, "");

  /** The button of each place, for as long as it is in the list. */
  const buttons = new Map<Place, HTMLButtonElement>();
  let marked: Place | undefined;
  const stopRow = (stop: Stop) => {
    const { place, region } = stop;
    const button = el(
      "button",
      { type: "button", onclick: () => onPick(place), ariaPressed: String(place === marked) },
      el("b", { textContent: numberOf(stop) }),
      Object.assign(new Image(120, 68), { loading: "lazy", alt: "", src: `./places/${place.id}-small.webp` }),
      el("div", {}, el("strong", { textContent: place.name }), el("span", { textContent: place.ja, lang: "ja" }), el("small", { textContent: `${place.city}, ${place.category.toLowerCase()}` })),
    );
    buttons.set(place, button);
    return row(region, button);
  };

  const render = () => {
    const words = normalize(search.value).split(/\s+/).filter(Boolean);
    const matches = LINE.filter(({ place, region }) => {
      const text = normalize(`${place.name} ${place.ja} ${place.city} ${region.name} ${place.category} ${place.about}`);
      return (
        words.every((w) => text.includes(w)) &&
        (!selects.city.value || place.city === selects.city.value) &&
        (!selects.category.value || place.category === selects.category.value) &&
        (!selects.season.value || place.seasons.some((s) => s === selects.season.value))
      );
    });
    buttons.clear();
    $("list").replaceChildren(
      ...matches.flatMap((stop, i) => {
        const { region } = stop;
        if (matches[i - 1]?.region === region) return [stopRow(stop)];
        const head = row(region, `${region.name} `, el("span", { lang: "ja", ariaHidden: "true", textContent: region.ja }));
        head.className = "region";
        return [head, stopRow(stop)];
      }),
    );
    $("list").scrollTop = 0;
    $("list").hidden = matches.length === 0;
    $("empty").hidden = matches.length > 0;
    $("count").hidden = matches.length === 0;
    $("count").textContent = `${matches.length} ${matches.length === 1 ? "stop" : "stops"}`;
    onFilter(matches.map(({ place }) => place));
  };

  search.addEventListener("input", render);
  for (const select of Object.values(selects)) select.addEventListener("change", render);
  $("clear").addEventListener("click", () => {
    search.value = "";
    for (const select of Object.values(selects)) select.value = "";
    render();
    search.focus();
  });
  render();
  return (place) => {
    marked = place;
    for (const [one, button] of buttons) button.ariaPressed = String(one === place);
    if (place) buttons.get(place)?.scrollIntoView({ block: "nearest" });
  };
}
