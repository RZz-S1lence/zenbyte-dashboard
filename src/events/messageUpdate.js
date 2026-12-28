const { Events } = require('discord.js');
const { sendLog } = require('../utils/audit');

module.exports = {
  name: Events.MessageUpdate,
  async execute(client, oldMessage, newMessage) {
    if (!oldMessage.guild) return;
    if (newMessage.partial) newMessage = await newMessage.fetch().catch(() => null);
    // Check the new message: for older messages that are no longer cached the old one has no author.
    if (!newMessage?.author || newMessage.author.bot || newMessage.webhookId) return;
    if (oldMessage.partial) {
      // The old text is unknown, so only log real edits, not link previews or pins.
      if (!newMessage.editedTimestamp || Date.now() - newMessage.editedTimestamp > 30_000) return;
    } else if (oldMessage.content === newMessage.content) return;
    if (client.store.isTicketChannel(oldMessage.guild.id, oldMessage.channel.id)) return;
    await sendLog(client, oldMessage.guild, 'messageedit', {
      title: 'Message Edited',
      color: 0xFEE75C,
      fields: [
        { name: 'Author', value: `${newMessage.author} (\`${newMessage.author.id}\`)`, inline: true },
        { name: 'Channel', value: `${newMessage.channel}`, inline: true },
        { name: 'Before', value: oldMessage.content?.substring(0, 1024) || (oldMessage.partial ? '*Unknown (older message)*' : '*Empty*'), inline: false },
        { name: 'After', value: newMessage.content?.substring(0, 1024) || '*Empty*', inline: false },
        { name: 'Jump', value: `[Go to Message](${newMessage.url})`, inline: true }
      ],
      timestamp: new Date()
    });
  }
};
