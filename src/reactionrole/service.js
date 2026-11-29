const { PermissionFlagsBits } = require('discord.js');
const logger = require('../utils/logger');
const { reactArg, emojiMatches, parseEmoji, DEFAULT_COLOR } = require('./config');

// Real unicode emoji (incl. flags and keycaps like 1️⃣).
const UNICODE_EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[#*0-9]\uFE0F?\u20E3)/u;

// Turns what the user typed into something the bot can actually react with.
// Accepts a unicode emoji, a custom emoji tag (<:name:id>), a server emoji
// name (:name: or name) or a server emoji ID. Returns the parsed emoji or
// { error } with a readable reason.
function resolveEmoji(guild, input) {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw) return { error: 'An emoji is missing.' };
  const parsed = parseEmoji(raw);
  if (parsed.id) return parsed;

  // Server emoji by ID or by name (":name:" or "name").
  const byId = /^\d{16,20}$/.test(raw) ? guild.emojis.cache.get(raw) : null;
  const name = raw.replace(/^:|:$/g, '').toLowerCase();
  const found = byId || guild.emojis.cache.find(e => e.name?.toLowerCase() === name);
  if (found) return { emoji: found.toString(), id: found.id, name: found.name, animated: !!found.animated };

  if (UNICODE_EMOJI.test(raw)) return parsed;
  return { error: `"${raw}" is not an emoji I can use. Paste the emoji itself (Win + . opens the emoji picker) or use an emoji from this server.` };
}

// Builds the message payload for a bot-managed panel (embed or plain text).
function buildPanel(menu, guild) {
  const lines = menu.mappings.map(m => {
    const role = guild.roles.cache.get(m.roleId);
    return `${m.emoji} — ${role ? role.toString() : '*(deleted role)*'}`;
  });
  const body = lines.length ? lines.join('\n') : '*No roles configured yet.*';

  if (menu.embed) {
    const color = parseInt((menu.color || DEFAULT_COLOR).slice(1), 16);
    return {
      embeds: [{
        title: menu.title || '🎭 Reaction Roles',
        description: (menu.description ? `${menu.description}\n\n` : '') + body,
        color
      }],
      allowedMentions: { parse: [] }
    };
  }

  const header = (menu.title ? `**${menu.title}**\n` : '') + (menu.description ? `${menu.description}\n\n` : '');
  return { content: header + body, allowedMentions: { parse: [] } };
}

// Posts (managed) or fetches (existing) the panel message, then makes sure the
// bot has reacted with every configured emoji. Mutates menu.messageId when it
// posts a fresh managed message. Returns { message } or { error }.
async function syncPanel(client, guild, menu) {
  const channel = guild.channels.cache.get(menu.channelId);
  if (!channel || typeof channel.send !== 'function')
    return { error: 'That channel no longer exists or is not a text channel.' };

  let message = null;
  if (menu.messageId) message = await channel.messages.fetch(menu.messageId).catch(() => null);

  if (menu.managed) {
    const payload = buildPanel(menu, guild);
    if (message) {
      await message.edit(payload).catch(() => {});
    } else {
      message = await channel.send(payload).catch(e => { logger.debug?.(`RR post failed: ${e.message}`); return null; });
      if (message) menu.messageId = message.id;
    }
  } else if (!message) {
    return { error: 'I could not find that message. Check the message ID and that it is in that channel.' };
  }

  if (!message) return { error: 'I could not post the panel. Check that I can send messages in that channel.' };

  // The bot reacts with every configured emoji so members can just click them.
  // Only counts reactions that are the bot's own (r.me), otherwise a member's
  // reaction would make the bot skip that emoji.
  const warnings = [];
  const perms = channel.permissionsFor(guild.members.me);
  const missing = [];
  if (perms && !perms.has(PermissionFlagsBits.AddReactions)) missing.push('Add Reactions');
  if (perms && !perms.has(PermissionFlagsBits.ReadMessageHistory)) missing.push('Read Message History');
  if (perms && !perms.has(PermissionFlagsBits.ManageMessages))
    warnings.push(`I'm missing Manage Messages in ${channel}, so I can't remove reactions that aren't part of the panel${menu.mode === 'unique' ? ' or swap reactions in unique mode' : ''}.`);
  if (missing.length) {
    warnings.push(`I can't add the reactions in ${channel} because I'm missing: ${missing.join(', ')}.`);
  } else {
    for (const m of menu.mappings) {
      const has = message.reactions.cache.some(r => r.me && emojiMatches(m, r.emoji));
      if (has) continue;
      try { await message.react(reactArg(m)); }
      catch (e) {
        logger.debug?.(`RR react failed for ${m.emoji}: ${e.message}`);
        warnings.push(e.code === 10014
          ? `${m.emoji} could not be added. It's from a server I'm not in or it was deleted.`
          : `${m.emoji} could not be added: ${e.message}`);
      }
    }
  }

  return { message, warnings };
}

// Removes the bot's reaction for a mapping that was just deleted (best effort).
async function removeReaction(client, guild, menu, mapping) {
  if (!menu.messageId) return;
  const channel = guild.channels.cache.get(menu.channelId);
  const message = channel && await channel.messages.fetch(menu.messageId).catch(() => null);
  if (!message) return;
  const reaction = message.reactions.cache.find(r => emojiMatches(mapping, r.emoji));
  if (reaction) await reaction.remove().catch(() => {});
}

