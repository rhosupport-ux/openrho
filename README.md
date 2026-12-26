# OpenRho

OpenRho is RHOBEAR's coding agent: it reads your project, makes the change and runs it to check, in your terminal or on your desktop.

- Product page and downloads: <https://rhobear.ai/openrho>
- Documentation: <https://rhobear.ai/docs>
- Support: <https://rhobear.ai/support> or support@rhobear.ai

Install OpenRho from the downloads on the product page. The desktop app updates itself from RHOBEAR's own release feed.

## Building from source

The repo is a Bun workspace (`packages/*`). From a checkout:

```sh
bun install
bun run --cwd packages/desktop dev
```

## What it sends

A newer [list of models](docs/model-list.md) is asked from models.rhobear.ai at start and once a day; nothing about you
is sent, and Settings turns it off.

## License

MIT. Built on OpenCode by Anomaly Innovations, Inc., under the MIT License. See [LICENSE](./LICENSE).

The MIT License covers the code. The RHOBEAR and OpenRho names and logos are not part of it: please give your own version its own name and mark.
