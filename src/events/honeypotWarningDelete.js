const { Events } = require('discord.js');
const honeypot = require('../honeypot/service');

module.exports = {
  name: Events.MessageDelete,
  execute(client, message) { honeypot.onMessagesDeleted(client, message.guildId, [message.id]); }
};
