const path = require('path');
const { readJson, writeJsonAtomic } = require('../utils/persistence');

const FILE = path.join(__dirname, '..', '..', 'honeypot.json');

// One honeypot per guild:
// { enabled, channelId, messageId, action: 'kick'|'ban', lang: 'de'|'en', logChannelId, caught }
class HoneypotStore {
  constructor() { this.configs = new Map(Object.entries(readJson(FILE))); }

  get(guildId) { return this.configs.get(guildId) || null; }

  set(guildId, patch) {
    const config = { enabled: false, channelId: null, messageId: null, action: 'kick', lang: 'en', logChannelId: null, caught: 0, ...this.get(guildId), ...patch };
    this.configs.set(guildId, config);
    this.save();
    return config;
  }

  save() { writeJsonAtomic(FILE, Object.fromEntries(this.configs)); }

  purgeGuild(guildId) { if (this.configs.delete(guildId)) this.save(); }
}

module.exports = { HoneypotStore };
