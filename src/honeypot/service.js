// Honeypot: a channel nobody is supposed to write in. Spam bots and hacked accounts
// post in every channel they can find, so whoever writes here is removed automatically.
const { ChannelType, MessageType, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const { COLORS } = require('../config');
const { isPrivileged } = require('../utils/moderation');
const botDeletes = require('../utils/botDeletes');
const history = require('../logging/history');
const logger = require('../utils/logger');

const DELETE_SECONDS = 60 * 60;  // messages of the last hour are removed with the user
const REPOST_DELAY_MS = 3000;
const handling = new Set();      // `${guildId}:${userId}` currently being removed
const reposting = new Set();     // guildIds with a warning repost scheduled

const TEXT = {
  de: {
    heading: 'NICHT HIER SCHREIBEN',
    lead: { kick: 'Wer in diesen Channel schreibt, wird **sofort automatisch gekickt**.', ban: 'Wer in diesen Channel schreibt, wird **sofort automatisch gebannt**.' },
    whyTitle: 'Warum gibt es diesen Channel?',
    why: 'Er ist eine Falle für Spam-Bots und gehackte Accounts. Die schreiben in jeden Channel, den sie finden. So fliegen sie raus, bevor sie Schaden anrichten.',
    whatTitle: 'Was passiert, wenn ich hier schreibe?',
    what: {
      kick: 'Du fliegst vom Server und deine Nachrichten der letzten Stunde werden gelöscht. Das gilt auch für Tests und Witze.',
      ban: 'Du wirst dauerhaft gebannt und deine Nachrichten der letzten Stunde werden gelöscht. Das gilt auch für Tests und Witze.'
    },
    doTitle: 'Was soll ich tun?',
    do: 'Gar nichts. Ignorier diesen Channel einfach oder schalte ihn stumm.',
    staff: 'du bist im Team, deshalb passiert dir nichts. Alle anderen wären jetzt raus.'
  },
  en: {
    heading: 'DO NOT WRITE HERE',
    lead: { kick: 'Anyone who writes in this channel is **kicked instantly and automatically**.', ban: 'Anyone who writes in this channel is **banned instantly and automatically**.' },
    whyTitle: 'Why does this channel exist?',
    why: 'It is a trap for spam bots and hacked accounts. They post in every channel they can find. This removes them before they can do any damage.',
    whatTitle: 'What happens if I write here?',
    what: {
      kick: 'You are removed from the server and your messages from the last hour are deleted. This includes tests and jokes.',
      ban: 'You are permanently banned and your messages from the last hour are deleted. This includes tests and jokes.'
    },
    doTitle: 'What should I do?',
    do: 'Nothing at all. Just ignore this channel or mute it.',
    staff: 'you are staff, so nothing happens to you. Anyone else would be gone now.'
  }
};

function buildWarning(guild, { action, lang }) {
  const t = TEXT[lang];
  const icon = guild.iconURL({ size: 256 });
  return {
    embeds: [{
      color: COLORS.error,
      author: { name: guild.name, icon_url: icon || undefined },
      description: `# ⛔ ${t.heading}\n${t.lead[action]}`,
      fields: [
        { name: t.whyTitle, value: t.why },
        { name: t.whatTitle, value: t.what[action] },
        { name: t.doTitle, value: t.do }
      ],
      footer: { text: 'ZenByte Honeypot' }
    }],
    allowedMentions: { parse: [] }
  };
}

// True for messages in the active honeypot (or a thread inside it). Other features skip those.
function covers(client, message) {
  const cfg = message.guildId && client.honeypot.get(message.guildId);
  if (!cfg?.enabled) return false;
  return message.channelId === cfg.channelId || (message.channel?.isThread?.() && message.channel.parentId === cfg.channelId);
}

async function createChannel(guild) {
  const me = guild.members.me;
  // Discord only lets a bot set permissions it has itself.
  const own = flags => flags.filter(f => me.permissions.has(f));
  return guild.channels.create({
    name: 'honeypot',
    type: ChannelType.GuildText,
    position: 0, // spam bots usually start at the top
    reason: 'Honeypot setup',
    permissionOverwrites: [
      {
        id: guild.roles.everyone.id,
        allow: own([P.ViewChannel, P.SendMessages, P.ReadMessageHistory]),
        deny: own([P.AddReactions, P.CreatePublicThreads, P.CreatePrivateThreads, P.SendMessagesInThreads])
      },
      { id: me.id, allow: own([P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ManageMessages, P.ReadMessageHistory]) }
    ]
  });
}

// Returns the names of permissions the bot is missing in the channel.
function missingIn(channel) {
  const need = [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory, P.ManageMessages];
  const have = channel.permissionsFor(channel.guild.members.me);
  return need.filter(f => !have?.has(f)).map(permName);
}
const permName = flag => new PermissionsBitField(flag).toArray()[0].replace(/([a-z])([A-Z])/g, '$1 $2');

// A channel people talk in must never become the trap.
async function isInUse(channel) {
  const recent = await channel.messages.fetch({ limit: 50 });
  const cutoff = Date.now() - 30 * 86400000;
  return recent.some(m => !m.author.bot && !m.system && m.createdTimestamp > cutoff);
}

async function removeWarning(guild, cfg) {
  if (!cfg?.messageId) return;
  const channel = guild.channels.cache.get(cfg.channelId);
  await channel?.messages.delete(cfg.messageId).catch(() => {});
}

// Posts the warning first and only then arms the trap. Throws if posting fails.
async function enable(client, guild, channel, { action, lang, logChannelId }) {
  const old = client.honeypot.get(guild.id);
  const sent = await channel.send(buildWarning(guild, { action, lang }));
  client.honeypot.set(guild.id, { enabled: true, channelId: channel.id, messageId: sent.id, action, lang, logChannelId });
  await removeWarning(guild, old);
}

async function disable(client, guild) {
  const old = { ...client.honeypot.get(guild.id) };
  client.honeypot.set(guild.id, { enabled: false, messageId: null });
  await removeWarning(guild, old);
}

// Checks everything and turns the honeypot on (or changes it). Shared by /honeypot and the dashboard.
// channel = null creates a new one. Returns { error, vars } or { channel, notes }.
async function setup(client, guild, { channel, action, lang, logChannelId }) {
  const me = guild.members.me;
  const cfg = client.honeypot.get(guild.id);
  const missing = [P.BanMembers, ...(channel ? [] : [P.ManageChannels])].filter(f => !me.permissions.has(f)).map(permName);
  if (missing.length) return { error: 'missingPerms', vars: { perms: missing.join(', ') } };

  if (channel) {
    if (channel.type !== ChannelType.GuildText) return { error: 'notText' };
    if ([guild.systemChannelId, guild.rulesChannelId, guild.publicUpdatesChannelId].includes(channel.id) || client.store.isTicketChannel(guild.id, channel.id))
      return { error: 'reserved' };
    const gaps = missingIn(channel);
    if (gaps.length) return { error: 'missingInChannel', vars: { channel: channel.name, perms: gaps.join(', ') } };
  }

  let created = null;
  try {
    const same = channel && cfg?.enabled && cfg.channelId === channel.id;
    if (channel && !same && await isInUse(channel)) return { error: 'inUse', vars: { channel: channel.name } };
    if (!channel) channel = created = await createChannel(guild);
    // Only the log channel changed: keep the warning that is already there.
    if (same && cfg.messageId && cfg.action === action && cfg.lang === lang) client.honeypot.set(guild.id, { logChannelId });
    else await enable(client, guild, channel, { action, lang, logChannelId });
  } catch (e) {
    logger.warn(`Honeypot setup failed in ${guild.id}: ${e.message}`);
    if (created) await created.delete('Honeypot setup failed').catch(() => {});
    return { error: 'failed' };
  }

  const notes = [];
  if (!channel.permissionsFor(guild.roles.everyone)?.has([P.ViewChannel, P.SendMessages])) notes.push('notPublic');
  if (me.roles.highest.position <= 1) notes.push('lowRole');
  return { channel, notes };
}

// The trap must never be active without its warning: post it again when it was deleted,
// and switch the honeypot off if that is not possible.
function onMessagesDeleted(client, guildId, ids) {
  const cfg = guildId && client.honeypot.get(guildId);
  if (!cfg?.enabled || !ids.includes(cfg.messageId) || reposting.has(guildId)) return;
  reposting.add(guildId);
  setTimeout(async () => {
    try {
      const now = client.honeypot.get(guildId);
      if (!now?.enabled || now.messageId !== cfg.messageId) return;
      const guild = client.guilds.cache.get(guildId);
      const channel = guild?.channels.cache.get(now.channelId);
      const sent = await channel.send(buildWarning(guild, now));
      client.honeypot.set(guildId, { messageId: sent.id });
    } catch (e) {
      logger.warn(`Honeypot in ${guildId} switched off, the warning could not be reposted: ${e.message}`);
      client.honeypot.set(guildId, { enabled: false, messageId: null });
    } finally { reposting.delete(guildId); }
  }, REPOST_DELAY_MS);
}

function onChannelDeleted(client, channel) {
  const cfg = channel.guildId && client.honeypot.get(channel.guildId);
  if (cfg?.channelId === channel.id) client.honeypot.set(channel.guildId, { enabled: false, channelId: null, messageId: null });
}

// "Kick" is a ban that is lifted right away, because only a ban also deletes the messages.
async function remove(guild, userId, action) {
  await guild.members.ban(userId, { reason: 'Honeypot: wrote in the trap channel', deleteMessageSeconds: DELETE_SECONDS });
  if (action === 'ban') return 'Banned';
  for (let attempt = 0; attempt < 3; attempt++) {
    try { await guild.members.unban(userId, 'Honeypot: kick only'); return 'Kicked'; }
    catch { await new Promise(r => setTimeout(r, 1500)); }
  }
  return 'Banned (lifting the ban failed, please unban manually)';
}

function logChannel(client, guild, cfg) {
  const logs = client.store.logChannels.get(guild.id) || {};
  const id = cfg.logChannelId || client.automod.get(guild.id).logChannelId || logs.kick || logs.ban;
  return id ? guild.channels.cache.get(id) : null;
}

async function log(client, message, cfg, outcome) {
  const channel = logChannel(client, message.guild, cfg);
  if (!channel?.isTextBased?.()) return;
  const text = (message.content || '').replace(/`/g, "'").slice(0, 900);
  const files = message.attachments.size ? `${text ? '\n' : ''}[${message.attachments.size} attachment(s)]` : '';
  const payload = { embeds: [{
    title: 'Honeypot Triggered',
    color: COLORS.error,
    fields: [
      { name: 'User', value: `${message.author} \`${message.author.tag}\` (\`${message.author.id}\`)`, inline: true },
      { name: 'Channel', value: `<#${cfg.channelId}>`, inline: true },
      { name: 'Action', value: outcome },
      { name: 'Message', value: `\`\`\`\n${text}${files || (text ? '' : '(no text)')}\n\`\`\`` }
    ],
    thumbnail: { url: message.author.displayAvatarURL() },
    timestamp: new Date().toISOString()
  }], allowedMentions: { parse: [] } };
  const sent = await channel.send(payload).catch(() => null);
  history.record({ guildId: message.guild.id, type: 'honeypot', channelId: channel.id, messageId: sent?.id, message: payload });
}

