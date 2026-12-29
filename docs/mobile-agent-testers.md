# Mobile Agent Testers (Android, GitHub cloud)

YahStream uses [Mobile Agent Testers](https://github.com/pierridotite/mobile-agent-testers) to run AI testers on GitHub-hosted Android emulators. No emulator, AVD or Android SDK is installed on your computer.

- Workflow: `.github/workflows/agent-testers.yml`
- Start: GitHub **Actions → Agent testers → Run workflow**
- Default run: 2 Android testers, `anna` (small phone, large text) and `malik` (Pixel 7, dark mode), no iOS or web testers.
- Each tester gets its own cloud emulator, installs the APK, uses the app like a new user, and writes screenshots, a report and an action log.

## Build

The workflow runs `.github/mat_build_apk.sh` on the GitHub runner. It uses the runner's Android SDK and JDK 17, builds `dist/YahStream.apk` from source with `tools/build_apk.sh`, and signs it with a throwaway test key. No signing secret is needed.

## AI credential

The default model is NVIDIA's Nemotron vision model through OpenCode:

```
opencode:nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b
```

Get a free developer API key from [build.nvidia.com](https://build.nvidia.com) and add it to the repository:

**Settings → Secrets and variables → Actions → New repository secret**

- Name: `LLM_API_KEY`
- Value: your NVIDIA API key

NVIDIA controls the free quota and rate limits. No paid model key is configured in this repo. To use another provider, change the `model` input and add the matching secret.

Optional: add `TEST_ACCOUNT` with test login steps for Catflix or MeowTV. Do not use a real account. The testers can use the Guest profile without it.

## Results

The workflow uploads encrypted artifacts named `results-anna` and `results-malik` (and the build log). The public log shows only counts, hashes and statuses. The public key is `results_public.pem`.

FreeBuff downloads the artifacts and decrypts them into `runs/<run-id>/` using the private key kept outside Git in `.mat-secrets/`. Keep that private key safe. Results stay on GitHub for 14 days.

The testers run on Android phones and a tablet profile only. They do not run on an Android TV emulator.
