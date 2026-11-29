const {
    Client,
    GatewayIntentBits,
    Events,
    SlashCommandBuilder,
    REST,
    Routes,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    AttachmentBuilder,
    PermissionFlagsBits
} = require('discord.js');

const fs = require('node:fs');
const path = require('node:path');

// Create the bot
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ]
});

// Channel IDs
const WELCOME_CHANNEL_ID = '1567917367474786505';
const WELCOME_IMAGE_PATH = path.join(__dirname, 'welcome-banner.jpeg');
const GOODBYE_CHANNEL_ID = '1568745578714763356';
const HR_CHANNEL_ID = '1521898088632160336';


// Birthday records are stored locally. Only month and day are collected (no birth year).
const BIRTHDAY_CHANNEL_ID = '1571139784397557900'; // Channel for the registration panel only; no birthday announcements are posted here.
const BIRTHDAY_OWNER_USER_ID = '1508397516704714782'; // Only this user receives private birthday reminders.
const BIRTHDAYS_FILE = path.join(__dirname, 'birthdays.json');

function loadBirthdays() {
    try {
        return fs.existsSync(BIRTHDAYS_FILE)
            ? JSON.parse(fs.readFileSync(BIRTHDAYS_FILE, 'utf8'))
            : {};
    } catch (error) {
        console.error('Could not read birthdays.json:', error);
        return {};
    }
}

const birthdays = loadBirthdays();

function saveBirthdays() {
    fs.writeFileSync(BIRTHDAYS_FILE, JSON.stringify(birthdays, null, 2));
}

