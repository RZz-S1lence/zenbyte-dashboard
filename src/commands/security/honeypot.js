const { SlashCommandBuilder, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const embeds = require('../../utils/embeds');
const honeypot = require('../../honeypot/service');

const ACTIONS = { kick: 'Kick', ban: 'Ban' };
const PICK_OTHER = 'Pick another one or leave `channel` empty and I create one.';
const ERRORS = {
  missingPerms:     v => `I am missing these permissions: **${v.perms}**.`,
  missingInChannel: v => `I am missing these permissions in #${v.channel}: **${v.perms}**.`,
  notText:          () => 'Please pick a normal text channel.',
  reserved:         () => `That channel is used for something else. ${PICK_OTHER}`,
  inUse:            v => `Members have written in #${v.channel} recently, so they could get removed by accident. ${PICK_OTHER}`,
  failed:           () => 'I could not set up the channel. Check my permissions and try again.'
};
const NOTES = {
  notPublic: '⚠️ Not everyone can see and write in that channel. The trap only works on people who can.',
  lowRole:   '⚠️ My role is almost at the bottom. Move it up in the server settings, I can only remove members below it.'
};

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
    const channel = options.getChannel('channel') || (cfg?.enabled ? guild.channels.cache.get(cfg.channelId) : null) || null;
    const locale = interaction.locale || guild.preferredLocale || '';
    const action = options.getString('action') || cfg?.action || 'kick';
    const result = await honeypot.setup(client, guild, {
      channel, action,
      lang: options.getString('language') || cfg?.lang || (locale.startsWith('de') ? 'de' : 'en'),
      logChannelId: options.getChannel('logs')?.id || cfg?.logChannelId || null
    });
    if (result.error) return fail(ERRORS[result.error](result.vars || {}));

    const lines = ['Staff, admins and bots are ignored.', ...result.notes.map(n => NOTES[n])];
    return interaction.editReply({ embeds: [embeds.success(
      `Honeypot is active in ${result.channel}. Whoever writes there gets a **${ACTIONS[action].toLowerCase()}**.\n\n${lines.join('\n')}`)] });
  }
};
