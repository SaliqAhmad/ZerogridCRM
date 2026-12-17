export function mobileFormHeight(
  start: number,
  movement: number,
  viewport: number,
  collapsed: number,
) {
  return Math.max(collapsed, Math.min(viewport, start - movement));
}

export function snapMobileForm(height: number, viewport: number, collapsed: number) {
  return height >= (viewport + collapsed) / 2 ? viewport : collapsed;
}