function birthdayDateKey(month, day) {
    return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getUpcomingBirthdays() {
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia' }));
    const year = now.getFullYear();
    const today = new Date(year, now.getMonth(), now.getDate());
    return Object.entries(birthdays)
        .filter(([, entry]) => entry.public !== false)
        .map(([userId, entry]) => {
            let next = new Date(year, entry.month - 1, entry.day);
            if (next < today) next = new Date(year + 1, entry.month - 1, entry.day);
            return { userId, entry, next, days: Math.round((next - today) / 86400000) };
        })
        .sort((a, b) => a.days - b.days)
        .slice(0, 10);
}

async function checkBirthdays() {
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const month = now.getMonth() + 1;
    const day = now.getDate();
    const year = now.getFullYear();

    for (const [userId, entry] of Object.entries(birthdays)) {
        if (entry.month !== month || entry.day !== day || entry.public === false || entry.lastNotifiedYear === year) continue;

        try {
            const owner = await client.users.fetch(BIRTHDAY_OWNER_USER_ID);
            await owner.send(`🎂 Birthday reminder! **${entry.displayName || `<@${userId}>`}** (${userId}) has their birthday today. You can wish them yourself!`);
            entry.lastNotifiedYear = year;
            saveBirthdays();
        } catch (error) {
            // Do not mark it as sent if the DM fails; the bot will retry on the next check.
            console.error(`Could not send the private birthday reminder for ${userId}:`, error);
        }
    }
}

// Server ID used to register commands immediately in this server
const GUILD_ID = '1511874678019325992';

// Applications are saved in a local JSON file so a restart doesn't erase them.
const APPLICATIONS_FILE = path.join(__dirname, 'applications.json');

function loadApplications() {
    try {
        if (!fs.existsSync(APPLICATIONS_FILE)) {
            return {};
        }

        return JSON.parse(fs.readFileSync(APPLICATIONS_FILE, 'utf8'));
    } catch (error) {
        console.error('Could not read applications.json:', error);
        return {};
    }
}

let applications = loadApplications();

function saveApplications() {
    fs.writeFileSync(
        APPLICATIONS_FILE,
        JSON.stringify(applications, null, 2)
    );
}

function hasPendingApplication(userId) {
    return Object.values(applications).some(
        application =>
            application.userId === userId &&
            application.status === 'pending'
    );
}

// Ticket system
const TICKET_PANEL_CHANNEL_ID = '1571139607397924924';
const TICKET_STAFF_ROLE_IDS = [
    '1521868614389731369', // Admin
    '1571180292729995375', // Head Mod
    '1521868255038279722', // Mod
    '1530965357119013089'  // Community Helper
];
const TICKETS_FILE = path.join(__dirname, 'tickets.json');
const TICKET_CATEGORY_NAME = '🎫 TICKETS';
const TICKET_LOG_CHANNEL_NAME = 'ticket-logs';

function loadTickets() {
    try {
        return fs.existsSync(TICKETS_FILE)
            ? JSON.parse(fs.readFileSync(TICKETS_FILE, 'utf8'))
            : {};
    } catch (error) {
        console.error('Could not read tickets.json:', error);
        return {};
    }
}
let tickets = loadTickets();
function saveTickets() {
    fs.writeFileSync(TICKETS_FILE, JSON.stringify(tickets, null, 2));
}
function isTicketStaff(member) {
    return Boolean(member?.roles?.cache?.some(role => TICKET_STAFF_ROLE_IDS.includes(role.id)));
}
async function getOrCreateTicketCategory(guild) {
    let category = guild.channels.cache.find(
        channel => channel.type === 4 && channel.name === TICKET_CATEGORY_NAME
    );
    if (!category) {
        category = await guild.channels.create({
            name: TICKET_CATEGORY_NAME,
            type: 4,
            permissionOverwrites: [
                { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
                ...TICKET_STAFF_ROLE_IDS.map(id => ({
                    id,
                    allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
                        PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages]
                })),
                { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel,
                    PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory,
                    PermissionFlagsBits.ManageChannels, PermissionFlagsBits.AttachFiles,
                    PermissionFlagsBits.EmbedLinks] }
            ]
        });
    }
    return category;
}
async function getOrCreateTicketLogs(guild, category) {
    let channel = guild.channels.cache.find(
        item => item.name === TICKET_LOG_CHANNEL_NAME && item.parentId === category.id
    );
    if (!channel) {
        channel = await guild.channels.create({
            name: TICKET_LOG_CHANNEL_NAME,
            type: 0,
            parent: category.id,
            permissionOverwrites: [
                { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
                ...TICKET_STAFF_ROLE_IDS.map(id => ({
                    id,
                    allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
                        PermissionFlagsBits.ReadMessageHistory]
                })),
                { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel,
                    PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory,
                    PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] }
            ]
        });
    }
    return channel;
}
function ticketControls(ticketId, claimed = false, closed = false) {
    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`ticket_claim:${ticketId}`)
                .setLabel(claimed ? 'Claimed' : 'Claim Ticket')
                .setStyle(ButtonStyle.Success).setDisabled(claimed || closed),
            new ButtonBuilder().setCustomId(`ticket_add:${ticketId}`)
                .setLabel('Add User').setStyle(ButtonStyle.Secondary).setDisabled(closed),
            new ButtonBuilder().setCustomId(`ticket_transfer:${ticketId}`)
                .setLabel('Transfer').setStyle(ButtonStyle.Secondary).setDisabled(closed),
            new ButtonBuilder().setCustomId(`ticket_close:${ticketId}`)
                .setLabel('Close Ticket').setStyle(ButtonStyle.Danger).setDisabled(closed)
        )
    ];
}
async function sendTicketTranscript(channel, logChannel, ticket) {
    const messages = [];
    let before;
    for (let page = 0; page < 10; page++) {
        const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
        if (!batch.size) break;
        messages.push(...batch.values());
        before = batch.last().id;
        if (batch.size < 100) break;
    }
    messages.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    const transcript = messages.map(m =>
        `[${new Date(m.createdTimestamp).toISOString()}] ${m.author.tag}: ${m.content || '[attachment/embed]'}` +
        (m.attachments.size ? ` | Attachments: ${[...m.attachments.values()].map(a => a.url).join(', ')}` : '')
    ).join('\n');
    const fileName = `ticket-${ticket.ownerId}-${Date.now()}.txt`;
    await logChannel.send({
        content: `Transcript for **${channel.name}** — opened by <@${ticket.ownerId}>`,
        files: [{ attachment: Buffer.from(transcript || 'No messages recorded.', 'utf8'), name: fileName }]
    });
}

// Register the /apply command in your server.
async function registerCommands() {
    const commands = [
        new SlashCommandBuilder()
            .setName('apply')
            .setDescription('Apply to join the Screw Social Anxiety staff team.')
            .toJSON(),
        new SlashCommandBuilder()
            .setName('ticket-panel')
            .setDescription('Post the support ticket panel.')
            .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
            .toJSON(),
        new SlashCommandBuilder()
            .setName('birthday-panel')
            .setDescription('Post the birthday registration panel.')
            .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
            .toJSON()
    ];

    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

    await rest.put(
        Routes.applicationGuildCommands(client.user.id, GUILD_ID),
        { body: commands }
    );

    console.log('Slash commands registered!');
}

