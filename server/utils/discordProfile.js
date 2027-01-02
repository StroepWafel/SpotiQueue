function discordAvatarUrl(user) {
  if (!user?.id) return null;
  if (user.avatar) {
    const hash = String(user.avatar);
    const ext = hash.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${user.id}/${hash}.${ext}?size=64`;
  }
  // Default embed avatar (new username system)
  try {
    const index = Number((BigInt(String(user.id)) >> 22n) % 6n);
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
  } catch {
    return null;
  }
}

/** Fix stored CDN URLs when animated avatars were saved with a .png suffix. */
function normalizeDiscordAvatarUrl(url, discordId) {
  const raw = String(url || '').trim();
  if (!raw || !discordId) return raw || null;
  const match = raw.match(/avatars\/(\d+)\/([^/?#]+)\.(png|gif|webp)/i);
  if (!match) return raw;
  const hash = match[2];
  if (hash.startsWith('a_') && match[3].toLowerCase() === 'png') {
    return `https://cdn.discordapp.com/avatars/${discordId}/${hash}.gif?size=64`;
  }
  return raw;
}

module.exports = { discordAvatarUrl, normalizeDiscordAvatarUrl };
