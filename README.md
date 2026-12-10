# odp-directory-v0.6

**🇬🇧 English** · [🇷🇺 Русский](docs/README.ru.md)

**A curated directory of Object Digital Passport profile IDs, verified against the domains their
owners publish them on.** Registry generation **v0.6** — Polygon mainnet,
`0x012aC6393464A73EC16131D701ff2e000695b91b`.

Accepts independently curated v0.6 listings; consult `rowCount` in `directory.json` for current coverage. The format it uses, the
validator, and the re-checking bot come from
[`odp-profile-directory`](https://github.com/object-digital-passport/odp-profile-directory) —
read [SPECIFICATION.md](docs/SPECIFICATION.md) there or here for the normative rules.

---

## What this list is, and what it is not

- **Rows are selected by the maintainer of this repository.** This is editorial curation, not
  protocol truth. This file is not the registry and does not establish real-world identity.
- **Absence means nothing.** Most legitimate organizations are not here. Never present "not in
  this directory" as a warning about anyone.
- **Presence is not a guarantee.** It means the profile ID was found published on that
  organization's own domain, and was still there at `lastCheckedAt`. It says nothing about
  whether the organization is honest or whether its passports are accurate.
- **Nothing in the protocol depends on this file.** Verification of any passport works without
  it. See `SPEC.md` §4.

Every row exists because a person checked that the domain belongs to the organization it claims
to. That judgement is the value here, and it is also the limit: it is one person's judgement.

## Using it from an application

Read `directory.json` — it carries the chain and registry address, without which a profile ID is
ambiguous across registry generations.

```
https://raw.githubusercontent.com/object-digital-passport/odp-directory-v0.6/main/directory.json
```

The historical status rules below apply only to v0.6. For v0.7 follow [SPEC §22.10](https://github.com/object-digital-passport/specifications/blob/main/SPEC.md#2210-institution-identity-and-independent-directories-a6), not this table.

| `status` | Show |
|:--|:--|
| `active` | The organization's identity may be displayed |
| `unreachable` | **Nothing** — no name, and no warning either |
| `unverifiable` | The name, with the date a human last checked it |
| `removed` | A prominent warning on the entry |
| `withdrawn` | Nothing; kept for history |

`unreachable` and `removed` must never be collapsed. A site that fails to load is missing data.
An ID deliberately deleted from a page that still answers is an act. Treating the first as the
second means accusing honest organizations of forgery over routine downtime.

## How entries are checked

Daily, the bot reads each organization's own endpoint:

```
https://<domain>/.well-known/odp.json
```

A warning is raised **only** when the endpoint still answers correctly and no longer lists a
profile it used to list. Rows that were never machine-readable — social profiles,
client-rendered pages — are marked `manual`, carry an archive snapshot of what a person saw, and
go stale after 183 days.

## Adding an entry

Open a pull request with one row, sorted by `profileId`. See [CONTRIBUTING.md](docs/CONTRIBUTING.md).
CI checks the format; a maintainer checks that the domain is genuinely the organization's before
merging.

```bash
node tools/validate.mjs
node tools/build.mjs
node tools/recheck.mjs --only=<profileId> --dry-run
```

## Running your own instead

You do not have to use this list. Fork
[`odp-profile-directory`](https://github.com/object-digital-passport/odp-profile-directory),
point `tools/config.json` at your registry, and apply your own admission rules. Many directories with
different operators are healthier than one that quietly becomes the authority.

## Licence

Data (`odp-directory-v0.6.csv`, `directory.json`) — [CC0 1.0](LICENSE).
Everything else — [MIT](LICENSE).
