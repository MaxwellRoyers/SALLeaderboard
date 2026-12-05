import { EmbedBuilder, escapeMarkdown } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { fetchLeaderboard } from './leaderboardService.js';

// "temp:" keys without a TTL are stored permanently in PostgreSQL.
const CHANNELS_KEY = 'temp:speedatlimit:channels';
const SCORES_KEY = 'temp:speedatlimit:scores';
const MAX_LINES = 20;

let running = false;

export async function setAnnounceChannel(client, guildId, channelId) {
  const channels = { ...(await client.db.get(CHANNELS_KEY, {})) };
  if (channelId) {
    channels[guildId] = channelId;
  } else {
    delete channels[guildId];
  }
  await client.db.set(CHANNELS_KEY, channels);
}

/** Returns the entries that are new or whose score differs from the stored one. */
export function findChanges(previous, entries) {
  return entries
    .map((entry, index) => ({
      ...entry,
      position: index + 1,
      oldScore: Object.hasOwn(previous, entry.id) ? previous[entry.id] : null,
    }))
    .filter((entry) => entry.oldScore !== entry.score);
}

function formatChange({ name, score, oldScore, position }) {
  const player = `**${escapeMarkdown(name.slice(0, 32), { maskedLink: true })}**`;
  const points = score.toLocaleString('es-ES');
  return oldScore === null
    ? `🆕 ${player} entra en el puesto #${position} con ${points} pts`
    : `🔄 ${player}: ${oldScore.toLocaleString('es-ES')} → ${points} pts (puesto #${position})`;
}

export async function checkLeaderboardChanges(client) {
  if (running) return;
  running = true;

  try {
    const entries = await fetchLeaderboard();
    if (entries.length === 0) return;

    const previous = await client.db.get(SCORES_KEY, null);
    const current = Object.fromEntries(entries.map((entry) => [entry.id, entry.score]));

    // First run: remember what already exists without announcing it.
    if (!previous) {
      await client.db.set(SCORES_KEY, current);
      return;
    }

    const changes = findChanges(previous, entries);
    if (changes.length === 0) return;

    // Saved before sending so a failing channel cannot cause repeated messages.
    await client.db.set(SCORES_KEY, { ...previous, ...current });

    const lines = changes.slice(0, MAX_LINES).map(formatChange);
    if (changes.length > MAX_LINES) {
      lines.push(`…y ${changes.length - MAX_LINES} cambios más.`);
    }
    const embed = new EmbedBuilder()
      .setTitle('🏁 Speed At Limit - Nuevas puntuaciones')
      .setColor('#e67e22')
      .setDescription(lines.join('\n'))
      .setTimestamp();

    const channels = await client.db.get(CHANNELS_KEY, {});
    for (const channelId of Object.values(channels)) {
      try {
        const channel = await client.channels.fetch(channelId);
        await channel.send({ embeds: [embed] });
      } catch (error) {
        logger.warn(`Could not announce leaderboard changes in channel ${channelId}: ${error.message}`);
      }
    }
  } finally {
    running = false;
  }
}
