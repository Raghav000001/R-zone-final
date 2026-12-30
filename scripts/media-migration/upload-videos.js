// Upload public/*.mp4 to Cloudinary (rzone/videos/<name>), with retries.
// Writes video-urls.json: { "/file.mp4": "https://res.cloudinary.com/..." }
const cloudinary = require('cloudinary').v2;
const fs = require('fs');
const path = require('path');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const outFile = path.join(__dirname, 'video-urls.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withRetry(fn, label, tries = 6) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      const msg = (e && (e.message || (e.error && e.error.message))) || JSON.stringify(e);
      if (i >= tries) throw new Error(`${label}: ${msg}`);
      console.error(`  retry ${i}/${tries - 1} for ${label} (${msg})`);
      await sleep(3000 * i);
    }
  }
}

(async () => {
  const dir = process.argv[2];
  const map = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : {};
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.mp4')).sort()) {
    if (map['/' + f]) { console.error(`skip ${f} (already uploaded)`); continue; }
    const r = await withRetry(() => cloudinary.uploader.upload(path.join(dir, f), {
      resource_type: 'video',
      public_id: `rzone/videos/${path.basename(f, '.mp4')}`,
      overwrite: true,
      timeout: 600000,
    }), f);
    if (!r || !r.secure_url) throw new Error(`${f}: no URL returned`);
    map['/' + f] = r.secure_url;
    fs.writeFileSync(outFile, JSON.stringify(map, null, 2));
    console.error(`uploaded ${f} (${(r.bytes / 1e6).toFixed(1)} MB)`);
  }
  console.log(JSON.stringify(map, null, 2));
})().catch((e) => { console.error('ERR', e.message || e); process.exit(1); });
