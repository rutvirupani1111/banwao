// Photo picker: shrinks each photo on the phone, uploads it, shows progress, retry and remove.
import { h, mount, icon, t, shrinkImage, errorText, viewImage, toast } from './core.js?v=3';

// upload(payload) must return { id, url }. initial: [{ id, url }]. onChange gets the list of uploaded ids.
export function photoPicker({ max = 1, upload, initial = [], onChange, label, id }) {
  const items = initial.map((x) => ({ id: x.id, url: x.url, state: 'done' }));
  const root = h('div', { class: 'uploads', role: 'group', 'aria-label': label || t('Photos') });
  const live = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  const wrap = h('div', null, root, live);
  const changed = () => onChange && onChange(items.filter((x) => x.state === 'done').map((x) => x.id), items);

  async function send(item) {
    item.state = 'uploading';
    draw();
    try {
      if (!item.payload) item.payload = await shrinkImage(item.file);
      item.preview = item.payload.preview;
      draw();
      const r = await upload({ data: item.payload.data, width: item.payload.width, height: item.payload.height });
      item.id = r.id;
      item.url = r.url;
      item.state = 'done';
      live.textContent = t('Photo added.');
    } catch (err) {
      item.state = 'failed';
      item.error = errorText(err);
      live.textContent = item.error;
      if (err.code === 'unsupported_image' || err.code === 'photo_too_big' || err.code === 'storage_full') {
        items.splice(items.indexOf(item), 1);
        toast(item.error, 'bad');
      }
    }
    draw();
    changed();
  }

  function draw() {
    const tiles = items.map((item) => {
      const src = item.preview || item.url;
      const remove = h('button', { class: 'btn up-x', type: 'button', 'aria-label': t('Remove photo') }, icon('x'));
      remove.addEventListener('click', () => { items.splice(items.indexOf(item), 1); draw(); changed(); });
      const img = src ? h('img', { src, alt: '' }) : h('div', { style: 'height:100%;display:grid;place-items:center' }, icon('image'));
      let state = null;
      if (item.state === 'uploading') state = h('span', { class: 'up-state' }, t('Uploading'));
      if (item.state === 'failed') {
        state = h('button', { class: 'up-state', type: 'button', style: 'border:0;width:100%;cursor:pointer;background:#7a1a14', onclick: () => send(item) }, t('Failed. Tap to retry'));
      }
      const view = item.state === 'done' ? h('button', { type: 'button', class: 'sr-only', onclick: () => viewImage(item.url) }, t('View photo')) : null;
      return h('div', { class: `up-tile ${item.state === 'failed' ? 'failed' : ''}` }, img, state, view, remove);
    });
    const busy = items.some((x) => x.state === 'uploading');
    if (items.length < max) {
      const input = h('input', { type: 'file', accept: 'image/*', id: id || undefined, disabled: busy });
      input.addEventListener('change', () => {
        const files = [...input.files].slice(0, max - items.length);
        for (const file of files) {
          const item = { file, state: 'uploading' };
          items.push(item);
          send(item);
        }
        input.value = '';
      });
      tiles.push(h('label', { class: 'up-add' }, input, icon('camera', 'i-lg'), h('span', null, items.length ? t('Add another') : t('Add photo'))));
    }
    mount(root, tiles);
  }
  draw();
  return {
    el: wrap,
    ids: () => items.filter((x) => x.state === 'done').map((x) => x.id),
    saved: () => items.filter((x) => x.state === 'done').map((x) => ({ id: x.id, url: x.url })),
    pending: () => items.some((x) => x.state === 'uploading'),
    failed: () => items.some((x) => x.state === 'failed'),
    focus: () => { const i = root.querySelector('input,button'); if (i) i.focus(); },
  };
}
