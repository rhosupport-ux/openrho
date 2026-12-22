import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const [web, three, output] = process.argv.slice(2).map(input => path.resolve(input));
if (!web || !three || !output) {
  throw new Error('Usage: node capture-orb.mjs NORTH_STAR_WEB THREE_MODULE OUTPUT_DIRECTORY');
}

const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const sourceFile = path.join(web, 'js/rho1-view.js');
const source = await readFile(sourceFile, 'utf8');
const hook = 'scene.add(rho.root);';
if (source.split(hook).length !== 2) throw new Error('The pinned rho1 view has changed');
// Expose render passes on the localhost copy so all layers share the same
// canonical camera, geometry and simulation tick. The original source stays intact.
const captureView = source.replace(hook, `${hook}
 const solid = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
 const outer = rho.outer.front;
 const layers = {
   rim: [outer],
   plasma: [rho.coreGroup],
   swimmers: [rho.lights.front, rho.lights.back],
 };
 window.captureRho = (layer) => {
   const children = [...rho.body.children];
   const previous = children.map(object => object.visible);
   const material = outer.material;
   if (layer !== 'source') {
     children.forEach(object => { object.visible = layers[layer].includes(object); });
     if (layer === 'rim') outer.material = solid;
   }
   try {
     renderer.setClearColor(0, 1);
     renderer.render(scene, camera);
     return canvas.toDataURL('image/png').split(',')[1];
   } finally {
     renderer.setClearColor(0, 0);
     outer.material = material;
     children.forEach((object, index) => { object.visible = previous[index]; });
   }
 };
`);
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const file = url.pathname === '/vendor/three.module.js' ? three : path.join(web, url.pathname);
  if ((file !== three && !file.startsWith(`${web}${path.sep}`)) || !(await stat(file).catch(() => null))?.isFile()) {
    response.writeHead(404).end();
    return;
  }
  response.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
  if (file === sourceFile) {
    response.end(captureView);
    return;
  }
  createReadStream(file).pipe(response);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

let browser;
try {
  const layers = ['source', 'rim', 'plasma', 'swimmers'];
  await Promise.all(layers.map(layer => mkdir(path.join(output, layer), { recursive: true })));
  browser = await chromium.launch({
    executablePath: process.env.ORB_CHROMIUM,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 420, height: 420 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.addInitScript(() => {
    // Advance the original view's RAF callback at 30 Hz, independent of screenshot speed.
    const request = window.requestAnimationFrame.bind(window);
    const cancel = window.cancelAnimationFrame.bind(window);
    let next = null;
    let time = performance.now();
    window.requestAnimationFrame = callback => {
      if (callback.name !== 'tick') return request(callback);
      if (!next) time = Math.max(time, performance.now());
      next = callback;
      return -1;
    };
    window.cancelAnimationFrame = id => {
      if (id === -1) next = null;
      else cancel(id);
    };
    window.stepRho = count => {
      if (!next) throw new Error('Waiting for the rho1 view to schedule a frame');
      for (let frame = 0; frame < count; frame++) next(time += 1000 / 30);
      return true;
    };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/orb.html`);
  await page.addStyleTag({ content: '.orbPage .orbCtl { display: none !important }' });
  await page.waitForFunction(() => document.querySelector('.orbCtl'));
  await page.evaluate(() => window.stepRho(120));
  for (let frame = 0; frame < 80; frame++) {
    const captures = await page.evaluate(names => {
      window.stepRho(2);
      return names.map(name => window.captureRho(name));
    }, layers);
    await Promise.all(captures.map((image, index) => writeFile(
      path.join(output, layers[index], `${String(frame).padStart(3, '0')}.png`), Buffer.from(image, 'base64'),
    )));
  }
  if (pageErrors.length) throw new Error(pageErrors.join('\n'));
  console.log(`Captured 80 idle rho1 frames at 15 fps in ${output}`);
} finally {
  await browser?.close();
  server.close();
}
