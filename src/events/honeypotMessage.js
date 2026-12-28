const { Events } = require('discord.js');
const honeypot = require('../honeypot/service');
const logger = require('../utils/logger');

module.exports = {
  name: Events.MessageCreate,
  async execute(client, message) {
    try { await honeypot.onMessage(client, message); }
    catch (e) { logger.error('Honeypot error:', e.message); }
  }
};
