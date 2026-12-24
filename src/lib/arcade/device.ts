/**
 * A phone gets held, so it's played with the other hand. Tablets and laptops stand
 * by themselves, which leaves both hands free. Browser only.
 */
export const isPhone = () =>
  matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) < 600;
