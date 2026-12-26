/** One source for the credits on the title screen and at the end of the story. */
export const CREDIT_FONTS = ['Fredoka', 'DM Sans', 'JetBrains Mono'] as const;

const [first, second, third] = CREDIT_FONTS;
export const CREDITS_LINE = `A little storybook adventure · Fonts: ${first}, ${second} & ${third} (OFL)`;

/** Work by others that the game is built with; the full notices are in public/CREDITS.txt. */
export const CREDITS: readonly { role: string; text: string }[] = [
  { role: 'Story, world, creatures, music and sounds', text: 'Made for Arcane Familiars' },
  { role: 'Music played on', text: 'FluidR3 GM by Frank Wen (MIT)' },
  { role: '3D engine', text: 'three.js by the three.js authors (MIT)' },
  { role: 'Fonts', text: `${first}, ${second} and ${third} (OFL)` },
];
