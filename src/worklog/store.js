const path = require('path');
const { readJson, writeJsonAtomic } = require('../utils/persistence');

const FILE = path.join(__dirname, '..', '..', 'worklog.json');
const MAX_COMMANDS = 300;

// Commands that only show information. They change nothing, so they don't belong in a worklog.
const INFO_ONLY = new Set([
  'worklog', 'baninfo', 'kickinfo', 'muteinfo', 'mutelist', 'warnings', 'modlist', 'loglist',
  'altcheck', 'altflags', 'verify', 'apply', 'logs'
]);
const TRACKED_CATEGORIES = new Set(['Moderation', 'Config', 'Security', 'Social', 'Applications', 'Polls']);

// One session per user and guild: { startedAt, endedAt, commands: [{ label, at }] }.
// The last finished session is kept so its report can be rebuilt after a restart.
class WorklogStore {
  constructor() {
    this.sessions = new Map(Object.entries(readJson(FILE)));
  }

  key(guildId, userId) { return `${guildId}:${userId}`; }
  get(guildId, userId) { return this.sessions.get(this.key(guildId, userId)) || null; }

  start(guildId, userId, startedAt) {
    this.sessions.set(this.key(guildId, userId), { startedAt, endedAt: null, commands: [] });
    this.save();
  }

  end(guildId, userId, endedAt) {
    const session = this.get(guildId, userId);
    if (!session || session.endedAt) return;
    session.endedAt = endedAt;
    this.save();
  }

  // Changes made through the bot are listed under the bot in Discord's audit log,
  // so while a session is running we note which commands the user ran.
  recordCommand(guildId, userId, command, options) {
    const session = this.get(guildId, userId);
    if (!session || session.endedAt || session.commands.length >= MAX_COMMANDS) return;
    if (INFO_ONLY.has(command.data.name) || !TRACKED_CATEGORIES.has(command.category)) return;
    let sub = null;
    try { sub = options.getSubcommand(false); } catch { /* command has no subcommands */ }
    session.commands.push({ label: `/${command.data.name}${sub ? ` ${sub}` : ''}`, at: Date.now() });
    this.save();
  }

  commandsBetween(guildId, userId, start, end) {
    return (this.get(guildId, userId)?.commands || []).filter(c => c.at >= start && c.at <= end);
  }

  save() { writeJsonAtomic(FILE, Object.fromEntries(this.sessions)); }

  purgeGuild(guildId) {
    let changed = false;
    for (const key of this.sessions.keys())
      if (key.startsWith(`${guildId}:`)) { this.sessions.delete(key); changed = true; }
    if (changed) this.save();
  }
}

module.exports = { WorklogStore };
