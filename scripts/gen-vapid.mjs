import webpush from 'web-push';
const k = webpush.generateVAPIDKeys();
console.log('VAPID_PUBLIC_KEY=' + k.publicKey);
console.log('VAPID_PRIVATE_KEY=' + k.privateKey);
console.log('\nPublic key -> Vercel env VITE_VAPID_PUBLIC_KEY and Supabase secret VAPID_PUBLIC_KEY.');
console.log('Private key -> Supabase secret VAPID_PRIVATE_KEY ONLY. Never commit it.');