function createReviewButtons(applicationId) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`application_accept:${applicationId}`)
            .setLabel('Accept')
            .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(`application_reject:${applicationId}`)
            .setLabel('Reject')
            .setStyle(ButtonStyle.Danger)
    );
}

// When the bot comes online
client.once(Events.ClientReady, async (readyClient) => {
    console.log(`Bot is online as ${readyClient.user.tag}!`);

    try {
        await registerCommands();
        await checkBirthdays();
        setInterval(checkBirthdays, 60 * 60 * 1000);
    } catch (error) {
        console.error('Could not register /apply:', error);
    }

});

// When someone joins
client.on(Events.GuildMemberAdd, async (member) => {
    console.log(`WELCOME EVENT: ${member.user.tag} joined!`);

    try {
        const channel = await member.guild.channels.fetch(WELCOME_CHANNEL_ID);

        if (!channel || !channel.isTextBased()) {
            console.error('Welcome channel not found!');
            return;
        }

        const welcomeEmbed = new EmbedBuilder()
            .setColor(0xD8C9B8)
            .setDescription(
                `Hey ${member}! Welcome to **Screw Social Anxiety**! 💜\n\nWe're glad you're here. Introduce yourself, explore the channels, and make yourself at home. ✨`
            );

        const files = [];
        if (fs.existsSync(WELCOME_IMAGE_PATH)) {
            const welcomeImage = new AttachmentBuilder(WELCOME_IMAGE_PATH, {
                name: 'welcome-banner.jpeg'
            });
            files.push(welcomeImage);
            welcomeEmbed.setImage('attachment://welcome-banner.jpeg');
        } else {
            console.error('Welcome image not found:', WELCOME_IMAGE_PATH);
        }

        await channel.send({ embeds: [welcomeEmbed], files });

        console.log('Welcome message sent!');
    } catch (error) {
        console.error('Welcome message failed:', error);
    }
});

// When someone leaves
client.on(Events.GuildMemberRemove, async (member) => {
    console.log(`GOODBYE EVENT: ${member.user.tag} left!`);

    try {
        const channel = await member.guild.channels.fetch(GOODBYE_CHANNEL_ID);

        if (!channel || !channel.isTextBased()) {
            console.error('Goodbye channel not found!');
            return;
        }

        await channel.send(
            `Dang, ${member.user.username} has left us. 🥺 You broke Autumn's heart! 💔

We hope you had a lovely time at **Screw Social Anxiety**. You'll always be welcome back! 💜`
        );

        console.log('Goodbye message sent!');
    } catch (error) {
        console.error('Goodbye message failed:', error);
    }
});

