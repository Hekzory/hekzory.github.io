import { setTimeout as delay } from "node:timers/promises";

const packageUrl = "https://dashboard.cachyos.org/api/v1/package/cachyos-v3/x86_64_v3/linux-cachyos";

// Node fetch wraps transport failures in TypeError. Check the underlying
// code so certificate, URL and programming errors still fail the build.
const networkErrors = new Set([
    "EAI_AGAIN", "ENOTFOUND", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE",
    "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT",
    "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT",
]);

// The package epoch is pacman metadata. uname -r includes the kernel patch
// level, the package release and the flavour (e.g. 7.3.6-3-cachyos).
export async function latestKernelRelease({ wait = delay, warn = console.warn } = {}) {
    if (process.env.SKIP_CACHYOS === "1") return "linux-cachyos";
    let response;
    for (let attempt = 1; attempt <= 2; attempt++) {
        let failure;
        try {
            const result = await fetch(packageUrl, { signal: AbortSignal.timeout(8000) });
            if (result.ok) {
                response = await result.json();
                break;
            }
            if (result.status !== 408 && result.status !== 429 && result.status < 500) {
                throw new Error(`Cannot read ${packageUrl}: HTTP ${result.status}`);
            }
            failure = `HTTP ${result.status}`;
        } catch (error) {
            const code = error.cause?.code ?? error.code;
            if (error.name !== "TimeoutError" && !networkErrors.has(code)) throw error;
            failure = error.name === "TimeoutError" ? "timeout" : code;
        }
        if (attempt === 2) {
            warn(`CachyOS package API unavailable after two attempts (${failure}). Showing linux-cachyos without a version.`);
            return "linux-cachyos";
        }
        await wait(500);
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
