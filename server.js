require('dotenv').config();

const express = require('express');
const path = require('path');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { CampusGraph } = require('./graph');
const { requireSupabase, assertSupabase } = require('./supabase');

const app = express();
app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || 'loopin-local-development-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 24 * 7 }
}));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor', express.static(path.join(__dirname, 'node_modules', 'd3', 'dist')));
// Serve the dashboard explicitly as well as through express.static so the
// deployment always has a concrete root route.
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/healthz', (_req, res) => res.status(200).json({ ok: true }));

const publicUser = (user) => ({
  id: String(user.id),
  name: user.name,
  email: user.email,
  community: user.community,
  initials: user.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
});
const requireAuth = (req, res, next) => req.session.userId ? next() : res.status(401).json({ error: 'Please log in to use LoopIn.' });
const pair = (first, second) => [String(first), String(second)].sort();
const dbError = (res, error) => {
  console.error('Supabase error:', error.message);
  // PostgREST uses PGRST205 (rather than Postgres's 42P01) when a table
  // has not been created yet or is absent from its schema cache.
  if (error.code === '42P01' || error.code === 'PGRST205') {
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

async function getUser(id, fields = 'id, name, email, community') {
  const supabase = requireSupabase();
  return assertSupabase(await supabase.from('users').select(fields).eq('id', id).maybeSingle());
}

async function getUsersByIds(ids) {
  if (!ids.length) return [];
  const supabase = requireSupabase();
  return assertSupabase(await supabase.from('users').select('id, name, email, community').in('id', [...new Set(ids)]));
}

async function currentGraph() {
  const supabase = requireSupabase();
  const users = assertSupabase(await supabase.from('users').select('id, name, email, community'));
  const connections = assertSupabase(await supabase.from('connections').select('user_a_id, user_b_id'));
  const graph = new CampusGraph(users.map(publicUser));
  connections.forEach((connection) => graph.addConnection(String(connection.user_a_id), String(connection.user_b_id)));
  return graph;
}

app.post('/api/auth/signup', async (req, res) => {
  const { name, email, password, community } = req.body || {};
  if (![name, email, password, community].every((value) => typeof value === 'string' && value.trim()) || password.length < 8) {
    return res.status(400).json({ error: 'Enter your name, email, community, and a password with at least 8 characters.' });
  }
  try {
    const supabase = requireSupabase();
    const passwordHash = await bcrypt.hash(password, 12);
    const user = assertSupabase(await supabase.from('users').insert({
      name: name.trim(), email: email.trim().toLowerCase(), password_hash: passwordHash, community: community.trim()
    }).select('id, name, email, community').single());
    req.session.userId = user.id;
    return res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'That email or username is already registered.' });
    return dbError(res, error);
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const supabase = requireSupabase();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const user = assertSupabase(await supabase.from('users').select('id, name, email, community, password_hash').eq('email', email).maybeSingle());
    if (!user || !(await bcrypt.compare(req.body?.password || '', user.password_hash))) return res.status(401).json({ error: 'Email or password is incorrect.' });
    req.session.userId = user.id;
    return res.json({ user: publicUser(user) });
  } catch (error) { return dbError(res, error); }
});

app.post('/api/auth/logout', requireAuth, (req, res) => req.session.destroy(() => res.status(204).end()));
app.get('/api/auth/me', async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Not signed in.' });
  try {
    const user = await getUser(req.session.userId);
    if (!user) { req.session.destroy(() => {}); return res.status(401).json({ error: 'Not signed in.' }); }
    return res.json({ user: publicUser(user) });
  } catch (error) { return dbError(res, error); }
});

