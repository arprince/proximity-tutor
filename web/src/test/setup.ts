// jsdom has no layout, so the few browser features the page or Radix touches are stubbed here.

import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";

vi.stubGlobal(
  "matchMedia",
  // Reduced motion: count-ups jump straight to their value, so tests needn't wait for them.
  (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => {}, removeEventListener: () => {} }),
);

// React only listens for `animationend` where this exists. It reads it once, on load.
vi.stubGlobal("AnimationEvent", Event);

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  },
);

Element.prototype.scrollIntoView = () => {};
Element.prototype.hasPointerCapture = () => false;
Element.prototype.releasePointerCapture = () => {};

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});
