// netlify/functions/cloudinary-cleanup.js
//
// এডমিন প্যানেলের "এখনই ক্লিন করুন" বাটনে চাপ দিলে এই ফাংশনটা কল হয়।
// কাজ: Firestore-এর 'mediaTrash' কালেকশনে জমে থাকা সব ফাইল Cloudinary থেকে
// আসলেই ডিলিট করে, তারপর Firestore ট্র্যাশ লিস্ট ও কাউন্টার খালি করে দেয়।

const admin = require('firebase-admin');
const { v2: cloudinary } = require('cloudinary');

if (!admin.apps.length) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
}
const db = admin.firestore();

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ ok: false, error: 'Method not allowed' }) };
  }

  try {
    const authHeader = event.headers.authorization || event.headers.Authorization || '';
    const token = authHeader.replace('Bearer ', '');
    if (!token) throw new Error('No token');
    await admin.auth().verifyIdToken(token);
  } catch (e) {
    return { statusCode: 401, body: JSON.stringify({ ok: false, error: 'Unauthorized' }) };
  }

  try {
    const snap = await db.collection('mediaTrash').get();
    if (snap.empty) {
      return { statusCode: 200, body: JSON.stringify({ ok: true, deleted: 0, message: 'Trash already empty' }) };
    }

    const groups = {};
    snap.forEach(doc => {
      const d = doc.data();
      const type = d.resourceType === 'video' ? 'video' : 'image';
      groups[type] = groups[type] || [];
      groups[type].push(d.publicId);
    });

    let deletedCount = 0;
    const failedIds = [];

    for (const type of Object.keys(groups)) {
      const ids = groups[type];
      for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        try {
          const result = await cloudinary.api.delete_resources(batch, { resource_type: type });
          Object.keys(result.deleted || {}).forEach(pid => {
            const status = result.deleted[pid];
            if (status === 'deleted' || status === 'not_found') {
              deletedCount++;
            } else {
              failedIds.push(pid);
            }
          });
        } catch (batchErr) {
          console.error('Cloudinary batch delete error:', batchErr);
          failedIds.push(...batch);
        }
      }
    }

    const batchWrite = db.batch();
    snap.forEach(doc => {
      const d = doc.data();
      if (!failedIds.includes(d.publicId)) {
        batchWrite.delete(doc.ref);
      }
    });
    batchWrite.set(
      db.collection('meta').doc('trashCounter'),
      { count: failedIds.length, notified: false },
      { merge: true }
    );
    await batchWrite.commit();

    return {
      statusCode: 200,
      body: JSON.stringify({ ok: true, deleted: deletedCount, failed: failedIds.length })
    };
  } catch (e) {
    console.error('cloudinary-cleanup error:', e);
    return { statusCode: 500, body: JSON.stringify({ ok: false, error: e.message }) };
  }
};
