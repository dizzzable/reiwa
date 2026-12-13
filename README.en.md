<p align="center">
  <strong>English</strong> · <a href="README.md">Русский</a>
</p>

<h1 align="center"><img src="docs/readme/cover.webp" width="100%" alt="Reiwa" /></h1>

<p align="center">
  <strong>Subscriber cabinet and Telegram bot for Rezeis.</strong><br>
  Choose a plan, renew a subscription and connect a device in your browser or Telegram.
</p>

<p align="center">
  <a href="https://github.com/dizzzable/reiwa">☆ Star Reiwa</a> ·
  <a href="https://github.com/dizzzable/reiwa/releases/latest">Releases</a> ·
  <a href="#docker">Docker</a> ·
  <a href="LICENSE">MIT</a>
</p>

<p align="center">
  <strong><a href="https://rezeiwa.rest/en/docs/getting-started/installation/">Quick start →</a></strong><br><br>
  <a href="https://rezeiwa.rest/en/docs/cabinet/">Cabinet</a> ·
  <a href="https://rezeiwa.rest/en/docs/bot/">Bot</a> ·
  <a href="https://rezeiwa.rest/en/docs/modules/">Module directory</a> ·
  <a href="https://github.com/dizzzable/rezeis">Rezeis operator panel</a>
</p>

---

## Your cabinet on desktop and mobile

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/en-dark.webp">
  <img src="docs/readme/en-light.webp" width="100%" alt="Reiwa default theme showing a 100 GB subscription with two devices and one free slot" />
</picture>

**In this example** two of three slots are occupied. To add a tablet, choose **Connect** on the Standard card. There is no need to remove a phone or purchase a second plan.

**Add to your home screen.** Open the cabinet’s HTTPS address in a browser outside Telegram. Choose **Install app** in Chrome on Android, or **Share → Add to Home Screen → Add** in Safari on iPhone. The cabinet and the operator panel are separate apps.

## Quick start

[Subscriber guide](#subscriber-guide) · [Updating](#updating)

Already a subscriber? Use your service’s cabinet or bot and skip to the [subscriber guide](#subscriber-guide). The following steps are for operators.

1. Install [Rezeis](https://github.com/dizzzable/rezeis#-quick-start) first. It stores accounts, subscriptions, payments and business rules. Reiwa reads them through the panel’s internal API and does not need another business database.
2. On **one VPS**, use the shared Docker network and [one proxy for two domains](https://github.com/dizzzable/rezeis/tree/main/rezeis-admin/deploy/proxies). On **[two VPSs](docs/split-vps-deployment.md)** use the public panel host and a [separate cabinet proxy](deploy/proxies/README.md).
3. Place the [Compose file](docker-compose.yml) and [environment template](.env.example) in `/opt/reiwa`, naming the latter `.env`. Set your cabinet domain, Redis password, bot token and bot username.
4. Set `REZEIS_HOST` to `rezeis` on the shared network or to the panel hostname on separate servers. Use an API token **issued by Rezeis** and the **same** `REZEIS_INTERNAL_SHARED_SECRET` as the panel. Check the [variable reference](docs/environment.md).
5. Start the [Docker stack](#docker), configure HTTPS and open the cabinet in a browser. Launch it from the bot with the same linked account and compare the plan, expiration and devices.

## Docker

The cabinet and bot run from the same `ghcr.io/dizzzable/reiwa` image. From the configured directory:

```sh
cd /opt/reiwa
docker compose up -d
docker compose ps
docker compose logs --tail=60 reiwa reiwa-bot
```

## Subscriber guide

| Task | What to do |
|---|---|
| Renew | Open the subscription and choose **Renew**. The separate bot button is off by default. |
| Change your photo | Open **Profile**, select your avatar and choose a JPG, PNG or WebP up to 10 MB. Adjust the crop and save. |
| Restore a Telegram photo | Remove your upload. If Telegram provides a photo and the operator allows it, it appears again. Otherwise you see a logo or initials. |
| Check a payment | Open **Profile → Transactions**. Compare the reference and status before retrying. |
| Find a reply | Open **Support**. Tickets with unread replies come first, even if closed. |

The operator controls profile photos and mobile tabs in **Rezeis → WEB Reiwa → Navigation**. With dynamic navigation, only the active tab displays its label. A new cabinet without saved branding uses the Reiwa theme; upgrades preserve existing branding.

## Updating

Before [Reiwa v0.9.7.68](https://github.com/dizzzable/reiwa/releases/tag/v0.9.7.68), update [Rezeis and its worker to v0.9.7.86](https://github.com/dizzzable/rezeis/releases/tag/v0.9.7.86). Confirm that `20261213010000_user_avatars` applied and the panel is ready. Run `docker compose pull` in `/opt/reiwa` and repeat the [startup checks](#docker).

[Full technical reference in Russian](README.md#-возможности) · [Release notes](RELEASE_NOTES.md) · [MIT license](LICENSE)
