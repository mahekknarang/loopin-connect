const palette = ['#1e6d5b', '#7971c9', '#f1a45a', '#d87a7e'];
const $ = (selector) => document.querySelector(selector);
let me, network, graphUi, activePath = [];

async function api(url, options = {}) {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options });
  if (response.status === 204) return null;
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'Something went wrong.');
  return body;
}
function avatar(person, className = 'mini-avatar') { return `<span class="${className}">${person.initials}</span>`; }
function label(person) { return person.community || 'LoopIn member'; }
function showAuth(tab = 'login') {
  $('#auth-view').hidden = false; $('#app-view').hidden = true;
  document.querySelectorAll('[data-auth]').forEach((button) => { const selected = button.dataset.auth === tab; button.classList.toggle('active', selected); button.setAttribute('aria-selected', selected); });
  $('#login-form').hidden = tab !== 'login'; $('#signup-form').hidden = tab !== 'signup'; $('#auth-message').textContent = '';
}
function showApp(user) { me = user; $('#auth-view').hidden = true; $('#app-view').hidden = false; $('#header-user').textContent = `${user.name} · ${user.community}`; refreshDashboard(); }
async function refreshDashboard() { const [requestData, graphData] = await Promise.all([api('/api/requests'), api('/api/network')]); network = graphData; renderRequests(requestData); renderGraph(graphData); }
function renderRequests(data) {
  $('#request-count').textContent = data.incoming.length; $('#connection-count').textContent = data.connections.length;
  const incoming = $('#incoming-requests');
  incoming.innerHTML = data.incoming.length ? data.incoming.map(({ id, user }) => `<article class="request">${avatar(user)}<div class="request-copy"><strong>${user.name}</strong><small>${label(user)}</small><div class="request-actions"><button class="accept" data-respond="accept" data-id="${id}">Accept</button><button class="decline" data-respond="decline" data-id="${id}">Decline</button></div></div></article>`).join('') : '<p class="small-empty">No incoming requests right now.</p>';
  $('#connections-list').innerHTML = data.connections.length ? data.connections.map((user) => `<article class="connection-person">${avatar(user)}<div><strong>${user.name}</strong><small>${label(user)}</small></div></article>`).join('') : '<p class="small-empty">When someone accepts your request, they’ll appear here.</p>';
  incoming.querySelectorAll('[data-respond]').forEach((button) => button.addEventListener('click', () => respond(button.dataset.id, button.dataset.respond)));
}
async function respond(id, action) { try { const data = await api(`/api/requests/${id}/respond`, { method: 'POST', body: JSON.stringify({ action }) }); feedback(data.message); await refreshDashboard(); } catch (error) { feedback(error.message, true); } }
let searchTimer;
$('#user-search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(searchUsers, 160); });
document.addEventListener('click', (event) => { if (!event.target.closest('.search-wrap')) $('#search-results').hidden = true; });
async function searchUsers() {
  const query = $('#user-search').value.trim(); const results = $('#search-results'); if (!query) { results.hidden = true; return; }
  try { const data = await api(`/api/users?query=${encodeURIComponent(query)}`); results.innerHTML = data.users.length ? data.users.map((user) => `<button class="search-result" data-user-id="${user.id}">${avatar(user)}<span><strong>${user.name}</strong><small>${label(user)}</small></span></button>`).join('') : '<div class="small-empty" style="padding:12px">No LoopIn members match that search yet.</div>'; results.hidden = false; results.querySelectorAll('[data-user-id]').forEach((button) => button.addEventListener('click', () => choosePerson(button.dataset.userId))); } catch (error) { feedback(error.message, true); }
}
async function choosePerson(id) {
  let person = network.students.find((user) => user.id === id); if (!person) person = (await api('/api/users?query=')).users.find((user) => user.id === id);
  $('#search-results').hidden = true; $('#user-search').value = person.name;
  try { const data = await api(`/api/path?to=${encodeURIComponent(id)}`); activePath = data.path.map((member) => member.id); showPath(data.path, data.degrees); updateGraphPath(); }
  catch (error) { activePath = []; updateGraphPath(); $('#path-empty').hidden = false; $('#path-empty').innerHTML = `<div class="empty-icon">+</div><p>${person.name} isn't in your verified network yet. Send a request to begin building your connection.</p><button class="connect-button" id="connect-person">Send connection request</button>`; $('#path-chain').hidden = true; $('#degree-stat').hidden = true; $('#path-title').textContent = `Meet ${person.name} directly`; $('#connect-person').addEventListener('click', () => sendRequest(person)); }
}
async function sendRequest(person) { try { const data = await api('/api/requests', { method: 'POST', body: JSON.stringify({ toUserId: person.id }) }); feedback(`${data.message} ${person.name} can accept it from their dashboard.`); $('#connect-person').disabled = true; $('#connect-person').textContent = 'Request sent'; } catch (error) { feedback(error.message, true); } }
function showPath(path, degrees) {
  $('#path-empty').hidden = true; const chain = $('#path-chain'); chain.hidden = false; chain.innerHTML = '';
  path.forEach((person, index) => { const item = document.createElement('div'); item.className = 'path-person'; item.innerHTML = `${avatar(person, 'path-avatar')}<strong>${person.name}</strong><small>${label(person)}</small>`; item.querySelector('.path-avatar').style.background = palette[index % palette.length]; chain.append(item); setTimeout(() => item.classList.add('show'), index * 230); if (index < path.length - 1) { const line = document.createElement('div'); line.className = 'path-line'; chain.append(line); setTimeout(() => line.classList.add('show'), index * 230 + 110); } });
  $('#path-title').textContent = degrees ? 'A verified way to say hello' : 'You found yourself'; const stat = $('#degree-stat'); stat.hidden = false; stat.querySelector('strong').textContent = degrees; stat.querySelector('span').textContent = degrees === 1 ? 'step away' : 'steps away';
}
function feedback(message, isError = false) { const target = $('#action-feedback'); target.textContent = message; target.classList.toggle('error', isError); setTimeout(() => { if (target.textContent === message) target.textContent = ''; }, 4600); }
function renderGraph(data) {
  const container = $('#network'); container.innerHTML = ''; $('#graph-empty').hidden = data.students.length > 1; const width = container.clientWidth, height = container.clientHeight; const nodes = data.students.map((person) => ({ ...person })), links = data.links.map((link) => ({ ...link }));
  const tooltip = d3.select(container).append('div').attr('class', 'graph-tooltip'); const svg = d3.select(container).append('svg').attr('viewBox', [0, 0, width, height]).attr('width', width).attr('height', height); const canvas = svg.append('g'); svg.call(d3.zoom().scaleExtent([.7, 2]).on('zoom', (event) => canvas.attr('transform', event.transform)));
  const link = canvas.append('g').selectAll('line').data(links).join('line').attr('stroke', '#bfcac4').attr('stroke-width', 1.5); const node = canvas.append('g').selectAll('.graph-node').data(nodes).join('g').attr('class', 'graph-node'); const breathe = node.append('g').attr('class', 'node-breathe').style('--node-delay', (d, i) => `-${(i * .37 % 2).toFixed(2)}s`); breathe.append('circle').attr('class', 'node-ring').attr('r', 15).attr('stroke', (d, i) => palette[i % palette.length]); breathe.append('circle').attr('r', 8).attr('fill', (d, i) => d.id === me.id ? '#1e6d5b' : palette[i % palette.length]); node.append('text').attr('class', 'node-label').attr('y', 28).text((d) => d.name.split(' ')[0]);
  node.on('mouseenter', (event, d) => tooltip.style('opacity', 1).style('left', `${event.offsetX + 11}px`).style('top', `${event.offsetY - 8}px`).html(`<strong>${d.name}</strong><br><span>${label(d)}</span>`)).on('mousemove', (event) => tooltip.style('left', `${event.offsetX + 11}px`).style('top', `${event.offsetY - 8}px`)).on('mouseleave', () => tooltip.style('opacity', 0));
  const sim = d3.forceSimulation(nodes).force('link', d3.forceLink(links).id((d) => d.id).distance(88).strength(.65)).force('charge', d3.forceManyBody().strength(-220)).force('center', d3.forceCenter(width / 2, height / 2)).force('collide', d3.forceCollide(31)).on('tick', () => { link.attr('x1', (d) => d.source.x).attr('y1', (d) => d.source.y).attr('x2', (d) => d.target.x).attr('y2', (d) => d.target.y); node.attr('transform', (d) => `translate(${d.x},${d.y})`); });
  node.call(d3.drag().on('start', (event) => { if (!event.active) sim.alphaTarget(.25).restart(); event.subject.fx = event.subject.x; event.subject.fy = event.subject.y; }).on('drag', (event) => { event.subject.fx = event.x; event.subject.fy = event.y; }).on('end', (event) => { if (!event.active) sim.alphaTarget(0); event.subject.fx = null; event.subject.fy = null; })); graphUi = { node, link }; updateGraphPath();
}
function updateGraphPath() { if (!graphUi) return; const pathNodes = new Set(activePath), pathLinks = new Set(activePath.slice(1).map((id, index) => [activePath[index], id].sort().join('|'))); graphUi.node.classed('path-node', (d) => pathNodes.has(d.id)).style('opacity', (d) => !activePath.length || pathNodes.has(d.id) ? 1 : .22); graphUi.link.attr('stroke', (d) => pathLinks.has([d.source.id || d.source, d.target.id || d.target].sort().join('|')) ? '#1e6d5b' : '#bfcac4').attr('stroke-width', (d) => pathLinks.has([d.source.id || d.source, d.target.id || d.target].sort().join('|')) ? 3 : 1.5).style('opacity', (d) => !activePath.length || pathLinks.has([d.source.id || d.source, d.target.id || d.target].sort().join('|')) ? 1 : .2); }
document.querySelectorAll('[data-auth]').forEach((button) => button.addEventListener('click', () => showAuth(button.dataset.auth)));
$('#login-form').addEventListener('submit', async (event) => { event.preventDefault(); try { const data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget))) }); showApp(data.user); } catch (error) { $('#auth-message').textContent = error.message; } });
$('#signup-form').addEventListener('submit', async (event) => { event.preventDefault(); try { const data = await api('/api/auth/signup', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget))) }); showApp(data.user); } catch (error) { $('#auth-message').textContent = error.message; } });
$('#logout').addEventListener('click', async () => { await api('/api/auth/logout', { method: 'POST' }); activePath = []; graphUi = null; showAuth(); });
api('/api/auth/me').then((data) => showApp(data.user)).catch(() => showAuth());
