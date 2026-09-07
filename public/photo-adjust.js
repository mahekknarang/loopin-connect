(() => {
  const input = document.querySelector('#avatar-input');
  const avatarPreview = document.querySelector('#profile-avatar-preview');
  if (!input || !avatarPreview) return;

  const dialog = document.createElement('dialog');
  dialog.className = 'crop-dialog';
  dialog.innerHTML = `<form method="dialog" class="crop-panel"><div class="dialog-heading"><div><p class="kicker">Adjust your photo</p><h2>Choose the right framing</h2></div><button class="close-button" value="cancel" aria-label="Cancel photo adjustment">×</button></div><div class="crop-stage"><img id="crop-source" alt="Preview of selected profile photo" /></div><label class="zoom-control">Zoom <input id="crop-zoom" type="range" min="1" max="3" value="1" step="0.01" /><span id="zoom-label">100%</span></label><p class="crop-note">Your photo is cropped to a square for your profile avatar.</p><div class="crop-actions"><button class="secondary-button" value="cancel">Cancel</button><button id="apply-crop" class="primary-button" value="default">Use this photo <span>→</span></button></div></form>`;
  document.body.append(dialog);

  const stage = dialog.querySelector('.crop-stage');
  const image = dialog.querySelector('#crop-source');
  const zoom = dialog.querySelector('#crop-zoom');
  const zoomLabel = dialog.querySelector('#zoom-label');
  let originalFile;
  let position = { x: 0, y: 0 };
  let dragStart = null;
  const clamp = (value) => Math.max(-1, Math.min(1, value));
  const render = () => {
    const scale = Number(zoom.value);
    const maxOffset = stage.clientWidth * Math.max(.18, scale - 1) / 2;
    image.style.transform = `translate(${position.x * maxOffset}px, ${position.y * maxOffset}px) scale(${scale})`;
    zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  };
  zoom.addEventListener('input', render);

  input.addEventListener('change', () => {
    const [file] = input.files;
    if (!file || !file.type.startsWith('image/')) return;
    originalFile = file;
    zoom.value = '1';
    position = { x: 0, y: 0 };
    image.src = URL.createObjectURL(file);
    image.onload = render;
    dialog.showModal();
  });

  stage.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    stage.setPointerCapture(event.pointerId);
    dragStart = { x: event.clientX, y: event.clientY, position: { ...position } };
    stage.classList.add('is-dragging');
  });
  stage.addEventListener('pointermove', (event) => {
    if (!dragStart) return;
    const range = Math.max(stage.clientWidth * .22, stage.clientWidth * (Number(zoom.value) - 1) / 2);
    const sourceSize = Math.min(image.naturalWidth, image.naturalHeight) / Number(zoom.value);
    position.x = image.naturalWidth > sourceSize ? clamp(dragStart.position.x + (event.clientX - dragStart.x) / range) : 0;
    position.y = image.naturalHeight > sourceSize ? clamp(dragStart.position.y + (event.clientY - dragStart.y) / range) : 0;
    render();
  });
  const endDrag = () => { dragStart = null; stage.classList.remove('is-dragging'); };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  dialog.querySelector('#apply-crop').addEventListener('click', (event) => {
    event.preventDefault();
    if (!image.naturalWidth) return;
    const scale = Number(zoom.value);
    const sourceSize = Math.min(image.naturalWidth, image.naturalHeight) / scale;
    const sx = (image.naturalWidth - sourceSize) / 2 + position.x * (image.naturalWidth - sourceSize) / 2;
    const sy = (image.naturalHeight - sourceSize) / 2 + position.y * (image.naturalHeight - sourceSize) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 640;
    canvas.getContext('2d').drawImage(image, sx, sy, sourceSize, sourceSize, 0, 0, 640, 640);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const adjusted = new File([blob], `profile-photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
      const transfer = new DataTransfer();
      transfer.items.add(adjusted);
      input.files = transfer.files;
      avatarPreview.style.backgroundImage = `url('${canvas.toDataURL('image/jpeg', .9)}')`;
      avatarPreview.classList.add('avatar-image');
      avatarPreview.textContent = '';
      dialog.close();
    }, 'image/jpeg', .9);
  });

  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'cancel') input.value = '';
    if (image.src.startsWith('blob:')) URL.revokeObjectURL(image.src);
  });
})();
