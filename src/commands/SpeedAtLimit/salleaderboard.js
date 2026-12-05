import {
  SlashCommandBuilder,
  EmbedBuilder,
  escapeMarkdown,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
} from 'discord.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { fetchLeaderboard, LeaderboardAccessError } from '../../services/speedAtLimit/leaderboardService.js';
import { setAnnounceChannel } from '../../services/speedAtLimit/announcerService.js';

const MEDALS = ['🥇', '🥈', '🥉'];

async function configureAnnouncements(interaction, client, subcommand) {
  await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
  const reply = (content) => InteractionHelper.safeEditReply(interaction, { content });

  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await reply('Necesitas el permiso "Gestionar servidor" para cambiar esto.');
    return;
  }

  if (subcommand === 'desactivar') {
    await setAnnounceChannel(client, interaction.guildId, null);
    await reply('Anuncios desactivados.');
    return;
  }

  const channel = interaction.options.getChannel('canal', true);
  const canPost = channel
    .permissionsFor(interaction.guild.members.me)
    ?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks]);

  if (!canPost) {
    await reply(`Me faltan permisos en ${channel}: ver canal, enviar mensajes e insertar enlaces.`);
    return;
  }

  await setAnnounceChannel(client, interaction.guildId, channel.id);
  await reply(`Las puntuaciones nuevas se publicarán en ${channel}.`);
}

export default {
  data: new SlashCommandBuilder()
    .setName('salleaderboard')
    .setDescription('Leaderboard de Speed At Limit')
    .setDMPermission(false)
    .addSubcommand((sub) =>
      sub
        .setName('ver')
        .setDescription('Muestra el leaderboard')
        .addIntegerOption((option) =>
          option
            .setName('cantidad')
            .setDescription('Cuántos puestos mostrar (por defecto 10)')
            .setMinValue(1)
            .setMaxValue(25)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('canal')
        .setDescription('Elige el canal donde publicar las puntuaciones nuevas')
        .addChannelOption((option) =>
          option
            .setName('canal')
            .setDescription('Canal de anuncios')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true)
        )
    )
    .addSubcommand((sub) => sub.setName('desactivar').setDescription('Deja de publicar puntuaciones')),

  async execute(interaction, config, client) {
    const subcommand = interaction.options.getSubcommand();

    if (subcommand !== 'ver') {
      await configureAnnouncements(interaction, client, subcommand);
      return;
    }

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