app.get('/api/users', requireAuth, async (req, res) => {
  try {
    const supabase = requireSupabase();
    const search = String(req.query.query || '').trim().replace(/[,.()%*]/g, '');
    let query = supabase.from('users').select('id, name, email, community').neq('id', req.session.userId).order('name').limit(8);
    if (search) query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%,community.ilike.%${search}%`);
    return res.json({ users: assertSupabase(await query).map(publicUser) });
  } catch (error) { return dbError(res, error); }
});

app.get('/api/requests', requireAuth, async (req, res) => {
  try {
    const supabase = requireSupabase();
    const [incoming, outgoing, connections] = await Promise.all([
      supabase.from('connection_requests').select('id, from_user_id').eq('to_user_id', req.session.userId).eq('status', 'pending').order('created_at', { ascending: false }),
      supabase.from('connection_requests').select('id, to_user_id, status').eq('from_user_id', req.session.userId).order('created_at', { ascending: false }),
      supabase.from('connections').select('user_a_id, user_b_id').or(`user_a_id.eq.${req.session.userId},user_b_id.eq.${req.session.userId}`)
    ]);
    const incomingRows = assertSupabase(incoming);
    const outgoingRows = assertSupabase(outgoing);
    const connectionRows = assertSupabase(connections);
    const memberIds = [
      ...incomingRows.map((row) => row.from_user_id),
      ...outgoingRows.map((row) => row.to_user_id),
      ...connectionRows.map((row) => row.user_a_id === req.session.userId ? row.user_b_id : row.user_a_id)
    ];
    const people = new Map((await getUsersByIds(memberIds)).map((user) => [user.id, publicUser(user)]));
    return res.json({
      incoming: incomingRows.map((row) => ({ id: row.id, user: people.get(row.from_user_id) })),
      outgoing: outgoingRows.map((row) => ({ id: row.id, status: row.status, user: people.get(row.to_user_id) })),
      connections: connectionRows.map((row) => people.get(row.user_a_id === req.session.userId ? row.user_b_id : row.user_a_id))
    });
  } catch (error) { return dbError(res, error); }
});

app.post('/api/requests', requireAuth, async (req, res) => {
  try {
    const toUserId = String(req.body?.toUserId || '');
    if (!toUserId || toUserId === req.session.userId || !(await getUser(toUserId))) return res.status(400).json({ error: 'Choose another registered student.' });
    const supabase = requireSupabase();
    const [a, b] = pair(req.session.userId, toUserId);
    const existingConnection = assertSupabase(await supabase.from('connections').select('user_a_id').eq('user_a_id', a).eq('user_b_id', b).maybeSingle());
    if (existingConnection) return res.status(409).json({ error: 'You are already connected.' });
    const existingRequests = assertSupabase(await supabase.from('connection_requests').select('id').eq('status', 'pending').or(`and(from_user_id.eq.${req.session.userId},to_user_id.eq.${toUserId}),and(from_user_id.eq.${toUserId},to_user_id.eq.${req.session.userId})`));
    if (existingRequests.length) return res.status(409).json({ error: 'There is already a pending request between you.' });
    assertSupabase(await supabase.from('connection_requests').insert({ from_user_id: req.session.userId, to_user_id: toUserId }));
    return res.status(201).json({ message: 'Connection request sent.' });
  } catch (error) { return dbError(res, error); }
});

app.post('/api/requests/:id/respond', requireAuth, async (req, res) => {
  const action = req.body?.action;
  if (!['accept', 'decline'].includes(action)) return res.status(400).json({ error: 'Choose to accept or decline this request.' });
  try {
    const supabase = requireSupabase();
    const request = assertSupabase(await supabase.from('connection_requests').select('id, from_user_id, to_user_id').eq('id', req.params.id).eq('to_user_id', req.session.userId).eq('status', 'pending').maybeSingle());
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
    const pathIds = graph.shortestPath(String(req.session.userId), String(req.query.to || ''));
    if (!pathIds) return res.status(404).json({ error: 'No introduction path found.' });
    return res.json({ path: pathIds.map((id) => graph.getStudent(id)), degrees: Math.max(0, pathIds.length - 1) });
  } catch (error) { return dbError(res, error); }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`LoopIn: Connect is live at http://localhost:${port}`));
