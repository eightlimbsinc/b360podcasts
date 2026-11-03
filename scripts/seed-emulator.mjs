// Add people to the allowlist in the local Firestore emulator.
// Usage: node scripts/seed-emulator.mjs email[:group[:Name]] ...
//   group is "content" (Emma or Mel), "final" (Caroline) or omitted for non-approvers.
// Example: node scripts/seed-emulator.mjs raffy@8limbsinc.net emma@blend360.com:content:Emma caroline@blend360.com:final:Caroline
const host = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const project = process.env.GCLOUD_PROJECT || "demo-evolve";
const args = process.argv.slice(2);
if (!args.length) {
  console.error("Usage: node scripts/seed-emulator.mjs email[:group[:Name]] ...");
  process.exit(1);
}
for (const arg of args) {
  const [rawEmail, group, name] = arg.split(":");
  const email = rawEmail.toLowerCase();
  if (group && group !== "content" && group !== "final") {
    console.error(`Unknown group "${group}" for ${email}; use content or final.`);
    process.exit(1);
  }
  const fields = { added_at: { timestampValue: new Date().toISOString() } };
  if (group) fields.approval_group = { stringValue: group };
  if (name) fields.name = { stringValue: name };
  const url = `http://${host}/v1/projects/${project}/databases/(default)/documents/allowlist/${encodeURIComponent(email)}`;
  // PATCH creates or replaces. "Bearer owner" bypasses security rules; it only works against the emulator.
  const res = await fetch(url, {
    method: "PATCH",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  console.log(res.ok ? `Allowed ${email}${group ? ` (approver: ${group})` : ""}` : `Failed for ${email}: ${res.status} ${await res.text()}`);
}
