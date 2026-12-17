// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Match, Participant } from '@/types';
import { clubKey, footyLogoOf, FOOTYLOGOS_BASE } from './footylogos';
import { countryCodeOf, flagUrlOf, logoSourcesOf, nameOverlap, splitMatchTitle, teamInitials } from './names';
import { TeamLogo } from './TeamLogo';
import { matchTeamsOf } from './useMatchTeams';

afterEach(cleanup);

describe('national teams', () => {
  it('maps Vietnamese and English country names, any squad, to a flag', () => {
    expect(countryCodeOf('Việt Nam')).toBe('vn');
    expect(countryCodeOf('Hàn Quốc')).toBe('kr');
    expect(countryCodeOf('Đài Bắc Trung Hoa')).toBe('tw');
    expect(countryCodeOf('U23 Việt Nam')).toBe('vn');
    expect(countryCodeOf('Thái Lan (nữ)')).toBe('th');
    expect(countryCodeOf('ĐT Nhật Bản')).toBe('jp');
    expect(countryCodeOf('CHDChủ NhậtD Triều Tiên')).toBe('kp');
    expect(countryCodeOf('Anh')).toBe('gb-eng');
    expect(flagUrlOf('Australia')).toBe('https://flagcdn.com/w80/au.png');
  });
  it('does not take clubs for countries', () => {
    expect(countryCodeOf('Bayern Munich')).toBeNull();
    expect(countryCodeOf('Melbourne City')).toBeNull();
    expect(countryCodeOf('Johor Darul Tazim')).toBeNull();
  });
});

describe('FootyLogos clubs', () => {
  it('finds clubs under the names the sheet uses', () => {
    const url = (slug: string) => `${FOOTYLOGOS_BASE}previews/${slug}/${slug}-logo-footylogos-320.webp`;
    expect(footyLogoOf('Bayern Munich')).toBe(url('bayern-munich'));
    expect(footyLogoOf('Monchengladbach')).toBe(url('borussia-monchengladbach'));
    expect(footyLogoOf('Cologne')).toBe(url('1-fc-koln'));
    expect(footyLogoOf('1. FC Köln')).toBe(url('1-fc-koln'));
    expect(footyLogoOf('Mainz 05')).toBe(url('mainz-05'));
    expect(footyLogoOf('Ajax Amsterdam')).toBe(url('ajax'));
    expect(footyLogoOf('Crvena zvezda')).toBe(url('red-star-belgrade'));
    expect(footyLogoOf('Universitatea Craiova')).toBe(url('csu-craiova'));
    expect(footyLogoOf('Copenhagen')).toBe(url('fc-copenhagen'));
    expect(footyLogoOf('Brighton')).toBe(url('brighton-and-hove-albion'));
    expect(footyLogoOf('Machida Zelvia')).toBe(url('machida-zelvia'));
    expect(footyLogoOf('Bodø/Glimt')).toBe(url('fk-bodo-glimt'));
    expect(footyLogoOf('SC Braga')).toBe(`${FOOTYLOGOS_BASE}logos/sc-braga/sc-braga-current-2026-logo-footylogos-320.webp`);
  });
  it('leaves unknown clubs and countries alone', () => {
    expect(footyLogoOf('Buriram United')).toBeNull();
    expect(footyLogoOf('Việt Nam')).toBeNull();
    expect(clubKey('FC Twente')).toBe('twente');
  });
});

describe('logo sources', () => {
  it('puts the participant logo first, then FootyLogos, then the flag', () => {
    expect(logoSourcesOf('Arsenal', 'https://x.test/a.png')[0]).toBe('https://x.test/a.png');
    expect(logoSourcesOf('Arsenal')[0]).toContain('footylogos');
    expect(logoSourcesOf('Việt Nam')).toEqual(['https://flagcdn.com/w80/vn.png']);
    expect(logoSourcesOf('Buriram United')).toEqual([]);
    expect(logoSourcesOf('X', 'javascript:alert(1)')).toEqual([]);
  });
  it('makes short initials', () => {
    expect(teamInitials('Bayern Munich')).toBe('BM');
    expect(teamInitials('Getafe')).toBe('GE');
    expect(teamInitials('FC Seoul')).toBe('SE');
  });
  it('tells which side an API name is', () => {
    expect(nameOverlap('Bayern München', 'Bayern Munich')).toBe(1);
    expect(nameOverlap('Bayern München', 'Werder Bremen')).toBe(0);
  });
});

describe('match teams', () => {
  const part = (id: string, name: string, logoUrl = ''): Participant => ({ id, name, logoUrl, sportId: 's', isActive: true }) as Participant;
  it('splits the title and takes logos from participants', () => {
    const a = part('a', 'Ajax Amsterdam', 'https://x.test/ajax.png');
    const m = { title: 'Ajax Amsterdam vs Getafe', homeParticipantId: 'a', awayParticipantId: null } as Match;
    const t = matchTeamsOf(m, new Map([['a', a]]), new Map());
    expect(t).toEqual({ home: { name: 'Ajax Amsterdam', logoUrl: 'https://x.test/ajax.png' }, away: { name: 'Getafe', logoUrl: null }, fromTitle: true });
    expect(splitMatchTitle('Phiên đua tập 1')).toBeNull();
    expect(matchTeamsOf({ title: 'Phiên đua tập 1' } as Match, new Map(), new Map())).toBeNull();
  });
});

describe('TeamLogo', () => {
  it('falls back to the next source, then to initials', () => {
    render(<TeamLogo name="Arsenal" logoUrl="https://x.test/broken.png" />);
    const img = () => screen.getByRole('img') as HTMLImageElement;
    expect(img().src).toBe('https://x.test/broken.png');
    fireEvent.error(img());
    expect(img().src).toContain('footylogos');
    fireEvent.error(img());
    expect(screen.getByTestId('team-logo-fallback').textContent).toBe('AR');
  });
});
