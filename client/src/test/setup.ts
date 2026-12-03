import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// Role queries over antd's large DOM are slow in jsdom; the 1s default makes findBy* flaky.
configure({ asyncUtilTimeout: 5000 });

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

// jsdom doesn't implement pseudo-element styles and logs "Not implemented" whenever antd or axe
// ask for them. Ignore the pseudo-element argument so real errors stay visible in test output.
const originalGetComputedStyle = window.getComputedStyle.bind(window);
window.getComputedStyle = ((element: Element) =>
  originalGetComputedStyle(element)) as typeof window.getComputedStyle;

// axe probes <canvas> (icon-font detection); jsdom has no canvas implementation and logs an error.
HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];
