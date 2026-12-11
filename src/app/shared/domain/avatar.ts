export const AVATAR_STYLES = ['adventurer', 'pixel-art', 'bottts', 'fun-emoji'] as const;

export type AvatarStyle = (typeof AVATAR_STYLES)[number];

export const DEFAULT_AVATAR_STYLE: AvatarStyle = 'adventurer';

export function buildAvatarUrl(style: AvatarStyle, seed: string): string {
  return `https://api.dicebear.com/9.x/${style}/svg?seed=${encodeURIComponent(seed)}`;
}
