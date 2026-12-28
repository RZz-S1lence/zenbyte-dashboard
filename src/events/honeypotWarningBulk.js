const { Events } = require('discord.js');
const honeypot = require('../honeypot/service');

module.exports = {
  name: Events.MessageBulkDelete,
  execute(client, messages, channel) { honeypot.onMessagesDeleted(client, channel.guildId, [...messages.keys()]); }
};
