// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CompetitionAvatar } from './CompetitionAvatar';

afterEach(cleanup);
const comp = { name: 'UEFA Nations League', shortName: 'UNL', primaryColor: '#E30613', secondaryColor: '', logoUrl: '' };

describe('CompetitionAvatar', () => {
  it('renders initials on primary color when no logoUrl', () => {
    render(<CompetitionAvatar competition={comp} />);
    const el = screen.getByText('U');
    expect(el).toBeTruthy();
    expect(el.style.backgroundColor).toBe('rgb(227, 6, 19)');
  });
  it('renders a cover-cropped image when logoUrl is set', () => {
    render(<CompetitionAvatar competition={{ ...comp, logoUrl: 'https://x/y.png' }} />);
    const img = screen.getByRole('img') as HTMLImageElement;
    expect(img.src).toBe('https://x/y.png');
    expect(img.className).toContain('object-cover');
  });
  it('falls back to initials when the image fails to load', () => {
    render(<CompetitionAvatar competition={{ ...comp, logoUrl: 'https://x/broken.png' }} />);
    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByText('U')).toBeTruthy();
  });
  it('applies size classes', () => {
    render(<CompetitionAvatar competition={comp} size="xl" />);
    expect(screen.getByText('U').className).toContain('h-20');
  });
});
