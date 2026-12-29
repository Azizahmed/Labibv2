import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseTeamHireLink, teamHireLink } from './site';

describe('the website’s link to a ready-made team', () => {
  it('names every team of the catalogue, and the app reads the same team back', () => {
    const teams = readdirSync(join(__dirname, '../../catalogue/data/teams')).map((f) => f.replace(/\.md$/, ''));
    expect(teams.length).toBeGreaterThan(10);
    for (const id of teams) expect(parseTeamHireLink(teamHireLink(id)), id).toBe(id);
    expect(teamHireLink('founding-team')).toBe('labib://hire?team=founding-team');
  });

  it('reads nothing else', () => {
    for (const bad of ['', 'not a url', 'https://labib.bot/hire?team=founding-team', 'labib://hire', 'labib://hire?team=..%2Fx', 'labib://hire?team=A', `labib://hire?team=${'a'.repeat(65)}`, 'labib://agent/add?team=founding-team']) {
      expect(parseTeamHireLink(bad), bad).toBeNull();
    }
  });
});