async function onMessage(client, message) {
  if (!message.inGuild() || message.author.bot || message.webhookId || !covers(client, message)) return;
  // Only messages someone actually wrote, not "X joined" or "X pinned a message".
  if (message.type !== MessageType.Default && message.type !== MessageType.Reply) return;

  const { guild, author } = message;
  const cfg = client.honeypot.get(guild.id);
  const drop = () => { botDeletes.mark(message.id, 'Honeypot'); return message.delete().catch(() => {}); };

  const member = message.member || await guild.members.fetch(author.id).catch(() => null);
  if (!member) return drop(); // already gone

  if (member.id === guild.ownerId || member.permissions.has(P.ManageMessages) || isPrivileged(member, client.store)) {
    await drop();
    const note = await message.channel.send({
      content: `${author}, ${TEXT[cfg.lang].staff}`, allowedMentions: { users: [author.id] }
    }).catch(() => null);
    if (note) setTimeout(() => note.delete().catch(() => {}), 8000);
    return;
  }

  const key = `${guild.id}:${author.id}`;
  if (handling.has(key)) return drop();
  handling.add(key);
  try {
    await drop();
    let outcome;
    if (!member.bannable) outcome = 'Only deleted the message. My role is too low or I am missing Ban Members';
    else {
      try {
        outcome = await remove(guild, author.id, cfg.action);
        client.honeypot.set(guild.id, { caught: cfg.caught + 1 });
      } catch (e) {
        logger.warn(`Honeypot could not remove ${author.id} in ${guild.id}: ${e.message}`);
        outcome = 'Only deleted the message, removing the user failed';
      }
    }
    await log(client, message, cfg, outcome);
  } finally {
    setTimeout(() => handling.delete(key), 5000).unref?.();
  }
}

module.exports = { covers, setup, disable, onMessage, onMessagesDeleted, onChannelDeleted, buildWarning };
