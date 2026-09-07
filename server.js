require('dotenv').config();

const express = require('express');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { CampusGraph } = require('./graph');
const { requireSupabase, assertSupabase } = require('./supabase');

const app = express();
app.set('trust proxy', 1);
app.use(express.json());
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private'); next(); });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });
app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor', express.static(path.join(__dirname, 'node_modules', 'd3', 'dist')));
// Serve the dashboard explicitly as well as through express.static so the
// deployment always has a concrete root route.
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/healthz', (_req, res) => res.status(200).json({ ok: true }));

const publicUser = (user, includeEmail = false) => ({
  id: String(user.id),
  name: user.name,
  ...(includeEmail || user.email_visible ? { email: user.email } : {}),
  community: user.community,
  avatarUrl: user.avatar_url || null,
  bio: user.bio || '',
  club: user.club || '',
  helpWith: user.help_with || '',
  emailVisible: Boolean(user.email_visible),
  discoverable: user.discoverable !== false,
  requestScope: user.request_scope || 'everyone',
  role: user.role || 'Student',
  initials: user.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
});
const requireAuth = (req, res, next) => req.userId ? next() : res.status(401).json({ error: 'Please log in to use LoopIn.' });
const pair = (first, second) => [String(first), String(second)].sort();
const dbError = (res, error) => {
  console.error('Supabase error:', error.message);
  // PostgREST uses PGRST205 (rather than Postgres's 42P01) when a table
  // has not been created yet or is absent from its schema cache.
  if (error.code === '42P01' || error.code === 'PGRST205' || error.code === 'PGRST204') {
    return res.status(503).json({ error: 'Database setup is incomplete. Run supabase/schema.sql in the Supabase SQL Editor, then try again.' });
  }
  if (error.code === '42501' || error.status === 401 || error.status === 403) {
    return res.status(503).json({ error: 'Supabase rejected the server credentials. Check SUPABASE_SECRET_KEY in Render.' });
  }
  if (error.message === 'fetch failed') {
    return res.status(503).json({ error: 'LoopIn could not reach Supabase. Check SUPABASE_URL in Render and make sure the Supabase project is active.' });
  }
  const status = error.status || (error.code === '23505' ? 409 : 500);
  return res.status(status).json({ error: status === 503 ? error.message : 'We could not complete that request. Please try again.' });
};

const SESSION_COOKIE = 'loopin_session';
const SESSION_MAX_AGE = 1000 * 60 * 60 * 24 * 365 * 10;
const hashSessionToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const readCookie = (req, name) => Object.fromEntries(String(req.headers.cookie || '').split(';').map((part) => {
  const [key, ...value] = part.trim().split('=');
  return [key, decodeURIComponent(value.join('='))];
}))[name];
const sessionCookieOptions = (req) => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: req.secure || req.get('x-forwarded-proto') === 'https',
  maxAge: SESSION_MAX_AGE,
  path: '/'
});
const clearSessionCookie = (req, res) => res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(req), maxAge: undefined });
async function createPersistentSession(req, res, userId) {
  const token = crypto.randomBytes(48).toString('base64url');
  const tokenHash = hashSessionToken(token);
  const supabase = requireSupabase();
  assertSupabase(await supabase.from('user_sessions').insert({ user_id: userId, token_hash: tokenHash }));
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions(req));
}
async function restorePersistentSession(req, res, next) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return next();
  try {
    const supabase = requireSupabase();
    const sessionRow = assertSupabase(await supabase.from('user_sessions').select('user_id').eq('token_hash', hashSessionToken(token)).maybeSingle());
    if (sessionRow) {
      req.userId = sessionRow.user_id;
      req.sessionTokenHash = hashSessionToken(token);
    } else {
      clearSessionCookie(req, res);
    }
    return next();
  } catch (error) {
    return dbError(res, error);
  }
}
app.use('/api', restorePersistentSession);

const userFields = 'id, name, email, community, avatar_url, bio, club, help_with, email_visible, discoverable, request_scope, notifications_read_at, role';
async function getUser(id, fields = userFields) {
  const supabase = requireSupabase();
  return assertSupabase(await supabase.from('users').select(fields).eq('id', id).maybeSingle());
}

