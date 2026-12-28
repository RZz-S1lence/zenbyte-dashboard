// All worklog wording. Nouns are [singular, plural].
const de = {
  nouns: {
    channel: ['Channel', 'Channels'], category: ['Kategorie', 'Kategorien'], thread: ['Thread', 'Threads'],
    role: ['Rolle', 'Rollen'], emoji: ['Emoji', 'Emojis'], sticker: ['Sticker', 'Sticker'],
    sound: ['Sound', 'Sounds'], webhook: ['Webhook', 'Webhooks'], invite: ['Einladung', 'Einladungen'],
    automod: ['AutoMod-Regel', 'AutoMod-Regeln'], event: ['Event', 'Events'], integration: ['Integration', 'Integrationen'],
    member: ['Mitglied', 'Mitglieder'], message: ['Nachricht', 'Nachrichten']
  },
  verbs: { created: 'erstellt', deleted: 'gelöscht', changed: 'bearbeitet', temp: 'erstellt und wieder gelöscht' },
  sections: {
    channels: 'Channels', roles: 'Rollen', server: 'Server', members: 'Mitglieder',
    emojis: 'Emojis', messages: 'Nachrichten', other: 'Sonstiges', commands: 'ZenByte'
  },
  keys: {
    name: 'Name', topic: 'Beschreibung', nsfw: 'Altersbeschränkung', rate_limit_per_user: 'Slowmode', parent_id: 'Kategorie',
    bitrate: 'Bitrate', user_limit: 'Nutzerlimit', type: 'Typ', color: 'Farbe', colors: 'Farbe', hoist: 'getrennt anzeigen',
    mentionable: 'erwähnbar', icon_hash: 'Icon', unicode_emoji: 'Icon', description: 'Beschreibung', banner_hash: 'Banner',
    splash_hash: 'Einladungsbild', verification_level: 'Verifizierungsstufe', explicit_content_filter: 'Medienfilter',
    default_message_notifications: 'Benachrichtigungen', system_channel_id: 'Systemchannel', rules_channel_id: 'Regelchannel',
    public_updates_channel_id: 'Community-Updates-Channel', afk_channel_id: 'AFK-Channel', afk_timeout: 'AFK-Zeit',
    vanity_url_code: 'eigene Einladungs-URL', preferred_locale: 'Sprache', mfa_level: '2FA-Pflicht', owner_id: 'Inhaber',
    available_tags: 'Forum-Tags', locked: 'gesperrt', archived: 'archiviert', enabled: 'aktiviert', system_channel_flags: 'Systemnachrichten'
  },
  perms: 'Rechte', permsFor: 'Rechte für', position: 'Reihenfolge', other: 'Einstellungen', unknown: 'unbekannt',
  inCategory: n => `in ${n}`,
  kicked: 'gekickt', banned: 'gebannt', unbanned: 'entbannt', timeouts: 'getimeoutet', nicks: 'umbenannt',
  roleChanges: n => `Rollen von ${n} ${n === 1 ? 'Mitglied' : 'Mitgliedern'} geändert`,
  voice: n => `${n}x Mitglieder im Voice verschoben oder getrennt`,
  pruned: 'Inaktive Mitglieder entfernt', bots: n => `${n} ${n === 1 ? 'Bot' : 'Bots'} hinzugefügt`,
  serverSettings: 'Servereinstellungen geändert', onboarding: 'Onboarding eingerichtet', cmdPerms: 'Command-Rechte geändert',
  channelOrder: 'Channel-Reihenfolge geändert', roleOrder: 'Rollen-Reihenfolge geändert',
  written: (n, c) => `${n} ${n === 1 ? 'Nachricht' : 'Nachrichten'} in ${c} ${c === 1 ? 'Channel' : 'Channels'} geschrieben`,
  cleaned: n => `${n} fremde ${n === 1 ? 'Nachricht' : 'Nachrichten'} gelöscht`,
  pins: 'Nachrichten angepinnt oder gelöst', commandsUsed: 'Befehle über ZenByte benutzt',
  more: n => `und ${n} weitere`,
  title: 'Worklog', by: 'Von', period: 'Zeitraum', details: 'Unten auf einen Bereich klicken um alles genau zu sehen',
  nothing: 'In dem Zeitraum wurde nichts gefunden', page: (a, b) => `Seite ${a} von ${b}`,
  back: 'Übersicht', prev: 'Zurück', next: 'Weiter', text: 'Als Text', post: 'Im Server posten', posted: c => `Gepostet in ${c}`,
  textHint: 'Kopier den Text oder schick die Datei weiter',
  noteAudit: 'Sehr viele Änderungen, die ältesten fehlen evtl', noteMessages: 'Nicht alle Nachrichten konnten gezählt werden',
  started: 'Worklog gestartet. Wenn du fertig bist benutz worklog ende',
  running: t => `Es läuft schon ein Worklog seit ${t}. Beende ihn erst mit worklog ende`,
  noSession: 'Es läuft kein Worklog. Gib bei seit eine Startzeit an, zum Beispiel 06:20 oder 3h',
  badTime: 'Die Startzeit versteh ich nicht. Beispiele: 06:20, 3h oder 1d',
  tooOld: 'Discord speichert das Audit-Log nur 45 Tage',
  noPerm: 'ZenByte braucht das Recht Audit-Log einsehen, sonst seh ich nicht was du gemacht hast',
  noServer: 'Den Server find ich nicht, wähl einen aus der Liste',
  failed: 'Die Liste konnte nicht erstellt werden'
};
const en = {
  nouns: {
    channel: ['channel', 'channels'], category: ['category', 'categories'], thread: ['thread', 'threads'],
    role: ['role', 'roles'], emoji: ['emoji', 'emojis'], sticker: ['sticker', 'stickers'],
    sound: ['sound', 'sounds'], webhook: ['webhook', 'webhooks'], invite: ['invite', 'invites'],
    automod: ['AutoMod rule', 'AutoMod rules'], event: ['event', 'events'], integration: ['integration', 'integrations'],
    member: ['member', 'members'], message: ['message', 'messages']
  },
  verbs: { created: 'created', deleted: 'deleted', changed: 'edited', temp: 'created and deleted again' },
  sections: {
    channels: 'Channels', roles: 'Roles', server: 'Server', members: 'Members',
    emojis: 'Emojis', messages: 'Messages', other: 'Other', commands: 'ZenByte'
  },
  keys: {
    name: 'name', topic: 'topic', nsfw: 'age restriction', rate_limit_per_user: 'slowmode', parent_id: 'category',
    bitrate: 'bitrate', user_limit: 'user limit', type: 'type', color: 'color', colors: 'color', hoist: 'shown separately',
    mentionable: 'mentionable', icon_hash: 'icon', unicode_emoji: 'icon', description: 'description', banner_hash: 'banner',
    splash_hash: 'invite background', verification_level: 'verification level', explicit_content_filter: 'media filter',
    default_message_notifications: 'notifications', system_channel_id: 'system channel', rules_channel_id: 'rules channel',
    public_updates_channel_id: 'community updates channel', afk_channel_id: 'AFK channel', afk_timeout: 'AFK timeout',
    vanity_url_code: 'vanity URL', preferred_locale: 'language', mfa_level: '2FA requirement', owner_id: 'owner',
    available_tags: 'forum tags', locked: 'locked', archived: 'archived', enabled: 'enabled', system_channel_flags: 'system messages'
  },
  perms: 'permissions', permsFor: 'permissions for', position: 'order', other: 'settings', unknown: 'unknown',
  inCategory: n => `in ${n}`,
  kicked: 'kicked', banned: 'banned', unbanned: 'unbanned', timeouts: 'timed out', nicks: 'renamed',
  roleChanges: n => `Roles changed for ${n} ${n === 1 ? 'member' : 'members'}`,
  voice: n => `Moved or disconnected members in voice ${n}x`,
  pruned: 'Inactive members pruned', bots: n => `${n} ${n === 1 ? 'bot' : 'bots'} added`,
  serverSettings: 'Server settings changed', onboarding: 'Onboarding set up', cmdPerms: 'Command permissions changed',
  channelOrder: 'Channel order changed', roleOrder: 'Role order changed',
  written: (n, c) => `${n} ${n === 1 ? 'message' : 'messages'} written in ${c} ${c === 1 ? 'channel' : 'channels'}`,
  cleaned: n => `${n} ${n === 1 ? 'message' : 'messages'} by others deleted`,
  pins: 'Messages pinned or unpinned', commandsUsed: 'Commands used through ZenByte',
  more: n => `and ${n} more`,
  title: 'Worklog', by: 'By', period: 'Period', details: 'Click a section below to see everything in detail',
  nothing: 'Nothing was found in this period', page: (a, b) => `Page ${a} of ${b}`,
  back: 'Overview', prev: 'Back', next: 'Next', text: 'As text', post: 'Post in server', posted: c => `Posted in ${c}`,
  textHint: 'Copy the text or forward the file',
  noteAudit: 'Very many changes, the oldest ones may be missing', noteMessages: 'Not all messages could be counted',
  started: 'Worklog started. Use worklog ende when you are done',
  running: t => `A worklog has been running since ${t}. End it first with worklog ende`,
  noSession: 'No worklog is running. Enter a start time in since, for example 06:20 or 3h',
  badTime: 'I do not understand that start time. Examples: 06:20, 3h or 1d',
  tooOld: 'Discord only keeps the audit log for 45 days',
  noPerm: 'ZenByte needs the View Audit Log permission to see what you did',
  noServer: 'Server not found, pick one from the list',
  failed: 'The list could not be created'
};
module.exports = { de, en };
