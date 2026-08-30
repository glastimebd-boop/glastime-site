// netlify/functions/notify-whatsapp.js
//
// ওয়েবসাইটের ট্র্যাশ কাউন্টার লিমিট পার হলে ব্রাউজার থেকে এই ফাংশনটা কল হয়,
// এবং এটা CallMeBot-এর মাধ্যমে এডমিনের WhatsApp নাম্বারে একটা মেসেজ পাঠায়।

const admin = require('firebase-admin');

if (!admin.apps.length) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}
const db = admin.firestore();

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ ok: false, error: 'Method not allowed' }) };
  }

  try {
    const snap = await db.collection('meta').doc('trashCounter').get();
    const data = snap.exists ? snap.data() : { count: 0, limit: 50 };
    const count = data.count || 0;
    const limitVal = data.limit || 50;

    const phone = process.env.CALLMEBOT_PHONE;
    const apikey = process.env.CALLMEBOT_APIKEY;
    if (!phone || !apikey) {
      return { statusCode: 500, body: JSON.stringify({ ok: false, error: 'CallMeBot config missing' }) };
    }

    const message =
      `🔔 GLASTIME Cloudinary Cleanup\n` +
      `ডিলিট হওয়া ফাইল জমেছে: ${count} টি (লিমিট: ${limitVal})\n` +
      `এডমিন প্যানেলে গিয়ে "এখনই ক্লিন করুন" বাটনে চাপ দিন।`;

    const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(message)}&apikey=${encodeURIComponent(apikey)}`;
    const res = await fetch(url);
    const text = await res.text();

    return { statusCode: 200, body: JSON.stringify({ ok: true, callmebotResponse: text }) };
  } catch (e) {
    console.error('notify-whatsapp error:', e);
    return { statusCode: 500, body: JSON.stringify({ ok: false, error: e.message }) };
  }
};