async function getUsersByIds(ids) {
  if (!ids.length) return [];
  const supabase = requireSupabase();
  return assertSupabase(await supabase.from('users').select(userFields).in('id', [...new Set(ids)]));
}

async function currentGraph() {
  const supabase = requireSupabase();
  const users = assertSupabase(await supabase.from('users').select(userFields));
  const connections = assertSupabase(await supabase.from('connections').select('user_a_id, user_b_id'));
  const graph = new CampusGraph(users.map((user) => publicUser(user)));
  connections.forEach((connection) => graph.addConnection(String(connection.user_a_id), String(connection.user_b_id)));
  return graph;
}

app.post('/api/auth/signup', async (req, res) => {
  const { name, email, password, community, role } = req.body || {};
  if (![name, email, password, community].every((value) => typeof value === 'string' && value.trim()) || password.length < 8) {
    return res.status(400).json({ error: 'Enter your name, email, community, and a password with at least 8 characters.' });
  }
  try {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail.endsWith('@sxca.edu.in')) {
      return res.status(400).json({ error: "LoopIn is only available to St. Xavier's College members — please use your college email address." });
    }
    const localPart = normalizedEmail.slice(0, -'@sxca.edu.in'.length);
    const isStudent = /^\d{2}[a-z]{2,}\d+$/i.test(localPart);
    const isStaffEmail = /^[a-z]+(?:[._][a-z]+)+$/i.test(localPart);
    const staffRoles = ['Faculty', 'Admin Staff', 'Higher Official'];
    if (!isStudent && !isStaffEmail) return res.status(400).json({ error: 'Use your Xavier’s roll-number or name.surname college email address.' });
    if (!isStudent && !staffRoles.includes(role)) return res.status(400).json({ error: 'Please choose your staff role to finish creating your account.' });
    const resolvedRole = isStudent ? 'Student' : role;
    const supabase = requireSupabase();
    const passwordHash = await bcrypt.hash(password, 12);
    const user = assertSupabase(await supabase.from('users').insert({
      name: name.trim(), email: normalizedEmail, password_hash: passwordHash, community: community.trim(), role: resolvedRole
    }).select(userFields).single());
    await createPersistentSession(req, res, user.id);
    return res.status(201).json({ user: publicUser(user, true) });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'That email or username is already registered.' });
    return dbError(res, error);
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const supabase = requireSupabase();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const user = assertSupabase(await supabase.from('users').select(`${userFields}, password_hash`).eq('email', email).maybeSingle());
    if (!user || !(await bcrypt.compare(req.body?.password || '', user.password_hash))) return res.status(401).json({ error: 'Email or password is incorrect.' });
    await createPersistentSession(req, res, user.id);
    return res.json({ user: publicUser(user, true) });
  } catch (error) { return dbError(res, error); }
});

app.post('/api/auth/logout', requireAuth, async (req, res) => {
  try {
    const supabase = requireSupabase();
    if (req.sessionTokenHash) assertSupabase(await supabase.from('user_sessions').delete().eq('token_hash', req.sessionTokenHash));
    clearSessionCookie(req, res);
    return res.status(204).end();
  } catch (error) { return dbError(res, error); }
});
app.get('/api/auth/me', async (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Not signed in.' });
  try {
    const user = await getUser(req.userId);
    if (!user) { clearSessionCookie(req, res); return res.status(401).json({ error: 'Not signed in.' }); }
    return res.json({ user: publicUser(user, true) });
  } catch (error) { return dbError(res, error); }
});

app.get('/api/profile', requireAuth, async (req, res) => {
  try { return res.json({ user: publicUser(await getUser(req.userId), true) }); }
  catch (error) { return dbError(res, error); }
});

