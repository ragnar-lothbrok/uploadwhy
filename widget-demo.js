const input = document.getElementById('photo');
const log = document.getElementById('log');
const lines = [];
const say = (text) => { lines.push(text); log.textContent = lines.slice(-6).join('\n'); };
input.addEventListener('change', () => say(`change: the form holds ${input.files[0]?.name ?? 'no file'}`));
input.addEventListener('filemend:checked', (e) => say(`filemend:checked: ${e.detail.diagnosis.ok ? 'meets the rules' : e.detail.diagnosis.problems.map((p) => p.code).join(', ')}`));
input.addEventListener('filemend:fixed', (e) => say(`filemend:fixed: ${e.detail.file.name}, ${Math.round(e.detail.file.size / 1024)} KB`));
document.getElementById('sample').addEventListener('click', async () => {
  const blob = await (await fetch('samples/holiday.jpg')).blob();
  const dt = new DataTransfer();
  dt.items.add(new File([blob], 'holiday.jpg', { type: 'image/jpeg' }));
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
});
