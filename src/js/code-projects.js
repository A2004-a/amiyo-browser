/** Projects of the Code Tester, kept on this computer. Each has its own entry, so two windows do not overwrite each other. */
const CodeProjects = {
  PREFIX: 'aether-code:',
  MAX_SIZE: 5 * 1024 * 1024,
  MAX_FILES: 200,

  TEMPLATES: {
    simple: { title: 'Simple page', name: 'My page', files: () => [{ name: 'index.html', code: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>My page</title>
  <style>
    body { font-family: system-ui, sans-serif; text-align: center; padding: 40px; }
    button { font: inherit; padding: 10px 20px; cursor: pointer; }
  </style>
</head>
<body>
  <h1>Hello!</h1>
  <button id="button">Click me</button>

  <script>
    let clicks = 0;
    document.getElementById('button').onclick = () => {
      clicks++;
      console.log('Clicked', clicks);
    };
  </script>
</body>
</html>
` }] },
    separate: { title: 'Page with CSS and JavaScript files', name: 'My site', files: () => [{ name: 'index.html', code: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>To-do list</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <h1>To-do list</h1>
  <form id="form">
    <input id="text" placeholder="What needs doing?" required>
    <button>Add</button>
  </form>
  <ul id="list"></ul>
  <script src="script.js"></script>
</body>
</html>
` }, { name: 'style.css', code: `body {
  max-width: 420px;
  margin: 40px auto;
  padding: 0 20px;
  font-family: system-ui, sans-serif;
}

form {
  display: flex;
  gap: 8px;
}

input {
  flex: 1;
}

input, button {
  padding: 10px;
  font: inherit;
}

li {
  padding: 6px 0;
  cursor: pointer;
}

.done {
  opacity: 0.5;
  text-decoration: line-through;
}
` }, { name: 'script.js', code: `const form = document.getElementById('form');
const text = document.getElementById('text');
const list = document.getElementById('list');

form.addEventListener('submit', event => {
  event.preventDefault();
  const item = document.createElement('li');
  item.textContent = text.value;
  item.onclick = () => item.classList.toggle('done');
  list.append(item);
  text.value = '';
});
` }] },
    canvas: { title: 'Canvas animation', name: 'Animation', files: () => [{ name: 'index.html', code: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Bouncing ball</title>
  <style>
    body { margin: 0; background: #0b0f14; overflow: hidden; }
    canvas { display: block; }
  </style>
</head>
<body>
  <canvas id="canvas"></canvas>
  <script>
    const canvas = document.getElementById('canvas');
    const draw = canvas.getContext('2d');
    const ball = { x: 80, y: 80, dx: 3, dy: 2, size: 24 };

    function resize() {
      canvas.width = innerWidth;
      canvas.height = innerHeight;
    }
    addEventListener('resize', resize);
    resize();

    function frame() {
      ball.x += ball.dx;
      ball.y += ball.dy;
      if (ball.x < ball.size) ball.dx = Math.abs(ball.dx);
      if (ball.x > canvas.width - ball.size) ball.dx = -Math.abs(ball.dx);
      if (ball.y < ball.size) ball.dy = Math.abs(ball.dy);
      if (ball.y > canvas.height - ball.size) ball.dy = -Math.abs(ball.dy);

      draw.clearRect(0, 0, canvas.width, canvas.height);
      draw.fillStyle = '#35d8f2';
      draw.beginPath();
      draw.arc(ball.x, ball.y, ball.size, 0, Math.PI * 2);
      draw.fill();
      requestAnimationFrame(frame);
    }
    frame();
  </script>
</body>
</html>
` }] },
    empty: { title: 'Empty page', name: 'Empty page', files: () => [{ name: 'index.html', code: '' }] }
  },

  create(name, files) {
    return { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, name, files, updated: Date.now() };
  },

  fromTemplate(key) {
    const t = this.TEMPLATES[key];
    return this.create(this.freeName(t.name), t.files());
  },

  freeName(name) {
    const used = new Set(this.list().map(p => p.name));
    if (!used.has(name)) return name;
    for (let i = 2; ; i++) if (!used.has(`${name} ${i}`)) return `${name} ${i}`;
  },

  /** Newest first */
  list() {
    const all = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      const project = key.startsWith(this.PREFIX) && this.read(key);
      if (project) all.push({ id: project.id, name: project.name, updated: project.updated });
    }
    return all.sort((a, b) => b.updated - a.updated);
  },

  read(key) {
    try {
      const p = JSON.parse(localStorage.getItem(key));
      return p && p.id && Array.isArray(p.files) && p.files.length ? p : null;
    } catch (e) { return null; }
  },

  load(id) { return this.read(this.PREFIX + id); },

  /** False if there is no room left */
  save(project) {
    project.updated = Date.now();
    try { localStorage.setItem(this.PREFIX + project.id, JSON.stringify(project)); return true; } catch (e) { return false; }
  },

  remove(id) { localStorage.removeItem(this.PREFIX + id); },

  /** Why a file name cannot be used, or '' */
  nameProblem(name, files, self = null) {
    if (!name) return 'Type a file name.';
    if (name.length > 150 || /[\\:*?"<>|#%\0-\x1f]/.test(name) || name.split('/').some(p => !p.trim() || p === '.' || p === '..')) return 'This name cannot be used.';
    if (files.some(f => f !== self && f.name.toLowerCase() === name.toLowerCase())) return 'There is already a file with this name.';
    return '';
  },

  /** Text becomes { name, code }, anything else { name, data } in base64 */
  async readFile(file, name) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
    if (wide || !bytes.subarray(0, 8000).includes(0)) {
      try { return { name, code: new TextDecoder(wide ? 'utf-16le' : 'utf-8', { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n') }; } catch (e) { /* not text */ }
    }
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { name, data: btoa(s) };
  }
};