// Reaction events for the same member on the same panel run one after another.
// Without this, fast clicking in unique mode let two handlers overlap and undo
// each other (role removed but reaction left, or the other way round).
const queues = new Map(); // `${messageId}:${userId}` -> Promise
// Reactions the bot removes itself during unique cleanup. Their remove events
// are ignored, the roles were already handled.
const selfRemoved = new Set(); // `${messageId}:${userId}:${emojiKey}`
const emojiKey = e => e.id || e.name;
// Last emoji each member clicked per panel, set the moment the event arrives.
// In unique mode an older click that is still queued gets skipped, and the
// cleanup never removes the reaction of the newest click.
const latestPick = new Map(); // `${messageId}:${userId}` -> emojiKey

function handleReaction(client, reaction, user, added) {
  if (user.bot) return Promise.resolve();
  const key = `${reaction.message.id}:${user.id}`;
  if (added) latestPick.set(key, emojiKey(reaction.emoji));
  const prev = queues.get(key) || Promise.resolve();
  const run = prev.then(() => processReaction(client, reaction, user, added))
    .catch(e => logger.debug?.(`RR handler failed: ${e.message}`));
  queues.set(key, run);
  run.then(() => { if (queues.get(key) === run) { queues.delete(key); latestPick.delete(key); } });
  return run;
}

async function processReaction(client, reaction, user, added) {
  const message = reaction.message;
  const guild = message.guild;
  if (!guild) return;

  if (!added) {
    const k = `${message.id}:${user.id}:${emojiKey(reaction.emoji)}`;
    if (selfRemoved.delete(k)) return;
  }

  const menu = client.reactionroles.findByMessage(guild.id, message.id);
  if (!menu) return;

  const mapping = menu.mappings.find(m => emojiMatches(m, reaction.emoji));
  if (!mapping) {
    // Emoji that isn't on the panel: take it off again so the panel stays clean.
    // Needs Manage Messages in that channel.
    if (added) await reaction.users.remove(user.id).catch(e => logger.debug?.(`RR could not remove foreign reaction: ${e.message}`));
    return;
  }

  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member) return;

  const role = guild.roles.cache.get(mapping.roleId);
  if (!role) return;

  const me = guild.members.me;
  if (me && role.position >= me.roles.highest.position) {
    logger.debug?.(`RR: cannot assign ${role.name}; it is above my top role.`);
    return;
  }

  // Decide whether this event should grant or remove the role, per mode.
  const grant  = (added  && (menu.mode === 'normal' || menu.mode === 'unique' || menu.mode === 'verify'))
              || (!added && menu.mode === 'reversed');
  const revoke = (!added && (menu.mode === 'normal' || menu.mode === 'unique'))
              || (added  && menu.mode === 'reversed');

  // Unique mode: swap to the new role in one request so the member never ends
  // up with two colors or none.
  if (added && grant && menu.mode === 'unique') {
    const pickKey = `${message.id}:${user.id}`;
    const latest = latestPick.get(pickKey);
    if (latest && latest !== emojiKey(reaction.emoji)) return; // a newer click is queued, that one wins
    const otherRoleIds = new Set(menu.mappings.filter(o => o.roleId !== mapping.roleId).map(o => o.roleId));
    const hadOthers = member.roles.cache.filter(r => otherRoleIds.has(r.id));
    const next = member.roles.cache.filter(r => !otherRoleIds.has(r.id) && r.id !== guild.id).map(r => r.id);
    if (!next.includes(role.id)) next.push(role.id);
    try {
      if (hadOthers.size || !member.roles.cache.has(role.id)) await member.roles.set(next, 'Reaction role (unique)');
    } catch (e) {
      logger.debug?.(`RR unique swap failed for ${member.user.tag}: ${e.message}`);
      return;
    }

    // Take back only the reactions the member actually has (cached reactors or a
    // role from that emoji), instead of calling the API for every emoji.
    for (const other of menu.mappings) {
      if (other === mapping || other.roleId === mapping.roleId) continue;
      const r = message.reactions.cache.find(x => emojiMatches(other, x.emoji));
      if (!r || emojiKey(r.emoji) === latestPick.get(pickKey)) continue;
      const reacted = r.users.cache.has(user.id) || hadOthers.has(other.roleId);
      if (!reacted) continue;
      const k = `${message.id}:${user.id}:${emojiKey(r.emoji)}`;
      selfRemoved.add(k);
      setTimeout(() => selfRemoved.delete(k), 15000);
      await r.users.remove(user.id).catch(() => selfRemoved.delete(k));
    }
    return;
  }

  try {
    if (grant && !member.roles.cache.has(role.id)) await member.roles.add(role, 'Reaction role');
    if (revoke && member.roles.cache.has(role.id)) await member.roles.remove(role, 'Reaction role');
  } catch (e) {
    logger.debug?.(`RR role change failed for ${member.user.tag}: ${e.message}`);
  }
}

module.exports = { resolveEmoji, buildPanel, syncPanel, removeReaction, handleReaction };
