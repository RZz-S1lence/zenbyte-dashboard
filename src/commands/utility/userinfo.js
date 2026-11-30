const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const embeds = require('../../utils/embeds');

const ts = (ms, style = 'f') => `<t:${Math.floor(ms / 1000)}:${style}>`;
const when = ms => `${ts(ms)} (${ts(ms, 'R')})`;

// Discord profile badges, in the order Discord shows them.
const BADGES = {
  Staff: 'Discord Staff', Partner: 'Partnered Server Owner', CertifiedModerator: 'Moderator Programs Alumni',
  Hypesquad: 'HypeSquad Events', HypeSquadOnlineHouse1: 'HypeSquad Bravery', HypeSquadOnlineHouse2: 'HypeSquad Brilliance',
  HypeSquadOnlineHouse3: 'HypeSquad Balance', BugHunterLevel1: 'Bug Hunter', BugHunterLevel2: 'Bug Hunter Gold',
  PremiumEarlySupporter: 'Early Supporter', VerifiedDeveloper: 'Early Verified Bot Developer',
  ActiveDeveloper: 'Active Developer', VerifiedBot: 'Verified Bot'
};

// The permissions worth pointing out, most powerful first.
const KEY_PERMS = [
  ['Administrator', 'Administrator'], ['ManageGuild', 'Manage Server'], ['ManageRoles', 'Manage Roles'],
  ['ManageChannels', 'Manage Channels'], ['BanMembers', 'Ban Members'], ['KickMembers', 'Kick Members'],
  ['ModerateMembers', 'Timeout Members'], ['ManageMessages', 'Manage Messages'], ['ManageWebhooks', 'Manage Webhooks'],
  ['MentionEveryone', 'Mention Everyone']
];

module.exports = {
  category: 'Utility',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('userinfo')
    .setDescription('Show info about a member or user')
    .addUserOption(o => o.setName('user').setDescription('Who to look up (defaults to you)').setRequired(false)),

  async execute(interaction, client) {
    const guild = interaction.guild;
    const picked = interaction.options.getUser('user') || interaction.user;
    // force: true also loads the banner and accent color.
    const user = await client.users.fetch(picked.id, { force: true }).catch(() => picked);
    const member = await guild.members.fetch(user.id).catch(() => null);

    const fields = [
      { name: 'User', value: `${user} \`${user.username}\``, inline: true },
      { name: 'ID', value: `\`${user.id}\``, inline: true },
      { name: 'Type', value: user.bot ? 'Bot' : 'User', inline: true },
      { name: 'Account created', value: when(user.createdTimestamp) }
    ];

    if (member) {
      fields.push({ name: 'Joined server', value: member.joinedTimestamp ? when(member.joinedTimestamp) : 'Unknown' });

      // Join position only when the whole member list is cached, otherwise it would be wrong.
      if (guild.members.cache.size >= guild.memberCount && member.joinedTimestamp) {
        const pos = guild.members.cache.filter(m => m.joinedTimestamp && m.joinedTimestamp < member.joinedTimestamp).size + 1;
        fields.push({ name: 'Join position', value: `#${pos} of ${guild.memberCount}`, inline: true });
      }
      if (member.nickname) fields.push({ name: 'Nickname', value: member.nickname, inline: true });
      if (member.premiumSinceTimestamp) fields.push({ name: 'Boosting since', value: when(member.premiumSinceTimestamp) });
      if (member.communicationDisabledUntilTimestamp > Date.now())
        fields.push({ name: 'Timed out until', value: when(member.communicationDisabledUntilTimestamp) });

      const roles = member.roles.cache.filter(r => r.id !== guild.id).sort((a, b) => b.position - a.position);
      const shown = [...roles.values()].slice(0, 20).map(r => `${r}`);
      const more = roles.size > 20 ? ` and ${roles.size - 20} more` : '';
      fields.push({ name: `Roles (${roles.size})`, value: shown.length ? shown.join(' ') + more : 'None' });

      const perms = guild.ownerId === user.id
        ? ['Server Owner']
        : member.permissions.has(PermissionFlagsBits.Administrator)
          ? ['Administrator']
          : KEY_PERMS.filter(([flag]) => member.permissions.has(PermissionFlagsBits[flag])).map(([, label]) => label);
      if (perms.length) fields.push({ name: 'Key permissions', value: perms.join(', ') });
    } else {
      fields.push({ name: 'Server', value: 'Not a member of this server' });
    }

    const badges = (user.flags?.toArray() || []).map(f => BADGES[f]).filter(Boolean);
    if (badges.length) fields.push({ name: 'Badges', value: badges.join(', ') });

    const avatar = (member || user).displayAvatarURL({ size: 512 });
    const banner = user.bannerURL({ size: 1024 });
    const links = [`[Avatar](${avatar})`];
    if (banner) links.push(`[Banner](${banner})`);
    fields.push({ name: 'Links', value: links.join(' · ') });

    await interaction.reply({
      embeds: [embeds.custom({
        author: { name: member?.displayName || user.globalName || user.username, icon_url: user.displayAvatarURL({ size: 64 }) },
        thumbnail: { url: avatar },
        image: banner ? { url: banner } : undefined,
        color: member?.displayColor || user.accentColor || embeds.COLORS.brand,
        fields,
        footer: { text: `Requested by ${interaction.user.username}` }
      })]
    });
  }
};
