(() => {
  const classFor = (role) => `role-${String(role || 'Student').toLowerCase().replace(/\s+/g, '-')}`;
  const applyRole = (user) => {
    document.querySelectorAll('#header-role, #menu-role, #profile-role').forEach((tag) => {
      tag.textContent = user.role || 'Student';
      tag.className = `role-badge ${classFor(user.role)}`;
    });
  };
  const decorateGraph = () => {
    document.querySelectorAll('.graph-node').forEach((node) => {
      const role = node.__data__?.role;
      if (!role) return;
      node.classList.add(classFor(role));
      const label = node.querySelector('.node-label');
      if (label && !label.dataset.role) {
        label.dataset.role = role;
        label.textContent = `${label.textContent} · ${role === 'Student' ? 'S' : role[0]}`;
      }
    });
  };
  const network = document.querySelector('#network');
  if (network) new MutationObserver(decorateGraph).observe(network, { childList: true, subtree: true });
  fetch('/api/auth/me', { cache: 'no-store' }).then((response) => response.ok ? response.json() : null).then((data) => data && applyRole(data.user)).catch(() => {});
})();
