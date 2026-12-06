// Shared version-consistency check, used by the local pre-push hook
// (.githooks/pre-push) and by CI (.github/workflows/version-check.yml).
// Fails (exit 1) when the version files disagree, so the push is blocked
// locally or flagged in CI before a tag release is cut.
const path = require("node:path");

const root = path.join(__dirname, "..");
const manifest = require(path.join(root, "manifest.json"));
const pkg = require(path.join(root, "package.json"));
const lock = require(path.join(root, "package-lock.json"));
const versions = require(path.join(root, "versions.json"));

const failures = [];
if (manifest.version !== pkg.version) {
    failures.push(`manifest.json (${manifest.version}) != package.json (${pkg.version})`);
}
if (lock.packages[""].version !== pkg.version) {
    failures.push(`package-lock.json (${lock.packages[""].version}) != package.json (${pkg.version})`);
}
if (versions[manifest.version] === undefined) {
    failures.push(`versions.json has no entry for ${manifest.version}`);
}

if (failures.length > 0) {
    console.error("Version files out of sync:");
    for (const failure of failures) {
        console.error(` - ${failure}`);
    }
    console.error("Fix: bump manifest.json, package.json, package-lock.json and versions.json together before tagging.");
    process.exit(1);
}

console.log(`OK: all version files agree on ${manifest.version}`);
