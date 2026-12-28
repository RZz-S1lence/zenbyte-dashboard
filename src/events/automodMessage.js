const { Events } = require('discord.js');
const automod = require('../automod/service');
const honeypot = require('../honeypot/service');
const logger = require('../utils/logger');

module.exports = {
  name: Events.MessageCreate,
  async execute(client, message) {
    if (honeypot.covers(client, message)) return; // handled by the honeypot
    try { await automod.onMessage(client, message); }
    catch (e) { logger.error('AutoMod error:', e.message); }
  }
};
