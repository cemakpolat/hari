import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DocumentRenderer } from '../components/DocumentRenderer';
import { TreeRenderer } from '../components/TreeRenderer';

const BAD = 'javascript:alert(1)';
const doc = (blocks: object[]) => ({ title: 'T', sections: [{ id: 's', title: 'S', blocks }] });
afterEach(cleanup);

describe('URLs from an agent', () => {
  it('a tree node links only to a safe address', () => {
    const { container } = render(<TreeRenderer data={{ nodes: [
      { id: '1', label: 'Bad', href: BAD },
      { id: '2', label: 'Good', href: 'https://ok.test/' },
    ] }} />);
    expect(screen.getByText('Bad').closest('a')).toBeNull();
    expect(screen.getByRole('link', { name: 'Good' })).toHaveAttribute('href', 'https://ok.test/');
    expect(container.innerHTML).not.toContain('javascript:');
  });

  it('a document never embeds or links a script address', () => {
    const { container } = render(<DocumentRenderer data={doc([{ type: 'embed', url: BAD, fallbackText: 'Not shown' }])} />);
    expect(container.querySelector('iframe')).toBeNull();
    expect(screen.getByText('Not shown')).toBeInTheDocument();
    expect(container.innerHTML).not.toContain('javascript:');
  });

  it('a safe embed is sandboxed and cannot take over the page', () => {
    const { container } = render(<DocumentRenderer data={doc([{ type: 'embed', url: 'https://ok.test/' }])} />);
    const sandbox = container.querySelector('iframe')?.getAttribute('sandbox');
    expect(sandbox).toContain('allow-scripts');
    expect(sandbox).not.toContain('allow-top-navigation');
  });
});
