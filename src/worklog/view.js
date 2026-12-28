const { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, escapeMarkdown } = require('discord.js');
const embeds = require('../utils/embeds');
const strings = require('./strings');

const PREVIEW_NAMES = 6;    // names shown per bullet point in the overview
const PAGE_CHARS = 3500;
const MESSAGE_CHARS = 1850;

// customId: worklog:<action>:<user>:<start s>:<end s>:<messages 0/1>:<lang>:<section>:<page>:<guild>:<channel>
// Ids are base 36 to stay under Discord's 100 character limit. channel is where "post" sends the list (0 = nowhere).
const pack = id => BigInt(id || 0).toString(36);
const unpack = s => [...s].reduce((n, c) => n * 36n + BigInt(parseInt(c, 36)), 0n).toString();
function makeId(action, r, section = '-', page = 0) {
  return ['worklog', action, pack(r.userId), r.start / 1000, r.end / 1000, r.withMessages ? 1 : 0, r.lang, section, page, pack(r.guildId), pack(r.channelId)].join(':');
}
function parseId(id) {
  const [, action, userId, start, end, msg, lang, section, page, guildId, channelId] = id.split(':');
  return {
    action, section, page: Number(page) || 0,
    params: { userId: unpack(userId), guildId: unpack(guildId), channelId: unpack(channelId), start: Number(start) * 1000, end: Number(end) * 1000, withMessages: msg === '1', lang: lang === 'de' ? 'de' : 'en' }
  };
}

const button = (id, label, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(id).setLabel(label.slice(0, 80)).setStyle(style);
const rows = buttons => {
  const out = [];
  for (let i = 0; i < buttons.length; i += 5) out.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + 5)));
  return out;
};
const esc = s => escapeMarkdown(String(s));

function bullet(group, t) {
  // Short preview: just the names, the exact changes are in the opened view.
  const names = group.items.slice(0, PREVIEW_NAMES).map(i => i.split(': ')[0]);
  const rest = group.items.length - names.length;
  return names.length ? `${group.text}: ${names.join(', ')}${rest > 0 ? ` ${t.more(rest)}` : ''}` : group.text;
}

function overview(r, { isPublic = false } = {}) {
  const t = strings[r.lang];
  const lines = [`${t.by} <@${r.userId}>`, `${t.period}: <t:${r.start / 1000}:f> bis <t:${r.end / 1000}:f>`.replace(' bis ', r.lang === 'de' ? ' bis ' : ' to ')];
  if (!r.sections.length) lines.push('', t.nothing);
  for (const s of r.sections) {
    lines.push('', `**${s.title}**`);
    for (const g of s.groups) lines.push(`- ${esc(bullet(g, t)).slice(0, 400)}`);
  }
  if (r.notes.length) lines.push('', ...r.notes.map(n => `-# ${n}`));
  let description = lines.join('\n');
  if (description.length > 4000) description = `${description.slice(0, 3990)}\n...`;

  const buttons = rows(r.sections.map(s => button(makeId('open', r, s.key), s.title, ButtonStyle.Primary)));
  if (!isPublic && r.sections.length) {
    const actions = [button(makeId('text', r), t.text)];
    if (r.channelId && r.channelId !== '0') actions.push(button(makeId('post', r), t.post));
    buttons.push(new ActionRowBuilder().addComponents(actions));
  }

  return {
    embeds: [embeds.custom({
      title: `${t.title}: ${r.guildName}`.slice(0, 250), description, color: embeds.COLORS.brand,
      footer: r.sections.length ? { text: t.details } : undefined
    })],
    components: buttons,
    allowedMentions: { parse: [] }
  };
}

function detailPages(section) {
  const pages = [''];
  const push = line => {
    if (pages.at(-1).length + line.length + 1 > PAGE_CHARS) pages.push('');
    pages[pages.length - 1] += `${line}\n`;
  };
  for (const g of section.groups) {
    push(`**${esc(g.text)}**`);
    for (const item of g.items) push(`- ${esc(item).slice(0, 1000)}`);
    push('');
  }
  return pages;
}

function detail(r, sectionKey, page) {
  const t = strings[r.lang];
  const section = r.sections.find(s => s.key === sectionKey);
  if (!section) return overview(r);
  const pages = detailPages(section);
  const p = Math.min(Math.max(page, 0), pages.length - 1);
  const buttons = [button(makeId('home', r), t.back)];
  if (pages.length > 1)
    buttons.push(
      button(makeId('open', r, sectionKey, p - 1), t.prev).setDisabled(p === 0),
      button(makeId('open', r, sectionKey, p + 1), t.next).setDisabled(p === pages.length - 1)
    );
  return {
    embeds: [embeds.custom({
      title: section.title, description: pages[p], color: embeds.COLORS.brand,
      footer: pages.length > 1 ? { text: t.page(p + 1, pages.length) } : undefined
    })],
    components: rows(buttons),
    allowedMentions: { parse: [] }
  };
}

// Text to forward: a short markdown list to copy plus a file with every detail.
// Returns message payloads; long lists are split over several messages.
function textMessages(r) {
  const t = strings[r.lang];
  const clean = s => esc(s).replace(/`/g, "'");
  const short = [`**${t.title}: ${clean(r.guildName)}**`];
  const full = [`${t.title}: ${r.guildName}`];
  for (const s of r.sections) {
    short.push('', `**${s.title}**`);
    full.push('', s.title.toUpperCase());
    for (const g of s.groups) {
      short.push(`- ${clean(bullet(g, t)).slice(0, 600)}`);
      full.push(`- ${g.text}`, ...g.items.map(i => `    - ${i}`));
    }
  }
  const chunks = [''];
  for (const line of short) {
    if (chunks.at(-1).length + line.length + 1 > MESSAGE_CHARS) chunks.push('');
    chunks[chunks.length - 1] += `${line}\n`;
  }
  const file = new AttachmentBuilder(Buffer.from(`\ufeff${full.join('\n')}\n`, 'utf8'), { name: 'worklog.txt' });
  return chunks.map((c, i) => ({
    content: `${i === 0 ? `${t.textHint}\n` : ''}\`\`\`\n${c.trim()}\n\`\`\``,
    files: i === chunks.length - 1 ? [file] : [],
    allowedMentions: { parse: [] }
  }));
}

module.exports = { overview, detail, textMessages, makeId, parseId };
