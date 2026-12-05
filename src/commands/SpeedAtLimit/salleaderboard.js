import { SlashCommandBuilder, EmbedBuilder, escapeMarkdown } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { fetchLeaderboard, LeaderboardAccessError } from '../../services/speedAtLimit/leaderboardService.js';

const MEDALS = ['🥇', '🥈', '🥉'];

export default {
  data: new SlashCommandBuilder()
    .setName('salleaderboard')
    .setDescription('Muestra el leaderboard de Speed At Limit')
    .addIntegerOption((option) =>
      option
        .setName('cantidad')
        .setDescription('Cuántos puestos mostrar (por defecto 10)')
        .setMinValue(1)
        .setMaxValue(25)
    ),

  async execute(interaction) {
    await InteractionHelper.safeDefer(interaction);

    const limit = interaction.options.getInteger('cantidad') ?? 10;
    const embed = new EmbedBuilder().setTitle('🏁 Speed At Limit - Leaderboard').setColor('#e67e22');

    try {
      const entries = (await fetchLeaderboard()).slice(0, limit);
      const lines = entries.map((entry, index) => {
        const rank = MEDALS[index] || `**${index + 1}.**`;
        const name = escapeMarkdown(entry.name.slice(0, 32), { maskedLink: true });
        return `${rank} ${name} - ${entry.score.toLocaleString('es-ES')} pts`;
      });

      embed.setDescription(lines.join('\n') || 'Todavía no hay puntuaciones.').setTimestamp();
    } catch (error) {
      logger.error('Error loading Speed At Limit leaderboard:', error);
      embed.setDescription(
        error instanceof LeaderboardAccessError
          ? 'El bot no tiene permiso para leer el leaderboard en Firebase.'
          : 'No se pudo cargar el leaderboard. Inténtalo de nuevo en unos minutos.'
      );
    }

    await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
  },
};
