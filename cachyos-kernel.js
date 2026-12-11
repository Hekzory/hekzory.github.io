import { setTimeout as delay } from "node:timers/promises";

const packageUrl = "https://dashboard.cachyos.org/api/v1/package/cachyos-v3/x86_64_v3/linux-cachyos";

// The package epoch is pacman metadata. uname -r includes the kernel patch
// level, the package release and the flavour (e.g. 7.3.6-3-cachyos).
export async function latestKernelRelease({ wait = delay } = {}) {
    let response;
    for (let attempt = 1; attempt <= 2; attempt++) {
        try {
            const result = await fetch(packageUrl, { signal: AbortSignal.timeout(8000) });
            if (!result.ok) throw new Error(`HTTP ${result.status}`);
            response = await result.json();
            break;
        } catch (error) {
            if (attempt === 2) throw new Error(`Cannot read ${packageUrl}: ${error.message}`, { cause: error });
            await wait(500);
        }
    }

    const pkg = response?.package;
    if (pkg?.pkg_name !== "linux-cachyos" || pkg.repo_name !== "cachyos-v3" ||
        pkg.pkg_arch !== "x86_64_v3" || typeof pkg.pkg_version !== "string") {
        throw new Error(`Unexpected package metadata at ${packageUrl}`);
    }
    const version = /^(?:\d+:)?(\d+\.\d+)(\.\d+)?-(\d+(?:\.\d+)?)$/.exec(pkg.pkg_version);
    if (!version) throw new Error(`Unexpected stable kernel version at ${packageUrl}`);
    const [, majorMinor, patch = ".0", revision] = version;
    return `${majorMinor}${patch}-${revision}-cachyos`;
}
