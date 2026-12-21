# Tri Models for OpenCode Desktop

[中文](README.md) · English

Open **Settings → Model Management** to manage an OpenAI-compatible gateway, look up model limits and run optional API checks. Tri Models reads the OpenCode interface language when it loads. Chinese locales use Chinese; other locales use English. Reload the plugin after changing the interface language if needed.

## Screenshots

These screenshots show the Chinese interface. The same controls are available in English.

### Custom Models

![Gateway settings, configured models, and the default model selection](docs/screenshots/custom-models.png)

### Catalog Sync

![Sync schedule, model ID search, and sync status for each source](docs/screenshots/catalog-sync.png)

### Health Check

![Model selector, test suites, and request limit for the selected checks](docs/screenshots/health-check.png)

## Installation

Target environment: Windows, OpenCode Desktop 2.6.5 (GUI contract 1.22), and Node.js 24 on the desktop app’s `PATH`. No npm dependencies are required.

1. Back up `~/.config/opencode/opencode.json`. On Windows, `~` is your user profile directory. The plugin reads strict JSON from this global file. JSONC, project settings and custom configuration directories are unsupported.
2. Ensure `providers.custom` uses `@opencode/ai/providers/openai-compatible`. Merge the example below with your existing settings and replace the example URL with a trusted endpoint.
3. Download and extract the repository. Copy the entire `tri-models` directory to `~/.config/opencode/plugins/tri-models/`. Check that `plugin.toml` is directly inside that directory. Keep the folder name unchanged. When updating, move the previous version outside the plugins directory first.
4. Open **Settings → Extensions → Plugins** and enable **Tri Models**. Open **Settings → Model Management**.

```json
{
  "providers": {
    "custom": {
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": { "baseURL": "https://example.org/v1" },
      "models": {}
    }
  }
}
```

## Using the plugin

- **Custom Models** — Discover models via `/models` or add them manually. Edit limits, match a catalog entry to fill blank fields, or choose the global default. Lists show 20 models per page. For reasoning levels, `off` allows turning reasoning off, while `disabled` marks reasoning as unsupported.
- **Catalog Sync** — Search nine public sources. Sync runs every seven days by default. If a source fails, the previous data is retained. Check suggested values before saving.
- **Health Check** — Test connectivity, streaming, tool calls, JSON and optional TraceOne behavioral fingerprints. **Checks may incur charges** and continue after you leave Settings. Fingerprints cannot verify the actual model identity.

## Permissions and data

The plugin uses the `process` permission to launch local Node.js helpers. Saving changes rewrites the global JSON file. A manually entered API key is stored there in plain text. Use HTTPS and keep keys out of issues and public repositories. Discovery and health checks cannot resolve key references.

Catalog sync contacts public documentation sites without sending your gateway URL or API key. Its cache is `~/.tri-opencode/model-library.json`. Discovery contacts the selected gateway. Starting a health check sends test prompts to the saved gateway.

To uninstall, remove the plugin directory. The configuration and catalog cache remain on disk. Restore your backup if you want to revert model settings.

## Tests and credits

Run `node --test` from the repository root. Tests use temporary profiles and a local mock server. No real API key is needed.

The Codex fingerprint snapshot comes from [TraceOne](https://github.com/wangchao0708/TraceOne). See the [snapshot details](tri-models/vendor/traceone/README.md), [license](tri-models/vendor/traceone/LICENSE) and [third-party notices](tri-models/vendor/traceone/third_party/NOTICE.md).
