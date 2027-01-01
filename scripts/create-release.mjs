import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, buildRelease, releaseFile } from '../updater.mjs';
const key=process.env.GROUND_ZERO_SIGNING_KEY??readFileSync(join(ROOT,'updates','signing-private.pem'),'utf8');
writeFileSync(join(ROOT,releaseFile),buildRelease(ROOT,key,process.env.RELEASE_NOTES||''));
console.log('Signed '+releaseFile);
