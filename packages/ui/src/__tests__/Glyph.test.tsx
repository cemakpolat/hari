import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { Glyph } from '../components/primitives/Glyph';
import { FormRenderer } from '../components/FormRenderer';
import { ThemeProvider } from '../ThemeContext';
import { darkTheme } from '../theme';

describe('Glyph', () => {
  it('replaces known symbols with icons and keeps the text', () => {
    const { container } = render(<Glyph>{'⚠️ Careful ▼'}</Glyph>);
    expect(container.querySelectorAll('svg')).toHaveLength(2);
    expect(container.textContent).toBe(' Careful ');
  });

  it('leaves unknown emoji as they are', () => {
    const { container } = render(<Glyph>🚀 Launch</Glyph>);
    expect(container.querySelector('svg')).toBeNull();
    expect(container.textContent).toBe('🚀 Launch');
  });
});

it('forms follow the active theme, not the OS colour scheme', () => {
  const sections = [{ id: 's', title: 'S', fields: [{ type: 'text', id: 'f', label: 'Name' }] }] as never;
  const { container } = render(<ThemeProvider theme={darkTheme}><FormRenderer sections={sections} /></ThemeProvider>);
  expect(container.querySelector('input')).toHaveStyle({ backgroundColor: '#0f172a' });
});
