import mongoose from 'mongoose';

/**
 * Empties Kintriva's database before launch: every account, community, event, certificate,
 * message and setting. Collections and their indexes stay, so the server starts cleanly; on its
 * next start it adds FUT Minna back to the school list by itself.
 *
 * It can't be undone, so it asks for the database's name:
 *   npm run backup                         (first, so a mistake can be undone)
 *   npm run wipe                           (shows what is there, deletes nothing)
 *   npm run wipe -- --confirm=<db name>    (deletes everything)
 *
 * Then restart the backend: with ADMIN_EMAIL and ADMIN_PASSWORD set on the host, it makes your
 * admin account again.
 *
 * Pictures in file storage (Cloudflare R2) are not touched: empty that bucket in Cloudflare.
 */
async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set. Put it in backend/.env first.');
  await mongoose.connect(uri);
  const db = mongoose.connection.db!;
  const name = db.databaseName;
  const collections = (await db.listCollections().toArray()).map((c) => c.name).filter((n) => !n.startsWith('system.')).sort();

  let total = 0;
  console.log(`Database: ${name}`);
  for (const c of collections) {
    const n = await db.collection(c).countDocuments();
    total += n;
    if (n) console.log(`  ${c}: ${n}`);
  }
  console.log(`  ${total} records in ${collections.length} collections`);

  const confirm = process.argv.find((a) => a.startsWith('--confirm='))?.slice('--confirm='.length);
  if (confirm !== name) {
    console.log(`\nNothing deleted. To delete all of it, run: npm run wipe -- --confirm=${name}`);
    await mongoose.disconnect();
    return;
  }

  console.log('\nDeleting…');
  for (const c of collections) {
    const { deletedCount } = await db.collection(c).deleteMany({});
    if (deletedCount) console.log(`  ${c}: ${deletedCount} deleted`);
  }
  console.log('\nDone. Redeploy or restart the backend: it adds FUT Minna back and, if ADMIN_EMAIL and ADMIN_PASSWORD are set, your admin account.');
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