// /apply and application review interactions
client.on(Events.InteractionCreate, async (interaction) => {
    try {
        // Post the birthday panel in the configured announcement channel.
        if (interaction.isChatInputCommand() && interaction.commandName === 'birthday-panel') {
            if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
                await interaction.reply({ content: 'Only administrators can post the birthday panel.', ephemeral: true });
                return;
            }
            const channel = await client.channels.fetch(BIRTHDAY_CHANNEL_ID).catch(() => null);
            if (!channel || !channel.isTextBased()) {
                await interaction.reply({ content: 'I could not find the configured birthday channel.', ephemeral: true });
                return;
            }
            const embed = new EmbedBuilder()
                .setColor(0xF59E0B)
                .setTitle('🎂 Server Birthdays')
                .setDescription('Want your birthday on the server calendar? Add your month and day below. No birth year needed!\\n\\nYou can also check upcoming birthdays or remove your birthday whenever you want. The bot will announce birthdays here, but it will **not** wish anyone happy birthday — that part is for the members. 💜')
                .setFooter({ text: 'Screw Social Anxiety • Your birthday, your choice' });
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('birthday_register').setLabel('Set / Update Birthday').setEmoji('🎂').setStyle(ButtonStyle.Primary),
                new ButtonBuilder().setCustomId('birthday_upcoming').setLabel('Upcoming Birthdays').setEmoji('📅').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('birthday_remove').setLabel('Remove Birthday').setEmoji('🗑️').setStyle(ButtonStyle.Danger)
            );
            await channel.send({ embeds: [embed], components: [row] });
            await interaction.reply({ content: 'Birthday panel posted! 🎂', ephemeral: true });
            return;
        }

        if (interaction.isButton() && interaction.customId === 'birthday_register') {
            const modal = new ModalBuilder().setCustomId('birthday_modal').setTitle('Add your birthday');
            const month = new TextInputBuilder().setCustomId('birthday_month').setLabel('Birth month (1–12)').setStyle(TextInputStyle.Short).setPlaceholder('e.g. 6').setRequired(true).setMaxLength(2);
            const day = new TextInputBuilder().setCustomId('birthday_day').setLabel('Birth day (1–31)').setStyle(TextInputStyle.Short).setPlaceholder('e.g. 9').setRequired(true).setMaxLength(2);
            modal.addComponents(new ActionRowBuilder().addComponents(month), new ActionRowBuilder().addComponents(day));
            await interaction.showModal(modal);
            return;
        }

        if (interaction.isModalSubmit() && interaction.customId === 'birthday_modal') {
            const month = Number(interaction.fields.getTextInputValue('birthday_month'));
            const day = Number(interaction.fields.getTextInputValue('birthday_day'));
            const valid = Number.isInteger(month) && Number.isInteger(day) &&
                month >= 1 && month <= 12 && day >= 1 &&
                day <= new Date(2000, month, 0).getDate();
            if (!valid) {
                await interaction.reply({ content: 'That date does not look valid. Please enter a real month and day (for example, 6 and 9).', ephemeral: true });
                return;
            }
            birthdays[interaction.user.id] = { month, day, public: true, lastNotifiedYear: birthdays[interaction.user.id]?.lastNotifiedYear || null };
            saveBirthdays();
            await interaction.reply({ content: 'Your birthday has been saved! 🎂 You can remove it any time using the panel.', ephemeral: true });
            return;
        }

        if (interaction.isButton() && interaction.customId === 'birthday_upcoming') {
            const upcoming = getUpcomingBirthdays();
            const description = upcoming.length
                ? upcoming.map(item => `• <@${item.userId}> — ${item.entry.day}/${item.entry.month} (${item.days === 0 ? 'today' : item.days === 1 ? 'tomorrow' : `in ${item.days} days`})`).join('\\n')
                : 'No birthdays have been registered yet!';
            await interaction.reply({ content: `**Upcoming birthdays**\\n${description}`, ephemeral: true });
            return;
        }

        if (interaction.isButton() && interaction.customId === 'birthday_remove') {
            if (!birthdays[interaction.user.id]) {
                await interaction.reply({ content: 'You have not registered a birthday yet.', ephemeral: true });
                return;
            }
            delete birthdays[interaction.user.id];
            saveBirthdays();
            await interaction.reply({ content: 'Your birthday has been removed from the server list.', ephemeral: true });
            return;
        }

        // Publish the ticket panel once, using /ticket-panel.
        if (interaction.isChatInputCommand() && interaction.commandName === 'ticket-panel') {
            if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
                await interaction.reply({ content: 'Only administrators can post the ticket panel.', ephemeral: true });
                return;
            }
            const panelChannel = await client.channels.fetch(TICKET_PANEL_CHANNEL_ID);
            if (!panelChannel || !panelChannel.isTextBased()) {
                await interaction.reply({ content: 'I could not find the configured ticket panel channel.', ephemeral: true });
                return;
            }
            const panel = new EmbedBuilder()
                .setColor(0x8B5CF6)
                .setTitle('Need a hand? Open a ticket! 🎫')
                .setDescription('Have a question, need help, or want to talk privately with the team?\\n\\nClick **Create Ticket** below. A private support channel will be made just for you, where our moderators and community helpers can assist.')
                .setFooter({ text: 'Screw Social Anxiety • Your conversation stays private' });
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('ticket_create')
                    .setLabel('Create Ticket').setEmoji('🎫').setStyle(ButtonStyle.Primary)
            );
            await panelChannel.send({ embeds: [panel], components: [row] });
            await interaction.reply({ content: 'Ticket panel posted! 🎫', ephemeral: true });
            return;
        }

        if (interaction.isButton() && interaction.customId === 'ticket_create') {
            const guild = interaction.guild;
            const existing = Object.values(tickets).find(t => t.ownerId === interaction.user.id && t.status === 'open');
            if (existing) {
                await interaction.reply({ content: `You already have an open ticket: <#${existing.channelId}>`, ephemeral: true });
                return;
            }
            await interaction.deferReply({ ephemeral: true });
            const category = await getOrCreateTicketCategory(guild);
            const logs = await getOrCreateTicketLogs(guild, category);
            const safeName = interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 16) || 'member';
            const ticketId = `${interaction.user.id}-${Date.now()}`;
            const channel = await guild.channels.create({
                name: `ticket-${safeName}`,
                type: 0,
                parent: category.id,
                topic: `Ticket ID: ${ticketId} | Owner: ${interaction.user.id}`,
                permissionOverwrites: [
                    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
                    { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel,
                        PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory,
                        PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
                    ...TICKET_STAFF_ROLE_IDS.map(id => ({
                        id,
                        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages,
                            PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles,
                            PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ManageMessages]
                    })),
                    { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel,
                        PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory,
                        PermissionFlagsBits.ManageChannels, PermissionFlagsBits.AttachFiles,
                        PermissionFlagsBits.EmbedLinks] }
                ]
            });
            tickets[ticketId] = { ownerId: interaction.user.id, channelId: channel.id,
                status: 'open', claimedBy: null, createdAt: new Date().toISOString() };
            saveTickets();
            const embed = new EmbedBuilder().setColor(0x8B5CF6)
                .setTitle('Your support ticket is open 🎫')
                .setDescription(`Hey ${interaction.user}! Thanks for reaching out. Please explain what you need help with and a member of our team will be with you soon.\\n\\n**Please don't share passwords or other sensitive login information.**`)
                .addFields({ name: 'Ticket owner', value: `${interaction.user}`, inline: true },
                    { name: 'Status', value: 'Waiting for staff', inline: true })
                .setTimestamp();
            await channel.send({ content: `${interaction.user} ${TICKET_STAFF_ROLE_IDS.map(id => `<@&${id}>`).join(' ')}`,
                embeds: [embed], components: ticketControls(ticketId) });
            await logs.send(`🟣 Ticket created: <#${channel.id}> — ${interaction.user} (\`${interaction.user.id}\`)`);
            await interaction.editReply({ content: `Your private ticket is ready: <#${channel.id}>` });
            return;
        }

        if (interaction.isButton() && interaction.customId.startsWith('ticket_')) {
            const [action, ticketId] = interaction.customId.split(':');
            if (action === 'ticket_create') return;
            const ticket = tickets[ticketId];
            if (!ticket || ticket.status !== 'open') {
                await interaction.reply({ content: 'This ticket is no longer open.', ephemeral: true });
                return;
            }
            const staff = isTicketStaff(interaction.member);
            if (action !== 'ticket_close' && !staff) {
                await interaction.reply({ content: 'Only the support team can use that control.', ephemeral: true });
                return;
            }
            if (action === 'ticket_claim') {
                if (ticket.claimedBy) {
                    await interaction.reply({ content: `This ticket is already claimed by <@${ticket.claimedBy}>.`, ephemeral: true });
                    return;
                }
                ticket.claimedBy = interaction.user.id;
                saveTickets();
                await interaction.update({ content: `Ticket claimed by ${interaction.user}.`, components: ticketControls(ticketId, true) });
                await interaction.channel.send(`⭐️ ${interaction.user} is now helping with this ticket.`);
                return;
            }
            if (action === 'ticket_add' || action === 'ticket_transfer') {
                const modal = new ModalBuilder()
                    .setCustomId(`${action}_form:${ticketId}`)
                    .setTitle(action === 'ticket_add' ? 'Add a member' : 'Transfer ticket');
                const input = new TextInputBuilder().setCustomId('user_id')
                    .setLabel('Member ID')
                    .setPlaceholder('Paste the member ID')
                    .setStyle(TextInputStyle.Short).setMinLength(17).setMaxLength(22).setRequired(true);
                modal.addComponents(new ActionRowBuilder().addComponents(input));
                await interaction.showModal(modal);
                return;
            }
            if (action === 'ticket_close') {
                if (!staff && interaction.user.id !== ticket.ownerId) {
                    await interaction.reply({ content: 'Only the ticket owner or support team can close this ticket.', ephemeral: true });
                    return;
                }
                await interaction.deferReply();
                const category = await getOrCreateTicketCategory(interaction.guild);
                const logs = await getOrCreateTicketLogs(interaction.guild, category);
                await sendTicketTranscript(interaction.channel, logs, ticket);
                ticket.status = 'closed';
                ticket.closedAt = new Date().toISOString();
                ticket.closedBy = interaction.user.id;
                saveTickets();
                await interaction.channel.permissionOverwrites.edit(ticket.ownerId, { ViewChannel: false });
                await interaction.channel.setName(`closed-${interaction.channel.name}`.slice(0, 100));
                await interaction.editReply({ content: `Ticket closed by ${interaction.user}. A transcript has been saved for the staff team.` });
                await logs.send(`🔒 Ticket closed: **${interaction.channel.name}** by ${interaction.user}.`);
                try {
                    const owner = await client.users.fetch(ticket.ownerId);
                    const ratingRow = new ActionRowBuilder().addComponents(
                        ...[1,2,3,4,5].map(n => new ButtonBuilder()
                            .setCustomId(`ticket_rate:${ticketId}:${n}`).setLabel(`${n} ⭐`).setStyle(ButtonStyle.Secondary))
                    );
                    await owner.send({ content: 'Your support ticket has been closed. How was your support experience? Rate it from 1 to 5 stars:', components: [ratingRow] });
                } catch (e) { console.log('Could not DM ticket rating request.'); }
                return;
            }
        }

        if (interaction.isModalSubmit() && (interaction.customId.startsWith('ticket_add_form:') || interaction.customId.startsWith('ticket_transfer_form:'))) {
            const [formType, ticketId] = interaction.customId.split(':');
            const ticket = tickets[ticketId];
            if (!ticket || ticket.status !== 'open' || !isTicketStaff(interaction.member)) {
                await interaction.reply({ content: 'This ticket is unavailable or you do not have permission.', ephemeral: true });
                return;
            }
            const rawId = interaction.fields.getTextInputValue('user_id').trim().replace(/[<@!>]/g, '');
            const member = await interaction.guild.members.fetch(rawId).catch(() => null);
            if (!member) {
                await interaction.reply({ content: 'I could not find that server member. Check the ID and try again.', ephemeral: true });
                return;
            }
            if (formType === 'ticket_add_form') {
                await interaction.channel.permissionOverwrites.edit(member.id, {
                    ViewChannel: true, SendMessages: true, ReadMessageHistory: true,
                    AttachFiles: true, EmbedLinks: true
                });
                await interaction.channel.send(`${member} was added to this ticket by ${interaction.user}.`);
                await interaction.reply({ content: `${member} has been added.`, ephemeral: true });
            } else {
                if (!isTicketStaff(member)) {
                    await interaction.reply({ content: 'Transfer the ticket to someone with one of the support-team roles.', ephemeral: true });
                    return;
                }
                ticket.claimedBy = member.id;
                saveTickets();
                await interaction.channel.send(`🔁 ${interaction.user} transferred this ticket to ${member}.`);
                await interaction.reply({ content: `Ticket transferred to ${member}.`, ephemeral: true });
            }
            return;
        }

        if (interaction.isButton() && interaction.customId.startsWith('ticket_rate:')) {
            const [, ticketId, rating] = interaction.customId.split(':');
            const ticket = tickets[ticketId];
            if (!ticket || interaction.user.id !== ticket.ownerId || ticket.rating) {
                await interaction.reply({ content: 'This rating has already been submitted or is not for your ticket.', ephemeral: true });
                return;
            }
            ticket.rating = Number(rating);
            saveTickets();
            const category = await getOrCreateTicketCategory(interaction.guild || await client.guilds.fetch(GUILD_ID));
            const logs = await getOrCreateTicketLogs(interaction.guild || await client.guilds.fetch(GUILD_ID), category);
            await logs.send(`⭐ Ticket rating: **${rating}/5** for ticket \`${ticketId}\` from <@${ticket.ownerId}>.`);
            await interaction.update({ content: `Thanks for your feedback! You rated your support **${rating}/5**. 💜`, components: [] });
            return;
        }
        // Member starts an application
        if (interaction.isChatInputCommand() && interaction.commandName === 'apply') {
            if (hasPendingApplication(interaction.user.id)) {
                await interaction.reply({
                    content: 'You already have an application waiting for review. Please wait for the admins to make a decision. 💜',
                    ephemeral: true
                });
                return;
            }

            const menu = new StringSelectMenuBuilder()
                .setCustomId('application_position')
                .setPlaceholder('Choose the position you want to apply for')
                .addOptions(
                    {
                        label: 'Moderator',
                        description: 'Help keep the community safe and welcoming.',
                        value: 'Moderator'
                    },
                    {
                        label: 'Event Organiser',
                        description: 'Plan events, games, and community activities. Keep members engaged.',
                        value: 'Event Organiser'
                    },
                    {
                        label: 'Community Helper',
                        description: 'Welcome members and help people feel included.',
                        value: 'Community Helper'
                    }
                );

            await interaction.reply({
                content: '**Screw Social Anxiety — Staff Applications** 💜\nChoose one position below. You can have only one pending application at a time.',
                components: [new ActionRowBuilder().addComponents(menu)],
                ephemeral: true
            });
            return;
        }

        // Member chooses a position; open the matching application form.
        if (interaction.isStringSelectMenu() && interaction.customId === 'application_position') {
            const position = interaction.values[0];

            if (hasPendingApplication(interaction.user.id)) {
                await interaction.update({
                    content: 'You already have an application waiting for review. 💜',
                    components: []
                });
                return;
            }

            const questions = {
                'Moderator': [
                    ['why', 'Why do you want to become a moderator?', 'What makes you interested in this role?', 4, 500],
                    ['experience', 'Do you have moderation experience?', 'Tell us about any relevant experience.', 3, 500],
                    ['scenario', 'How would you handle a rule-breaker?', 'Describe how you would handle it calmly.', 4, 700],
                    ['availability', 'When are you usually available?', 'Include days and approximate times.', 2, 300],
                    ['contribution', 'What would you bring to our team?', 'Tell us what you could contribute.', 3, 500]
                ],
                'Event Organiser': [
                    ['why', 'Why do you want to organise events?', 'What interests you about this role?', 4, 500],
                    ['ideas', 'What event ideas do you have?', 'Give us one or more event ideas.', 4, 700],
                    ['experience', 'Have you helped organise activities before?', 'Experience is not required; tell us what you have tried.', 3, 500],
                    ['availability', 'When could you help organise events?', 'Include days and approximate times.', 2, 300],
                    ['contribution', 'How would you make events inclusive?', 'How would you help more members participate?', 3, 500]
                ],
                'Community Helper': [
                    ['why', 'Why do you want to be a community helper?', 'What interests you about helping members?', 4, 500],
                    ['scenario', 'How would you handle a member sharing explicit pictures or talking about inappropriate topics?', 'Tell us what you might say or do.', 4, 700],
                    ['experience', 'Have you helped people in an online community?', 'You can say no; tell us what you learned.', 3, 500],
                    ['availability', 'When are you usually active?', 'Include days and approximate times.', 2, 300],
                    ['contribution', 'How would you help people feel included?', 'Share your ideas for our community.', 3, 500]
                ]
            };

            const modal = new ModalBuilder()
                .setCustomId(`application_form:${position}`)
                .setTitle(`${position} application`);

            const rows = questions[position].map(([id, label, placeholder, minLength, maxLength]) => {
                const input = new TextInputBuilder()
                    .setCustomId(id)
                    .setLabel(label)
                    .setPlaceholder(placeholder)
                    .setStyle(TextInputStyle.Paragraph)
                    .setMinLength(minLength)
                    .setMaxLength(maxLength)
                    .setRequired(true);

                return new ActionRowBuilder().addComponents(input);
            });

            modal.addComponents(...rows);
            await interaction.showModal(modal);
            return;
        }

        // Member submits their answers.
        if (interaction.isModalSubmit() && interaction.customId.startsWith('application_form:')) {
            if (hasPendingApplication(interaction.user.id)) {
                await interaction.reply({
                    content: 'You already have an application waiting for review. 💜',
                    ephemeral: true
                });
                return;
            }

            const position = interaction.customId.split(':')[1];
            const questions = {
                'Moderator': [
                    ['Why they want the role', 'why'],
                    ['Moderation experience', 'experience'],
                    ['How they would handle a rule-breaker', 'scenario'],
                    ['Availability', 'availability'],
                    ['What they would contribute', 'contribution']
                ],
                'Event Organiser': [
                    ['Why they want the role', 'why'],
                    ['Event ideas', 'ideas'],
                    ['Organising experience', 'experience'],
                    ['Availability', 'availability'],
                    ['How they would make events inclusive', 'contribution']
                ],
                'Community Helper': [
                    ['Why they want the role', 'why'],
                    ['How would you handle a member sending explicit pictures or talking about inappropriate topics?', 'scenario'],
                    ['Community experience', 'experience'],
                    ['Availability', 'availability'],
                    ['How they would help members feel included', 'contribution']
                ]
            };

            const answers = questions[position];
            if (!answers) {
                await interaction.reply({
                    content: 'That application type is not valid. Please run /apply again.',
                    ephemeral: true
                });
                return;
            }

            const hrChannel = await client.channels.fetch(HR_CHANNEL_ID);

            if (!hrChannel || !hrChannel.isTextBased()) {
                await interaction.reply({
                    content: 'I could not find the HR channel. Please tell an administrator.',
                    ephemeral: true
                });
                return;
            }

            const applicationId = `${interaction.user.id}-${Date.now()}`;
            const embed = new EmbedBuilder()
                .setColor(0x8B5CF6)
                .setTitle(`New ${position} application`)
                .setDescription(`Applicant: ${interaction.user} (\`${interaction.user.tag}\`)\nUser ID: \`${interaction.user.id}\`\nApplication ID: \`${applicationId}\``)
                .setTimestamp();

            for (const [label, fieldId] of answers) {
                embed.addFields({
                    name: label,
                    value: interaction.fields.getTextInputValue(fieldId).slice(0, 1024)
                });
            }

            const reviewMessage = await hrChannel.send({
                embeds: [embed],
                components: [createReviewButtons(applicationId)]
            });

            applications[applicationId] = {
                userId: interaction.user.id,
                username: interaction.user.tag,
                position,
                status: 'pending',
                channelId: HR_CHANNEL_ID,
                messageId: reviewMessage.id,
                createdAt: new Date().toISOString()
            };
            saveApplications();

            await interaction.reply({
                content: `Your **${position}** application has been submitted to the HR team! You'll receive a DM when the admins make a decision. Good luck! 💜`,
                ephemeral: true
            });
            return;
        }

        // Admin reviews an application.
        if (interaction.isButton() && interaction.customId.startsWith('application_')) {
            const [action, applicationId] = interaction.customId.split(':');
            const application = applications[applicationId];

            if (!application) {
                await interaction.reply({
                    content: 'I could not find that application. It may be an old application or the application record is missing.',
                    ephemeral: true
                });
                return;
            }

            if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
                await interaction.reply({
                    content: 'Only server administrators can accept or reject applications.',
                    ephemeral: true
                });
                return;
            }

            if (application.status !== 'pending') {
                await interaction.reply({
                    content: 'This application has already been reviewed.',
                    ephemeral: true
                });
                return;
            }

            const accepted = action === 'application_accept';
            if (!accepted && action !== 'application_reject') {
                return;
            }

            application.status = accepted ? 'accepted' : 'rejected';
            application.reviewedBy = interaction.user.id;
            application.reviewedAt = new Date().toISOString();
            saveApplications();

            const updatedEmbed = EmbedBuilder.from(interaction.message.embeds[0])
                .setColor(accepted ? 0x22C55E : 0xEF4444)
                .addFields({
                    name: 'Decision',
                    value: accepted
                        ? `Accepted by ${interaction.user}`
                        : `Rejected by ${interaction.user}`
                });

            await interaction.update({
                embeds: [updatedEmbed],
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId(`application_done:${applicationId}`)
                            .setLabel(accepted ? 'Accepted' : 'Rejected')
                            .setStyle(accepted ? ButtonStyle.Success : ButtonStyle.Danger)
                            .setDisabled(true)
                    )
                ]
            });

            try {
                const applicant = await client.users.fetch(application.userId);
                await applicant.send(
                    accepted
                        ? `Good news! Your **${application.position}** application for Screw Social Anxiety has been accepted. An administrator will share the next steps with you. 💜`
                        : `Thank you for applying for **${application.position}** at Screw Social Anxiety. Unfortunately, your application was not accepted this time. You're still very welcome in the community. 💜`
                );
            } catch (error) {
                console.log('Could not DM the applicant. They may have DMs disabled.');
            }

            await interaction.followUp({
                content: `Application marked as ${accepted ? 'accepted' : 'rejected'}.`,
                ephemeral: true
            });
        }
    } catch (error) {
        console.error('Application interaction failed:', error);

        if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
            await interaction.reply({
                content: 'Something went wrong while handling that application. Please try again or contact an administrator.',
                ephemeral: true
            }).catch(console.error);
        }
    }
});

// Connect securely
const token = process.env.DISCORD_TOKEN;

if (!token) {
    console.error('Missing Discord bot token!');
    process.exit(1);
}

client.login(token).catch(console.error);