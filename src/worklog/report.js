const { AuditLogEvent: A, ChannelType, PermissionFlagsBits, PermissionsBitField, SnowflakeUtil } = require('discord.js');
const strings = require('./strings');
const logger = require('../utils/logger');

const MAX_AUDIT_PAGES = 30;      // 100 entries each
const MAX_MESSAGE_PAGES = 10;    // per channel, 100 messages each
const MAX_MESSAGE_CHANNELS = 60;

// Audit-log ranges for things that can be created, edited and deleted.
const OBJECTS = [
  { from: 10, to: 15, kind: 'channel', section: 'channels' },
  { from: 30, to: 32, kind: 'role', section: 'roles' },
  { from: 40, to: 42, kind: 'invite', section: 'other' },
  { from: 50, to: 52, kind: 'webhook', section: 'other' },
  { from: 60, to: 62, kind: 'emoji', section: 'emojis' },
  { from: 80, to: 82, kind: 'integration', section: 'other' },
  { from: 90, to: 92, kind: 'sticker', section: 'emojis' },
  { from: 100, to: 102, kind: 'event', section: 'other' },
  { from: 110, to: 112, kind: 'thread', section: 'channels' },
  { from: 130, to: 132, kind: 'sound', section: 'emojis' },
  { from: 140, to: 142, kind: 'automod', section: 'other' }
];
const OVERWRITES = new Set([A.ChannelOverwriteCreate, A.ChannelOverwriteUpdate, A.ChannelOverwriteDelete]);
const SECTION_ORDER = ['channels', 'roles', 'server', 'members', 'emojis', 'messages', 'other', 'commands'];

// Every audit-log entry the user made in the range, oldest first.
async function fetchEntries(guild, userId, start, end) {
  const entries = [];
  let before;
  for (let page = 0; page < MAX_AUDIT_PAGES; page++) {
    const logs = await guild.fetchAuditLogs({ user: userId, limit: 100, ...(before ? { before } : {}) });
    const batch = [...logs.entries.values()].sort((a, b) => b.createdTimestamp - a.createdTimestamp);
    for (const e of batch) if (e.createdTimestamp >= start && e.createdTimestamp <= end) entries.push(e);
    if (batch.length < 100 || batch.at(-1).createdTimestamp < start) return { entries: entries.reverse(), truncated: false };
    before = batch.at(-1).id;
  }
  return { entries: entries.reverse(), truncated: true };
}

// Counts the user's own messages per channel. Only counts, message text is never kept.
async function countMessages(guild, userId, start, end) {
  const counts = new Map();
  let truncated = false;
  const me = guild.members.me;
  const channels = [...guild.channels.cache.values()].filter(c =>
    c.isTextBased?.() && c.lastMessageId && SnowflakeUtil.timestampFrom(c.lastMessageId) >= start);
  if (channels.length > MAX_MESSAGE_CHANNELS) truncated = true;

  for (const channel of channels.slice(0, MAX_MESSAGE_CHANNELS)) {
    if (!channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory])) { truncated = true; continue; }
    let before = SnowflakeUtil.generate({ timestamp: end + 1 }).toString();
    try {
      for (let page = 0; ; page++) {
        if (page === MAX_MESSAGE_PAGES) { truncated = true; break; }
        const batch = [...(await channel.messages.fetch({ limit: 100, before, cache: false })).values()]
          .sort((a, b) => b.createdTimestamp - a.createdTimestamp);
        const mine = batch.filter(m => m.author?.id === userId && m.createdTimestamp >= start).length;
        if (mine) counts.set(channel.id, (counts.get(channel.id) || 0) + mine);
        if (batch.length < 100 || batch.at(-1).createdTimestamp < start) break;
        before = batch.at(-1).id;
      }
    } catch (e) {
      truncated = true;
      logger.debug(`Worklog could not read channel ${channel.id}:`, e.message);
    }
  }
  return { counts, truncated };
}

const plain = name => name.replace(/^@/, '');
const permWords = bits => new PermissionsBitField(BigInt(bits || 0)).toArray().map(p => p.replace(/([a-z])([A-Z])/g, '$1 $2'));

function permissionDiff(before, after) {
  const a = permWords(before), b = permWords(after);
  return [...b.filter(p => !a.includes(p)).map(p => `+${p}`), ...a.filter(p => !b.includes(p)).map(p => `-${p}`)].join(', ');
}

