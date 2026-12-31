import { execSync } from "node:child_process";

try {
    execSync("rider gid", {
        stdio: "ignore"
    });
} catch {
    console.log("Downloading and installing rider...")
    execSync("curl -fsSL https://dist.dcts.community/api/package/rider-cli/install.sh | bash", {
        stdio: "inherit",
        shell: true
    });
}

execSync("rider install", {
    stdio: "inherit"
});

const {default: FrontendLibs} = await import("@hackthedev/frontend-libs");
let result = await FrontendLibs.install("@hackthedev/chat-tools@1.0.2", "./public/js/libs");
if(!result.success && !result.skipped) throw new Error(result.message);
