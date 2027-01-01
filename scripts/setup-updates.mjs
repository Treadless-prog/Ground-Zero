import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, makeKeys, configure, config } from '../updater.mjs';
const repo=process.argv[2];
if(!repo){console.error('Usage: npm run configure-updates -- OWNER/REPO');process.exit(1)}
const d=join(ROOT,'updates');mkdirSync(d,{recursive:true});
const priv=join(d,'signing-private.pem'),pub=join(d,'signing-public.pem');
if(existsSync(priv)!==existsSync(pub))throw Error('Signing key pair is incomplete; restore the missing key before continuing.');
if(!existsSync(priv)){if(config())throw Error('An update channel is already configured; restore the original signing keys rather than generating a new pair.');const keys=makeKeys();writeFileSync(priv,keys.privateKey,{flag:'wx',mode:0o600});writeFileSync(pub,keys.publicKey,{flag:'wx'});}
configure(repo,readFileSync(pub,'utf8'));
console.log('Configured '+repo+'. Update checks begin next launch.\nPrivate signing key saved in updates/signing-private.pem. Keep it secret; add it to your GitHub repository Actions secret GROUND_ZERO_SIGNING_KEY. Never commit this file.');
