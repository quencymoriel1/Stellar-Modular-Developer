# Security Policy

## Supported Versions

| Version | Supported |
|---|---|
| `2.x` (`main`) | Yes |
| `< 2.0` | No |

## Contributor PR Malware & Supply-Chain Controls

To protect maintainers, users, and CI runners from malicious or compromised pull requests, this repository enforces:

1. **Disabled Lifecycle Scripts (`.npmrc`)**: `ignore-scripts=true` prevents automatic execution of `preinstall`, `install`, and `postinstall` scripts during dependency installation.
2. **Pre-Build PR Malware Scan (`.github/workflows/pr-security.yml`)**: Every pull request is scanned **before** installing dependencies or executing code for:
   - Hidden Unicode / Trojan Source characters (BiDi overrides and zero-width characters)
   - Newly introduced npm install hooks, unexpected lockfile `hasInstallScript` entries, or non-npm tarball/git dependency sources
   - Unauthorized Rust `build.rs` scripts or `unsafe` / process-spawning primitives inside the Soroban contract
   - Dynamic code execution (`eval`, `new Function`, `vm.runIn*`), shell pipe-to-execute payloads, obfuscated blobs, committed binary executables, and workflow injection patterns
   - Exposed Stellar secret keys (`S...`) and exfiltration indicators
3. **Dependency Review & CodeQL**: GitHub Dependency Review evaluates newly introduced npm and Cargo dependencies on PRs, and CodeQL performs static analysis on TypeScript/JavaScript and GitHub Actions.
4. **Code Ownership (`.github/CODEOWNERS`)**: Sensitive paths (`.github/`, `contracts/`, lockfiles, `packages/`, `scripts/`) require maintainer review before merge.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for unpatched security vulnerabilities (especially involving the Soroban contract, x402 verification bypasses, SSRF, or supply-chain issues).

Report security issues privately via GitHub Security Advisories (**Security -> Advisories -> Report a vulnerability**) on `quencymoriel1/Stellar-Modular-Developer`, including reproduction steps, affected files/versions, and impact assessment.
