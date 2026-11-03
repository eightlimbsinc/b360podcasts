// Add emails to the allowlist in the local Firestore emulator.
// Usage: node scripts/seed-emulator.mjs you@example.com [more@example.com ...]
const host = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const project = process.env.GCLOUD_PROJECT || "demo-evolve";
const emails = process.argv.slice(2).map((e) => e.toLowerCase());
if (!emails.length) {
  console.error("Usage: node scripts/seed-emulator.mjs you@example.com");
  process.exit(1);
}
for (const email of emails) {
  const url = `http://${host}/v1/projects/${project}/databases/(default)/documents/allowlist?documentId=${encodeURIComponent(email)}`;
  // "Bearer owner" bypasses security rules; it only works against the emulator.
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { added_at: { timestampValue: new Date().toISOString() } } }),
  });
  console.log(res.ok ? `Allowed ${email}` : `Failed for ${email}: ${res.status} ${await res.text()}`);
}
