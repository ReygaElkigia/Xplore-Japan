/** One of the pictograms at the top of index.html, by its name. */
export function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.append(document.createElementNS("http://www.w3.org/2000/svg", "use"));
  setIcon(svg, name);
  return svg;
}
export const setIcon = (svg: Element, name: string) => svg.firstElementChild!.setAttribute("href", `#i-${name}`);
