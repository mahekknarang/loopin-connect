(() => {
  const input = document.querySelector('#avatar-input');
  const preview = document.querySelector('#profile-avatar-preview');
  const editor = document.querySelector('.avatar-editor');
  if (!input || !preview || !editor) return;

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.id = 'remove-avatar';
  remove.className = 'remove-photo-button';
  remove.textContent = 'Remove photo';
  remove.hidden = true;
  editor.append(remove);

  new MutationObserver(() => {
    const dialog = document.querySelector('#profile-dialog');
    if (dialog?.open) remove.hidden = !preview.classList.contains('avatar-image');
  }).observe(document.querySelector('#profile-dialog'), { attributes: true, attributeFilter: ['open'] });

  input.addEventListener('change', () => {
    const [file] = input.files;
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      input.value = '';
      alert('Choose a JPG, PNG, or WebP image under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      preview.style.backgroundImage = `url('${reader.result}')`;
      preview.classList.add('avatar-image');
      preview.textContent = '';
      remove.hidden = false;
    });
    reader.readAsDataURL(file);
  });

  remove.addEventListener('click', async () => {
    if (!confirm('Remove your profile photo?')) return;
    try {
      const response = await fetch('/api/profile/avatar', { method: 'DELETE', headers: { 'Content-Type': 'application/json' } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not remove photo.');
      input.value = '';
      preview.style.backgroundImage = '';
      preview.classList.remove('avatar-image');
      preview.textContent = body.user.initials;
      const header = document.querySelector('#header-avatar');
      if (header) { header.style.backgroundImage = ''; header.classList.remove('avatar-image'); header.textContent = body.user.initials; }
      remove.hidden = true;
    } catch (error) { alert(error.message); }
  });
})();
