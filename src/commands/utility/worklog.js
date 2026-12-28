const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const embeds = require('../../utils/embeds');
const logger = require('../../utils/logger');
const strings = require('../../worklog/strings');
const view = require('../../worklog/view');
const { getReport } = require('../../worklog/report');
const botDeletes = require('../../utils/botDeletes');
const { isOwner } = require('../../middleware/permissions');
const { parseDuration } = require('../../utils/time');

const MAX_AGE = 45 * 86400000; // Discord deletes audit-log entries after 45 days
const TIME_ZONE = 'Europe/Berlin';

const toSecond = ms => Math.floor(ms / 1000) * 1000;

// "06:20" (German time, the last time it was 06:20) or a duration like "3h" / "1d".
function parseSince(input, now = Date.now()) {
  const text = input.trim();
  const clock = text.match(/^(\d{1,2})[:.](\d{2})(?:\s*uhr)?$/i);
  if (clock) {
    const [h, m] = [Number(clock[1]), Number(clock[2])];
    if (h > 23 || m > 59) return null;
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    const get = type => Number(parts.find(p => p.type === type).value);
    let diff = get('hour') * 60 + get('minute') - (h * 60 + m);
    if (diff < 0) diff += 1440;
    return Math.floor(now / 60000) * 60000 - diff * 60000;
  }
  if (!/^(\d+\s*[smhdw]\s*)+$/i.test(text)) return null;
  const ms = parseDuration(text);
  return ms ? toSecond(now - ms) : null;
}

// Slash answers are only visible to the owner anyway. A text command would be answered in
// public, so there the command message is removed and everything goes to the owner's DMs.
async function openPrivateReply(interaction) {
  if (!interaction.isPrefix) {
    await interaction.deferReply({ ephemeral: true });
    return payload => interaction.editReply(payload);
  }
  botDeletes.mark(interaction.message.id, 'Command');
  await interaction.message.delete().catch(() => {});
  return payload => interaction.user.send(payload);
}

module.exports = {
  category: 'System',
  ownerOnly: true,
  data: new SlashCommandBuilder()
    .setName('worklog')
    .setDescription('Listet auf was du auf einem Server gemacht hast (owner only)')
    .setDefaultMemberPermissions(0)
    .addSubcommand(s => s.setName('start')
      .setDescription('Ab jetzt mitzählen was du machst')
      .addStringOption(o => o.setName('server').setDescription('Anderer Server (Standard: dieser hier)').setAutocomplete(true)))
    .addSubcommand(s => s.setName('ende')
      .setDescription('Zeigt die fertige Liste')
      .addStringOption(o => o.setName('seit').setDescription('Startzeit falls du start vergessen hast: 06:20, 3h oder 1d'))
      .addBooleanOption(o => o.setName('nachrichten').setDescription('Geschriebene Nachrichten mitzählen (Standard: ja)'))
      .addStringOption(o => o.setName('sprache').setDescription('Sprache der Liste (Standard: Deutsch)')
        .addChoices({ name: 'Deutsch', value: 'de' }, { name: 'English', value: 'en' }))
      .addStringOption(o => o.setName('server').setDescription('Anderer Server (Standard: dieser hier)').setAutocomplete(true))),

  async autocomplete(interaction, client) {
    // Never tell anyone else which servers the bot is on.
    if (!isOwner(interaction.user.id)) return interaction.respond([]);
    const query = interaction.options.getFocused().toLowerCase();
    await interaction.respond([...client.guilds.cache.values()]
      .filter(g => g.name.toLowerCase().includes(query)).slice(0, 25)
      .map(g => ({ name: g.name.slice(0, 100), value: g.id })));
  },

  async execute(interaction, client) {
    const { user, options } = interaction;
    const lang = options.getString('sprache') === 'en' ? 'en' : 'de';
    const t = strings.de;
    let send;
    try {
      send = await openPrivateReply(interaction);
      const fail = msg => send({ embeds: [embeds.error(msg)] });

      const serverId = options.getString('server');
      const guild = serverId ? client.guilds.cache.get(serverId) : interaction.guild;
      if (!guild) return await fail(t.noServer);
      if (!guild.members.me.permissions.has(PermissionFlagsBits.ViewAuditLog)) return await fail(t.noPerm);

      const session = client.worklog.get(guild.id, user.id);
      const active = session && !session.endedAt;

      if (options.getSubcommand() === 'start') {
        if (active) return await fail(t.running(`<t:${session.startedAt / 1000}:f>`));
        client.worklog.start(guild.id, user.id, toSecond(Date.now()));
        return await send({ embeds: [embeds.success(`${t.started} (${guild.name})`)] });
      }

      const since = options.getString('seit');
      if (!since && !active) return await fail(t.noSession);
      const start = since ? parseSince(since) : session.startedAt;
      if (!start) return await fail(t.badTime);
      if (Date.now() - start > MAX_AGE) return await fail(t.tooOld);

      const report = await getReport(client, guild, {
        userId: user.id, guildId: guild.id, lang, start, end: toSecond(Date.now()) + 1000,
        channelId: guild.id === interaction.guildId ? interaction.channelId : '0',
        withMessages: options.getBoolean('nachrichten') ?? true
      });
      await send(view.overview(report));
      if (active) client.worklog.end(guild.id, user.id, report.end);
    } catch (e) {
      // Closed DMs land here too. Stay silent in the channel, others must not notice the command.
      logger.error('Worklog failed:', e);
      if (send) await send({ embeds: [embeds.error(t.failed)] }).catch(() => {});
    }
  },

  // Buttons. The customId holds the whole request, so they keep working after a restart.
  async handleComponent(interaction, client) {
    const { action, section, page, params } = view.parseId(interaction.customId);
    const t = strings[params.lang];
    const owner = isOwner(interaction.user.id);
    // Private = the owner's DM or an answer only they can see. Otherwise it is a posted list.
    const isPrivate = !interaction.guildId || interaction.message.flags.has(MessageFlags.Ephemeral);
    const extra = interaction.guildId ? { ephemeral: true } : {};
    try {
      if ((action === 'text' || action === 'post') && !owner) return await interaction.deferUpdate();
      // On the posted list every click opens a private copy, so readers don't get in each other's way.
      if (action === 'text' || action === 'post' || !isPrivate) await interaction.deferReply(extra);
      else await interaction.deferUpdate();

      const guild = client.guilds.cache.get(params.guildId);
      if (!guild) throw new Error(`Guild ${params.guildId} not available`);
      const report = await getReport(client, guild, params);

      if (action === 'post') {
        const channel = await guild.channels.fetch(params.channelId);
        await channel.send(view.overview(report, { isPublic: true }));
        return await interaction.editReply({ embeds: [embeds.success(t.posted(`<#${channel.id}>`))] });
      }
      if (action === 'text') {
        const [first, ...rest] = view.textMessages(report);
        await interaction.editReply(first);
        for (const m of rest) await interaction.followUp({ ...m, ...extra });
        return;
      }
      await interaction.editReply(action === 'open' ? view.detail(report, section, page) : view.overview(report, { isPublic: !owner }));
    } catch (e) {
      logger.error('Worklog button failed:', e);
      const payload = { embeds: [embeds.error(t.failed)], ...extra };
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
  },

  parseSince
};
