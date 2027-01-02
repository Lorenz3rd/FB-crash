import { describe, expect, it } from 'vitest';
import { inkOn } from '../web/scoreboard';

describe('scoreboard lettering', () => {
  it('is dark on light team colors and white on dark ones', () => {
    expect(inkOn(0xffc928)).toBe('#10213f');
    expect(inkOn(0xffffff)).toBe('#10213f');
    expect(inkOn(0xe8413c)).toBe('#ffffff');
    expect(inkOn(0x1b2a6b)).toBe('#ffffff');
  });
});