app.patch('/api/profile', requireAuth, async (req, res) => {
  const allowed = ['bio', 'club', 'help_with'];
  const changes = Object.fromEntries(allowed.filter((key) => typeof req.body?.[key] === 'string').map((key) => [key, req.body[key].trim().slice(0, key === 'bio' ? 280 : 100)]));
  try {
    const supabase = requireSupabase();
    const user = assertSupabase(await supabase.from('users').update(changes).eq('id', req.userId).select(userFields).single());
    return res.json({ user: publicUser(user, true) });
  } catch (error) { return dbError(res, error); }
});

app.post('/api/profile/avatar', requireAuth, upload.single('avatar'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a JPG, PNG, or WebP image under 2 MB.' });
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(req.file.mimetype)) return res.status(400).json({ error: 'Use a JPG, PNG, or WebP image.' });
  try {
    const supabase = requireSupabase();
    const extension = req.file.mimetype.split('/')[1].replace('jpeg', 'jpg');
    const objectPath = `${req.userId}/avatar-${Date.now()}.${extension}`;
    assertSupabase(await supabase.storage.from('avatars').upload(objectPath, req.file.buffer, { contentType: req.file.mimetype, upsert: false }));
    const { data } = supabase.storage.from('avatars').getPublicUrl(objectPath);
    const user = assertSupabase(await supabase.from('users').update({ avatar_url: data.publicUrl }).eq('id', req.userId).select(userFields).single());
    return res.json({ user: publicUser(user, true) });
  } catch (error) { return dbError(res, error); }
});

app.delete('/api/profile/avatar', requireAuth, async (req, res) => {
  try {
    const supabase = requireSupabase();
    const user = assertSupabase(await supabase.from('users').update({ avatar_url: null }).eq('id', req.userId).select(userFields).single());
    return res.json({ user: publicUser(user, true) });
  } catch (error) { return dbError(res, error); }
});

app.patch('/api/settings', requireAuth, async (req, res) => {
  const changes = {};
  if (typeof req.body?.email_visible === 'boolean') changes.email_visible = req.body.email_visible;
  if (typeof req.body?.discoverable === 'boolean') changes.discoverable = req.body.discoverable;
  if (['everyone', 'shared_community'].includes(req.body?.request_scope)) changes.request_scope = req.body.request_scope;
  try {
    const supabase = requireSupabase();
    const user = assertSupabase(await supabase.from('users').update(changes).eq('id', req.userId).select(userFields).single());
    return res.json({ user: publicUser(user, true) });
  } catch (error) { return dbError(res, error); }
});

app.post('/api/auth/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof newPassword !== 'string' || newPassword.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  try {
    const supabase = requireSupabase();
    const user = assertSupabase(await supabase.from('users').select('password_hash').eq('id', req.userId).single());
    if (!(await bcrypt.compare(currentPassword || '', user.password_hash))) return res.status(400).json({ error: 'Current password is incorrect.' });
    assertSupabase(await supabase.from('users').update({ password_hash: await bcrypt.hash(newPassword, 12) }).eq('id', req.userId));
    return res.json({ message: 'Password updated.' });
  } catch (error) { return dbError(res, error); }
});

app.delete('/api/account', requireAuth, async (req, res) => {
  try { const supabase = requireSupabase(); assertSupabase(await supabase.from('users').delete().eq('id', req.userId)); clearSessionCookie(req, res); return res.status(204).end(); }
  catch (error) { return dbError(res, error); }
});