// Turns raw entries into sections: [{ key, title, groups: [{ text, items }] }].
// `text` is the short bullet point, `items` is what you see when you open it.
function buildSections({ guild, entries, messages, commands, lang }) {
  const t = strings[lang];
  const sections = new Map(SECTION_ORDER.map(k => [k, []]));
  const add = (section, text, items = []) => sections.get(section).push({ text, items });
  const noun = (kind, n) => `${n} ${t.nouns[kind][n === 1 ? 0 : 1]}`;

  const objects = new Map();
  const names = new Map(); // last known names, also for things that no longer exist
  const people = { kicked: new Set(), banned: new Set(), unbanned: new Set(), timeouts: new Set(), nicks: new Set(), bots: new Set() };
  const memberRoles = new Map();
  const serverChanges = new Map();
  const deletedMessages = new Map();
  let voice = 0, pruned = false, onboarding = false, cmdPerms = false, channelOrder = false, roleOrder = false, pins = 0;

  const userName = e => e.target?.username || guild.client.users.cache.get(e.targetId)?.username || t.unknown;
  const nameOf = id => guild.channels.cache.get(id)?.name || names.get(id) || t.unknown;
  const track = (map, c) => map.set(c.key, { old: map.has(c.key) ? map.get(c.key).old : c.old, new: c.new });

  for (const e of entries) {
    const changes = e.changes || [];
    const change = key => changes.find(c => c.key === key);
    const range = OBJECTS.find(o => e.action >= o.from && e.action <= o.to);

    if (range) {
      const id = e.targetId || change('code')?.new || change('code')?.old || e.id;
      const key = `${range.kind}:${id}`;
      if (!objects.has(key)) objects.set(key, { ...range, id, changes: new Map(), overwrites: new Set() });
      const o = objects.get(key);
      const name = change('name') || change('code');
      if (name) { o.name = name.new ?? name.old; names.set(id, o.name); }
      if (change('type')) o.type = change('type').new ?? change('type').old;
      if (OVERWRITES.has(e.action)) {
        const x = e.extra;
        o.overwrites.add(plain(x?.user?.username || x?.name || t.unknown));
      } else if (e.actionType === 'Create') { o.created = true; o.parent = change('parent_id')?.new; }
      else if (e.actionType === 'Delete') o.deleted = true;
      else {
        // An edit without readable changes still counts as an edit.
        o.edited = true;
        for (const c of changes) track(o.changes, c);
      }
      continue;
    }

    switch (e.action) {
      case A.GuildUpdate: for (const c of changes) track(serverChanges, c); break;
      case 16: channelOrder = true; break;
      case 33: roleOrder = true; break;
      case A.MemberKick: people.kicked.add(userName(e)); break;
      case A.MemberBanAdd: people.banned.add(userName(e)); break;
      case A.MemberBanRemove: people.unbanned.add(userName(e)); break;
      case A.BotAdd: people.bots.add(userName(e)); break;
      case A.MemberPrune: pruned = true; break;
      case A.MemberUpdate:
        if (change('communication_disabled_until')?.new) people.timeouts.add(userName(e));
        if (change('nick')) people.nicks.add(`${userName(e)}: ${change('nick').old || userName(e)} → ${change('nick').new || userName(e)}`);
        break;
      case A.MemberRoleUpdate: {
        const who = userName(e);
        if (!memberRoles.has(who)) memberRoles.set(who, new Map());
        const roles = memberRoles.get(who);
        for (const c of changes)
          for (const r of c.new || []) {
            // Given and taken away again (or the other way round) cancels out.
            const sign = c.key === '$add' ? '+' : '-';
            if (roles.has(r.name) && roles.get(r.name) !== sign) roles.delete(r.name);
            else roles.set(r.name, sign);
          }
        break;
      }
      case A.MemberMove: case A.MemberDisconnect: voice += Number(e.extra?.count) || 1; break;
      case A.MessageDelete: case A.MessageBulkDelete: {
        const id = e.action === A.MessageBulkDelete ? e.targetId : e.extra?.channel?.id;
        deletedMessages.set(id, (deletedMessages.get(id) || 0) + (Number(e.extra?.count) || 1));
        break;
      }
      case A.MessagePin: case A.MessageUnpin: pins++; break;
      case A.ApplicationCommandPermissionUpdate: cmdPerms = true; break;
      case A.OnboardingPromptCreate: case A.OnboardingPromptUpdate: case A.OnboardingPromptDelete:
      case A.OnboardingCreate: case A.OnboardingUpdate: onboarding = true; break;
      // AutoMod hits (143+) and voice statuses are not something the user "did" to the server.
    }
  }

  const describeChanges = map => {
    const out = new Set();
    for (const [key, c] of map) {
      if (String(c.old ?? '') === String(c.new ?? '') && typeof c.new !== 'object') continue; // changed back
      if (key === 'name') out.add(`${t.keys.name} (${c.old} → ${c.new})`);
      else if (key === 'permissions') { const d = permissionDiff(c.old, c.new); if (d) out.add(`${t.perms} (${d})`); }
      else if (key === 'parent_id' && c.new) out.add(`${t.keys.parent_id} (${nameOf(c.new)})`);
      else out.add(t.keys[key] || (key === 'position' ? t.position : t.other));
    }
    return [...out];
  };

  // Objects: created / edited / deleted / created and deleted again.
  const buckets = new Map();
  for (const o of objects.values()) {
    const cached = o.kind === 'channel' || o.kind === 'thread' ? guild.channels.cache.get(o.id)
      : o.kind === 'role' ? guild.roles.cache.get(o.id)
      : o.kind === 'emoji' ? guild.emojis.cache.get(o.id)
      : o.kind === 'sticker' ? guild.stickers.cache.get(o.id) : null;
    const type = cached?.type ?? o.type;
    const kind = o.kind === 'channel' && type === ChannelType.GuildCategory ? 'category' : o.kind;
    const name = cached?.name || o.name || t.unknown;
    // No leading @, so a copied list can never ping @everyone.
    let label = plain(name);
    if (kind === 'channel') {
      const isVoice = type === ChannelType.GuildVoice || type === ChannelType.GuildStageVoice;
      label = isVoice ? `${name} (Voice)` : `#${name}`;
    }

    const state = o.created && o.deleted ? 'temp' : o.created ? 'created' : o.deleted ? 'deleted' : 'changed';
    let sort = '';
    if (state === 'created' && kind === 'channel') {
      const parent = cached ? cached.parent?.name : o.parent && nameOf(o.parent);
      if (parent) { label += ` (${t.inCategory(parent)})`; sort = parent; }
    }
    if (state === 'changed') {
      const parts = describeChanges(o.changes);
      if (o.overwrites.size) parts.push(`${t.permsFor} ${[...o.overwrites].join(', ')}`);
      if (!parts.length && o.changes.size) continue; // everything was changed back
      if (parts.length) label += `: ${parts.join(', ')}`;
    }
    const key = `${o.section}|${kind}|${state}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({ label, sort });
  }
  for (const section of ['channels', 'roles', 'emojis', 'other'])
    for (const state of ['created', 'changed', 'deleted', 'temp'])
      for (const kind of ['category', 'channel', 'thread', 'role', 'emoji', 'sticker', 'sound', 'webhook', 'invite', 'automod', 'event', 'integration']) {
        const list = buckets.get(`${section}|${kind}|${state}`);
        if (!list) continue;
        list.sort((a, b) => a.sort.localeCompare(b.sort)); // stable: keeps the order inside a category
        add(section, `${noun(kind, list.length)} ${t.verbs[state]}`, kind === 'invite' ? [] : list.map(x => x.label)); // invite codes stay private
      }
  if (channelOrder) add('channels', t.channelOrder);
  if (roleOrder) add('roles', t.roleOrder);

  const settings = describeChanges(serverChanges);
  if (settings.length) add('server', t.serverSettings, settings);
  if (onboarding) add('server', t.onboarding);
  if (cmdPerms) add('server', t.cmdPerms);
  if (people.bots.size) add('server', t.bots(people.bots.size), [...people.bots]);

  for (const key of ['kicked', 'banned', 'unbanned', 'timeouts', 'nicks'])
    if (people[key].size) add('members', `${noun('member', people[key].size)} ${t[key]}`, [...people[key]]);
  const roleItems = [...memberRoles].filter(([, r]) => r.size)
    .map(([who, r]) => `${who}: ${[...r].map(([name, sign]) => `${sign}${name}`).join(', ')}`);
  if (roleItems.length) add('members', t.roleChanges(roleItems.length), roleItems);
  if (voice) add('members', t.voice(voice));
  if (pruned) add('members', t.pruned);

  const perChannel = map => [...map].sort((a, b) => b[1] - a[1]).map(([id, n]) => `#${nameOf(id)}: ${n}`);
  const sum = map => [...map.values()].reduce((a, b) => a + b, 0);
  if (messages.size) add('messages', t.written(sum(messages), messages.size), perChannel(messages));
  if (deletedMessages.size) add('messages', t.cleaned(sum(deletedMessages)), perChannel(deletedMessages));
  if (pins) add('messages', t.pins);

  if (commands.length) {
    const used = new Map();
    for (const c of commands) used.set(c.label, (used.get(c.label) || 0) + 1);
    add('commands', t.commandsUsed, [...used].map(([label, n]) => (n > 1 ? `${label} (${n}x)` : label)));
  }

  return SECTION_ORDER.filter(k => sections.get(k).length)
    .map(key => ({ key, title: t.sections[key], groups: sections.get(key) }));
}

// Finished reports are cached; the key holds everything needed to build one again.
const cache = new Map();
const CACHE_MAX = 100;

function getReport(client, guild, params) {
  const key = [guild.id, params.userId, params.start, params.end, params.withMessages, params.lang, params.channelId].join(':');
  if (cache.has(key)) return cache.get(key);
  const promise = createReport(client, guild, params);
  cache.set(key, promise);
  promise.catch(() => cache.delete(key));
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return promise;
}

async function createReport(client, guild, params) {
  const { userId, start, end, withMessages, lang } = params;
  const [audit, msgs, user] = await Promise.all([
    fetchEntries(guild, userId, start, end),
    withMessages ? countMessages(guild, userId, start, end) : { counts: new Map(), truncated: false },
    client.users.fetch(userId).catch(() => null)
  ]);
  const sections = buildSections({
    guild, lang, entries: audit.entries, messages: msgs.counts,
    commands: client.worklog.commandsBetween(guild.id, userId, start, end)
  });
  const notes = [];
  if (audit.truncated) notes.push(strings[lang].noteAudit);
  if (msgs.truncated) notes.push(strings[lang].noteMessages);
  return { ...params, guildName: guild.name, userName: user?.username || strings[lang].unknown, sections, notes };
}

module.exports = { getReport, buildSections, fetchEntries, countMessages };
