import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FileTypeIcon } from '../FileTypeIcon';

describe('FileTypeIcon', () => {
  it.each([
    ['application/pdf', 'PDF'],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'DOC'],
    ['text/markdown', 'TXT'],
    ['application/octet-stream', 'FILE'],
  ])('labels %s as %s and hides it from assistive tech', (mimeType, label) => {
    const { container } = render(<FileTypeIcon mimeType={mimeType} />);
    const icon = container.firstElementChild!;
    expect(icon).toHaveAttribute('data-kind', label);
    expect(icon).toHaveAttribute('aria-hidden', 'true');
  });
});
