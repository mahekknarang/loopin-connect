(() => {
  const side = document.querySelector('.side-column');
  if (!side) return;
  const card = document.createElement('section');
  card.className = 'card suggestions-card';
  card.innerHTML = `<div class="section-title"><div><p class="kicker">Discover LoopIn</p><h2>People to meet</h2></div></div><div id="suggestion-list" class="suggestion-list"></div>`;
  side.append(card);

  const avatar = (person) => `<span class="mini-avatar${person.avatarUrl ? ' avatar-image' : ''}" style="${person.avatarUrl ? `background-image:url('${person.avatarUrl}')` : ''}">${person.initials}</span>`;
  const label = (person) => person.club || person.community || 'LoopIn member';
  const load = async () => {
    try {
      const response = await fetch('/api/suggestions', { cache: 'no-store' });
      const data = await response.json();
      const list = document.querySelector('#suggestion-list');
      if (!response.ok) throw new Error(data.error);
      list.innerHTML = data.users.length ? data.users.map((person) => `<article class="suggestion">${avatar(person)}<div><strong>${person.name}</strong><small>${label(person)}</small>${person.helpWith ? `<small class="help-tag">${person.helpWith}</small>` : ''}</div><button class="suggest-connect" data-id="${person.id}" aria-label="Connect with ${person.name}">Connect</button></article>`).join('') : '<p class="small-empty">More people will appear here as they join LoopIn.</p>';
      list.querySelectorAll('[data-id]').forEach((button) => button.addEventListener('click', async () => {
        try {
          const result = await fetch('/api/requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ toUserId: button.dataset.id }) });
          const payload = await result.json();
          if (!result.ok) throw new Error(payload.error);
          button.textContent = 'Sent'; button.disabled = true; load();
        } catch (error) { alert(error.message); }
      }));
    } catch (error) { console.warn('Could not load suggestions', error); }
  };
  window.loadLoopInSuggestions = load;
  document.addEventListener('loopin:authenticated', load);
})();
