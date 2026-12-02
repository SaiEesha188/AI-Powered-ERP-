// Prints a fresh VAPID key pair for Web Push. Put the two lines in .env and restart the API.
// Usage: node apps/api/scripts/vapid-keys.mjs
import { generateVAPIDKeys } from 'web-push';

const keys = generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log('VAPID_SUBJECT=mailto:admin@example.com');