app.get('/api/users', requireAuth, async (req, res) => {
  try {
    const supabase = requireSupabase();
    const search = String(req.query.query || '').trim().replace(/[,.()%*]/g, '');
    let query = supabase.from('users').select(userFields).neq('id', req.userId).eq('discoverable', true).order('name').limit(8);
    if (search) query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%,community.ilike.%${search}%`);
    return res.json({ users: assertSupabase(await query).map((user) => publicUser(user)) });
  } catch (error) { return dbError(res, error); }
});

app.get('/api/suggestions', requireAuth, async (req, res) => {
  try {
    const supabase = requireSupabase();
    const [peopleResult, connectionsResult, requestsResult] = await Promise.all([
      supabase.from('users').select(userFields).neq('id', req.userId).eq('discoverable', true).order('created_at', { ascending: false }).limit(30),
      supabase.from('connections').select('user_a_id, user_b_id').or(`user_a_id.eq.${req.userId},user_b_id.eq.${req.userId}`),
      supabase.from('connection_requests').select('from_user_id, to_user_id').or(`from_user_id.eq.${req.userId},to_user_id.eq.${req.userId}`)
    ]);
    const connected = new Set(assertSupabase(connectionsResult).flatMap((row) => [row.user_a_id, row.user_b_id]));
    const requested = new Set(assertSupabase(requestsResult).flatMap((row) => [row.from_user_id, row.to_user_id]));
    const current = await getUser(req.userId);
    const score = (person) => Number(person.community === current.community) + Number(person.club && current.club && person.club === current.club);
    const suggestions = assertSupabase(peopleResult).filter((person) => !connected.has(person.id) && !requested.has(person.id)).sort((a, b) => score(b) - score(a)).slice(0, 4);
    return res.json({ users: suggestions.map((user) => publicUser(user)) });
  } catch (error) { return dbError(res, error); }
});

app.get('/api/requests', requireAuth, async (req, res) => {
  try {
    const supabase = requireSupabase();
    const [incoming, outgoing, connections] = await Promise.all([
      supabase.from('connection_requests').select('id, from_user_id').eq('to_user_id', req.userId).eq('status', 'pending').order('created_at', { ascending: false }),
      supabase.from('connection_requests').select('id, to_user_id, status').eq('from_user_id', req.userId).order('created_at', { ascending: false }),
      supabase.from('connections').select('user_a_id, user_b_id').or(`user_a_id.eq.${req.userId},user_b_id.eq.${req.userId}`)
    ]);
    const incomingRows = assertSupabase(incoming);
    const outgoingRows = assertSupabase(outgoing);
    const connectionRows = assertSupabase(connections);
    const memberIds = [
      ...incomingRows.map((row) => row.from_user_id),
      ...outgoingRows.map((row) => row.to_user_id),
      ...connectionRows.map((row) => row.user_a_id === req.userId ? row.user_b_id : row.user_a_id)
    ];
    const people = new Map((await getUsersByIds(memberIds)).map((user) => [user.id, publicUser(user)]));
    return res.json({
      incoming: incomingRows.map((row) => ({ id: row.id, user: people.get(row.from_user_id) })),
      outgoing: outgoingRows.map((row) => ({ id: row.id, status: row.status, user: people.get(row.to_user_id) })),
      connections: connectionRows.map((row) => people.get(row.user_a_id === req.userId ? row.user_b_id : row.user_a_id))
    });
  } catch (error) { return dbError(res, error); }
});

app.get('/api/notifications', requireAuth, async (req, res) => {
  try {
    const supabase = requireSupabase();
    const me = await getUser(req.userId);
    const [incomingResult, acceptedResult] = await Promise.all([
      supabase.from('connection_requests').select('id, from_user_id, created_at').eq('to_user_id', req.userId).eq('status', 'pending').order('created_at', { ascending: false }),
      supabase.from('connection_requests').select('id, to_user_id, responded_at').eq('from_user_id', req.userId).eq('status', 'accepted').order('responded_at', { ascending: false })
    ]);
    const incoming = assertSupabase(incomingResult), accepted = assertSupabase(acceptedResult);
    const people = new Map((await getUsersByIds([...incoming.map((row) => row.from_user_id), ...accepted.map((row) => row.to_user_id)])).map((user) => [user.id, publicUser(user)]));
    const notifications = [
      ...incoming.map((row) => ({ id: `request-${row.id}`, requestId: row.id, type: 'request', createdAt: row.created_at, user: people.get(row.from_user_id) })),
      ...accepted.map((row) => ({ id: `accepted-${row.id}`, type: 'accepted', createdAt: row.responded_at, user: people.get(row.to_user_id) }))
    ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const lastRead = me.notifications_read_at ? new Date(me.notifications_read_at) : new Date(0);
    return res.json({ notifications, unread: notifications.filter((item) => new Date(item.createdAt) > lastRead).length });
  } catch (error) { return dbError(res, error); }
});

app.post('/api/notifications/read', requireAuth, async (req, res) => {
  try { const supabase = requireSupabase(); assertSupabase(await supabase.from('users').update({ notifications_read_at: new Date().toISOString() }).eq('id', req.userId)); return res.status(204).end(); }
  catch (error) { return dbError(res, error); }
});

app.get('/api/realtime-config', requireAuth, (_req, res) => res.json({
  url: process.env.SUPABASE_URL || null,
  publishableKey: process.env.SUPABASE_PUBLISHABLE_KEY || null
}));

app.post('/api/requests', requireAuth, async (req, res) => {
  try {
    const toUserId = String(req.body?.toUserId || '');
    const recipient = toUserId ? await getUser(toUserId) : null;
    const sender = await getUser(req.userId);
    if (!toUserId || toUserId === req.userId || !recipient) return res.status(400).json({ error: 'Choose another registered student.' });
    if (recipient.request_scope === 'shared_community' && recipient.community !== sender.community && (!recipient.club || recipient.club !== sender.club)) return res.status(403).json({ error: 'This member accepts requests only from their department or club.' });
    const supabase = requireSupabase();
    const [a, b] = pair(req.userId, toUserId);
    const existingConnection = assertSupabase(await supabase.from('connections').select('user_a_id').eq('user_a_id', a).eq('user_b_id', b).maybeSingle());
    if (existingConnection) return res.status(409).json({ error: 'You are already connected.' });
    const existingRequests = assertSupabase(await supabase.from('connection_requests').select('id').eq('status', 'pending').or(`and(from_user_id.eq.${req.userId},to_user_id.eq.${toUserId}),and(from_user_id.eq.${toUserId},to_user_id.eq.${req.userId})`));
    if (existingRequests.length) return res.status(409).json({ error: 'There is already a pending request between you.' });
    assertSupabase(await supabase.from('connection_requests').insert({ from_user_id: req.userId, to_user_id: toUserId }));
    return res.status(201).json({ message: 'Connection request sent.' });
  } catch (error) { return dbError(res, error); }
});

app.post('/api/requests/:id/respond', requireAuth, async (req, res) => {
  const action = req.body?.action;
  if (!['accept', 'decline'].includes(action)) return res.status(400).json({ error: 'Choose to accept or decline this request.' });
  try {
    const supabase = requireSupabase();
    const request = assertSupabase(await supabase.from('connection_requests').select('id, from_user_id, to_user_id').eq('id', req.params.id).eq('to_user_id', req.userId).eq('status', 'pending').maybeSingle());
    if (!request) return res.status(400).json({ error: 'That request is no longer available.' });
    if (action === 'accept') {
      const [a, b] = pair(request.from_user_id, request.to_user_id);
      assertSupabase(await supabase.from('connections').upsert({ user_a_id: a, user_b_id: b }, { onConflict: 'user_a_id,user_b_id', ignoreDuplicates: true }));
    }
    assertSupabase(await supabase.from('connection_requests').update({ status: action === 'accept' ? 'accepted' : 'declined', responded_at: new Date().toISOString() }).eq('id', request.id));
    return res.json({ message: action === 'accept' ? 'Connection verified.' : 'Request declined.' });
  } catch (error) { return dbError(res, error); }
});

app.get('/api/network', requireAuth, async (_req, res) => {
  try { return res.json((await currentGraph()).serialize()); } catch (error) { return dbError(res, error); }
});

app.get('/api/path', requireAuth, async (req, res) => {
  try {
    const graph = await currentGraph();
    const pathIds = graph.shortestPath(String(req.userId), String(req.query.to || ''));
    if (!pathIds) return res.status(404).json({ error: 'No introduction path found.' });
    return res.json({ path: pathIds.map((id) => graph.getStudent(id)), degrees: Math.max(0, pathIds.length - 1) });
  } catch (error) { return dbError(res, error); }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`LoopIn: Connect is live at http://localhost:${port}`));
