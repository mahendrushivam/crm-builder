import axe from 'axe-core';
import { expect } from 'vitest';

/**
 * Runs axe-core against a rendered container and fails on serious/critical violations.
 * jsdom has no layout engine, so colour contrast can't be computed here; it is checked in a
 * real browser instead (docs/roadmap/README.md, M1 status).
 */
export async function expectNoA11yViolations(container: Element) {
  const results = await axe.run(container, {
    // jsdom can't host axe inside iframes (e.g. the document preview); their content is the
    // uploaded file, not our UI.
    iframes: false,
    rules: {
      'color-contrast': { enabled: false },
      // Page-level rules don't apply to a component rendered in isolation.
      region: { enabled: false },
      'landmark-one-main': { enabled: false },
      'page-has-heading-one': { enabled: false },
    },
  });
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  const report = serious.map(
    (v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.html).join('\n  ')}`,
  );
  expect(report, report.join('\n\n')).toEqual([]);
}
