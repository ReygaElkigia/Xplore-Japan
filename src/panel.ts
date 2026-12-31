import { CATEGORIES, type Place, PLACES, SEASONS } from "./places";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** The search box, filters and result list. Reports the matches and choices. */
export function setupPanel(onFilter: (matches: Place[]) => void, onPick: (place: Place) => void): void {
  const search = $<HTMLInputElement>("search");
  const selects = {
    city: $<HTMLSelectElement>("city"),
    category: $<HTMLSelectElement>("category"),
    season: $<HTMLSelectElement>("season"),
  };
  const fill = (el: HTMLSelectElement, label: string, values: readonly string[]) =>
    el.append(new Option(label, ""), ...values.map((v) => new Option(v, v)));
  fill(selects.city, "All", [...new Set(PLACES.map((p) => p.city))].sort());
  fill(selects.category, "All", CATEGORIES);
  fill(selects.season, "Any", SEASONS);

  const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f-]/g, "");

  const render = () => {
    const words = normalize(search.value).split(/\s+/).filter(Boolean);
    const matches = PLACES.filter((p) => {
      const text = normalize(`${p.name} ${p.ja} ${p.city} ${p.category} ${p.about}`);
      return (
        words.every((w) => text.includes(w)) &&
        (!selects.city.value || p.city === selects.city.value) &&
        (!selects.category.value || p.category === selects.category.value) &&
        (!selects.season.value || p.seasons.some((s) => s === selects.season.value))
      );
    });
    $("list").replaceChildren(
      ...matches.map((p) => {
        const name = Object.assign(document.createElement("strong"), { textContent: p.name });
        const ja = Object.assign(document.createElement("span"), { textContent: p.ja, lang: "ja" });
        const meta = Object.assign(document.createElement("small"), {
          textContent: `${p.city}, ${p.category.toLowerCase()}`,
        });
        const picture = Object.assign(new Image(120, 68), { loading: "lazy", alt: "", src: `./places/${p.id}-small.webp` });
        const text = document.createElement("div");
        text.append(name, ja, meta);
        const button = Object.assign(document.createElement("button"), { type: "button", onclick: () => onPick(p) });
        button.append(picture, text);
        const li = document.createElement("li");
        li.append(button);
        return li;
      }),
    );
    $("list").scrollTop = 0;
    $("list").hidden = matches.length === 0;
    $("empty").hidden = matches.length > 0;
    $("count").hidden = matches.length === 0;
    $("count").textContent = `${matches.length} ${matches.length === 1 ? "place" : "places"}`;
    onFilter(matches);
  };

  search.addEventListener("input", render);
  for (const el of Object.values(selects)) el.addEventListener("change", render);
  $("clear").addEventListener("click", () => {
    search.value = "";
    for (const el of Object.values(selects)) el.value = "";
    render();
    search.focus();
  });
  render();
}
