const { Events } = require('discord.js');
const honeypot = require('../honeypot/service');

module.exports = {
  name: Events.ChannelDelete,
  execute(client, channel) { honeypot.onChannelDeleted(client, channel); }
};
