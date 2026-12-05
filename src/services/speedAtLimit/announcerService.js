import { EmbedBuilder, escapeMarkdown } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { fetchLeaderboard } from './leaderboardService.js';

// "temp:" keys without a TTL are stored permanently in PostgreSQL.
const CHANNELS_KEY = 'temp:speedatlimit:channels';
const SCORES_KEY = 'temp:speedatlimit:scores';
const MAX_LINES = 20;
const MAX_CARDS = 5;
const MEDALS = ['🥇', '🥈', '🥉'];
const PODIUM_COLORS = [0xf1c40f, 0xbdc3c7, 0xcd7f32];
const DEFAULT_COLOR = 0xe67e22;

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

const formatPoints = (score) => score.toLocaleString('es-ES');
const formatName = (name) => escapeMarkdown(name.slice(0, 32), { maskedLink: true });
const formatRank = (position) => (MEDALS[position - 1] ? `${MEDALS[position - 1]} #${position}` : `#${position}`);

/** Large card for a single player. */
function buildCard({ name, score, oldScore, position }, total, icon) {
  const isNew = oldScore === null;
  const fields = [
    { name: '🏆 Puesto', value: `**${formatRank(position)}** de ${total}`, inline: true },
    { name: '⚡ Puntuación', value: `**${formatPoints(score)}** pts`, inline: true },
  ];

  if (!isNew) {
    const difference = score - oldScore;
    fields.push({
      name: difference > 0 ? '📈 Mejora' : '📉 Cambio',
      value: `**${difference > 0 ? '+' : ''}${formatPoints(difference)}** pts\nAntes: ${formatPoints(oldScore)}`,
      inline: true,
    });
  }

  const embed = new EmbedBuilder()
    .setAuthor({ name: 'SPEED AT LIMIT', iconURL: icon })
    .setTitle(isNew ? '🆕 ¡Nuevo piloto en la tabla!' : '🔥 ¡Puntuación actualizada!')
    .setDescription(`## ${formatName(name)}`)
    .addFields(fields)
    .setColor(PODIUM_COLORS[position - 1] ?? DEFAULT_COLOR)
    .setFooter({ text: '🏁 Usa /salleaderboard ver para ver el ranking' })
    .setTimestamp();

  if (icon) embed.setThumbnail(icon);
  return embed;
}

/** Compact list used when many players change at once. */
function buildSummary(changes, icon) {
  const lines = changes.slice(0, MAX_LINES).map(({ name, score, oldScore, position }) => {
    const points =
      oldScore === null
        ? `🆕 ${formatPoints(score)} pts`
        : `${formatPoints(oldScore)} ➜ **${formatPoints(score)}** pts`;
    return `\`#${position}\` **${formatName(name)}** · ${points}`;
  });
  if (changes.length > MAX_LINES) {
    lines.push(`…y ${changes.length - MAX_LINES} cambios más.`);
  }

  return new EmbedBuilder()
    .setAuthor({ name: 'SPEED AT LIMIT', iconURL: icon })
    .setTitle(`🏁 ${changes.length} puntuaciones nuevas`)
    .setDescription(lines.join('\n'))
    .setColor(DEFAULT_COLOR)
    .setTimestamp();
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

    const icon = client.user?.displayAvatarURL();
    const embeds =
      changes.length <= MAX_CARDS
        ? changes.map((change) => buildCard(change, entries.length, icon))
        : [buildSummary(changes, icon)];

    const channels = await client.db.get(CHANNELS_KEY, {});
    for (const channelId of Object.values(channels)) {
      try {
        const channel = await client.channels.fetch(channelId);
        await channel.send({ embeds });
      } catch (error) {
        logger.warn(`Could not announce leaderboard changes in channel ${channelId}: ${error.message}`);
      }
    }
  } finally {
    running = false;
  }
}
