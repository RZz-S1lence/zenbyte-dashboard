const { SlashCommandBuilder, ChannelType, GuildVerificationLevel, GuildPremiumTier } = require('discord.js');
const embeds = require('../../utils/embeds');

const ts = (ms, style = 'f') => `<t:${Math.floor(ms / 1000)}:${style}>`;

const VERIFICATION = {
  [GuildVerificationLevel.None]: 'None', [GuildVerificationLevel.Low]: 'Low',
  [GuildVerificationLevel.Medium]: 'Medium', [GuildVerificationLevel.High]: 'High',
  [GuildVerificationLevel.VeryHigh]: 'Highest'
};
const BOOST_TIER = {
  [GuildPremiumTier.None]: 'No level', [GuildPremiumTier.Tier1]: 'Level 1',
  [GuildPremiumTier.Tier2]: 'Level 2', [GuildPremiumTier.Tier3]: 'Level 3'
};
// Server features worth showing, if the server has them.
const FEATURES = {
  COMMUNITY: 'Community', PARTNERED: 'Partnered', VERIFIED: 'Verified', DISCOVERABLE: 'Discoverable',
  VANITY_URL: 'Vanity URL', ANIMATED_ICON: 'Animated Icon', BANNER: 'Banner', WELCOME_SCREEN_ENABLED: 'Welcome Screen',
  MEMBER_VERIFICATION_GATE_ENABLED: 'Membership Screening', ROLE_SUBSCRIPTIONS_ENABLED: 'Role Subscriptions'
};

module.exports = {
  category: 'Utility',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('serverinfo')
    .setDescription('Show info about this server'),

  async execute(interaction) {
    await interaction.deferReply();
    // withCounts gives the online count; the member list gives humans vs bots.
    const guild = await interaction.guild.fetch().catch(() => interaction.guild);
    const members = await guild.members.fetch({ time: 10_000 }).catch(() => guild.members.cache);
    const owner = await guild.fetchOwner().catch(() => null);

    const bots = members.filter(m => m.user.bot).size;
    const complete = members.size >= guild.memberCount;
    const online = guild.approximatePresenceCount;
    const memberLines = [`Total: **${guild.memberCount}**`];
    if (complete) memberLines.push(`Humans: **${guild.memberCount - bots}**`, `Bots: **${bots}**`);
    if (online != null) memberLines.push(`Online: **${online}**`);

    const ch = guild.channels.cache;
    const count = (...types) => ch.filter(c => types.includes(c.type)).size;
    const channelLines = [
      `Text: **${count(ChannelType.GuildText, ChannelType.GuildAnnouncement)}**`,
      `Voice: **${count(ChannelType.GuildVoice, ChannelType.GuildStageVoice)}**`,
      `Forums: **${count(ChannelType.GuildForum, ChannelType.GuildMedia)}**`,
      `Categories: **${count(ChannelType.GuildCategory)}**`
    ];

    const emojis = guild.emojis.cache;
    const animated = emojis.filter(e => e.animated).size;

    const fields = [
      { name: 'Owner', value: owner ? `${owner.user} \`${owner.user.username}\`` : `<@${guild.ownerId}>`, inline: true },
      { name: 'ID', value: `\`${guild.id}\``, inline: true },
      { name: 'Created', value: `${ts(guild.createdTimestamp)} (${ts(guild.createdTimestamp, 'R')})` },
      { name: 'Members', value: memberLines.join('\n'), inline: true },
      { name: `Channels (${ch.filter(c => !c.isThread()).size})`, value: channelLines.join('\n'), inline: true },
      { name: 'Boosts', value: `${BOOST_TIER[guild.premiumTier] || 'No level'}\n**${guild.premiumSubscriptionCount || 0}** boosts`, inline: true },
      { name: 'Roles', value: `**${guild.roles.cache.size - 1}**`, inline: true },
      { name: 'Emojis', value: `**${emojis.size}** (${emojis.size - animated} static, ${animated} animated)`, inline: true },
      { name: 'Stickers', value: `**${guild.stickers.cache.size}**`, inline: true },
      { name: 'Verification', value: VERIFICATION[guild.verificationLevel] || 'Unknown', inline: true }
    ];

    if (guild.vanityURLCode) fields.push({ name: 'Vanity URL', value: `discord.gg/${guild.vanityURLCode}`, inline: true });
    const features = guild.features.map(f => FEATURES[f]).filter(Boolean);
    if (features.length) fields.push({ name: 'Features', value: features.join(', ') });

    const icon = guild.iconURL({ size: 512 });
    const banner = guild.bannerURL({ size: 1024 }) || guild.splashURL({ size: 1024 });
    const links = [];
    if (icon) links.push(`[Icon](${icon})`);
    if (guild.bannerURL()) links.push(`[Banner](${guild.bannerURL({ size: 1024 })})`);
    if (links.length) fields.push({ name: 'Links', value: links.join(' · ') });

    await interaction.editReply({
      embeds: [embeds.custom({
        author: { name: guild.name, icon_url: icon || undefined },
        description: guild.description || undefined,
        thumbnail: icon ? { url: icon } : undefined,
        image: banner ? { url: banner } : undefined,
        color: embeds.COLORS.brand,
        fields,
        footer: { text: `Requested by ${interaction.user.username}` }
      })]
    });
  }
};
