const { SlashCommandBuilder, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const embeds = require('../../utils/embeds');
const logger = require('../../utils/logger');
const honeypot = require('../../honeypot/service');

const ACTIONS = { kick: 'Kick', ban: 'Ban' };

module.exports = {
  category: 'Security',
  cooldown: 5,
  adminOnly: true,
  data: new SlashCommandBuilder()
    .setName('honeypot')
    .setDescription('Trap channel that removes spam bots and hacked accounts')
    .setDefaultMemberPermissions(P.Administrator)
    .addSubcommand(s => s.setName('setup')
      .setDescription('Turn the honeypot on or change its settings')
      .addChannelOption(o => o.setName('channel').setDescription('Empty channel to use (default: I create one)')
        .addChannelTypes(ChannelType.GuildText))
      .addStringOption(o => o.setName('action').setDescription('What happens to whoever writes there (default: kick)')
        .addChoices({ name: 'Kick (can rejoin)', value: 'kick' }, { name: 'Ban (permanent)', value: 'ban' }))
      .addStringOption(o => o.setName('language').setDescription('Language of the warning')
        .addChoices({ name: 'Deutsch', value: 'de' }, { name: 'English', value: 'en' }))
      .addChannelOption(o => o.setName('logs').setDescription('Where to log who was caught (default: your AutoMod or kick log)')
        .addChannelTypes(ChannelType.GuildText)))
    .addSubcommand(s => s.setName('off').setDescription('Turn the honeypot off'))
    .addSubcommand(s => s.setName('status').setDescription('Show the current honeypot settings')),

  async execute(interaction, client) {
    const { guild, options } = interaction;
    const sub = options.getSubcommand();
    const cfg = client.honeypot.get(guild.id);
    await interaction.deferReply({ ephemeral: true });
    const fail = msg => interaction.editReply({ embeds: [embeds.error(msg)] });

    if (sub === 'status') {
      if (!cfg?.enabled) return interaction.editReply({ embeds: [embeds.info('The honeypot is **off**. Turn it on with `/honeypot setup`.')] });
      return interaction.editReply({ embeds: [embeds.custom({
        title: 'Honeypot', color: embeds.COLORS.success,
        fields: [
          { name: 'Channel', value: `<#${cfg.channelId}>`, inline: true },
          { name: 'Action', value: ACTIONS[cfg.action], inline: true },
          { name: 'Caught so far', value: `**${cfg.caught}**`, inline: true }
        ]
      })] });
    }

    if (sub === 'off') {
      if (!cfg?.enabled) return fail('The honeypot is already off.');
      await honeypot.disable(client, guild);
      return interaction.editReply({ embeds: [embeds.success(`Honeypot is off. You can delete <#${cfg.channelId}> if you do not need it anymore.`)] });
    }

    // ── setup ──
    const me = guild.members.me;
    let channel = options.getChannel('channel') || (cfg?.enabled ? guild.channels.cache.get(cfg.channelId) : null);
    const missing = [P.BanMembers, ...(channel ? [] : [P.ManageChannels])].filter(f => !me.permissions.has(f)).map(honeypot.permName);
    if (missing.length) return fail(`I am missing these permissions: **${missing.join(', ')}**.`);

    if (channel) {
      if (channel.type !== ChannelType.GuildText) return fail('Please pick a normal text channel.');
      if ([guild.systemChannelId, guild.rulesChannelId, guild.publicUpdatesChannelId].includes(channel.id) || client.store.isTicketChannel(guild.id, channel.id))
        return fail('That channel is used for something else. Pick another one or leave `channel` empty and I create one.');
      const gaps = honeypot.missingIn(channel);
      if (gaps.length) return fail(`I am missing these permissions in ${channel}: **${gaps.join(', ')}**.`);
      if (channel.id !== cfg?.channelId && await honeypot.isInUse(channel))
        return fail(`Members have written in ${channel} recently, so they could get removed by accident. Pick an empty channel or leave \`channel\` empty and I create one.`);
    }

    const locale = interaction.locale || guild.preferredLocale || '';
    const settings = {
      action: options.getString('action') || cfg?.action || 'kick',
      lang: options.getString('language') || cfg?.lang || (locale.startsWith('de') ? 'de' : 'en'),
      logChannelId: options.getChannel('logs')?.id || cfg?.logChannelId || null
    };

    let created = null;
    try {
      if (!channel) channel = created = await honeypot.createChannel(guild);
      await honeypot.enable(client, guild, channel, settings);
    } catch (e) {
      logger.warn(`Honeypot setup failed in ${guild.id}: ${e.message}`);
      if (created) await created.delete('Honeypot setup failed').catch(() => {});
      return fail('I could not set up the channel. Check my permissions and try again.');
    }

    const notes = ['Staff, admins and bots are ignored.'];
    if (!channel.permissionsFor(guild.roles.everyone)?.has([P.ViewChannel, P.SendMessages]))
      notes.push(`⚠️ Not everyone can see and write in ${channel}. The trap only works on people who can.`);
    if (me.roles.highest.position <= 1)
      notes.push('⚠️ My role is almost at the bottom. Move it up in the server settings, I can only remove members below it.');
    return interaction.editReply({ embeds: [embeds.success(
      `Honeypot is active in ${channel}. Whoever writes there gets a **${ACTIONS[settings.action].toLowerCase()}**.\n\n${notes.join('\n')}`)] });
  }
};
