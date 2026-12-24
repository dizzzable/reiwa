# Reiwa · Technical reference

[← Project page](../README.en.md) · [Русский](reference.md)

[Docs](https://rezeiwa.rest/en/docs/) · [Modules](https://rezeiwa.rest/en/docs/modules/) · [Updating](https://rezeiwa.rest/en/docs/getting-started/updating/) · [Release notes](../RELEASE_NOTES.md)

## Your cabinet on desktop and mobile

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="readme/en-dark.webp">
  <img src="readme/en-light.webp" width="100%" alt="Reiwa default theme showing a 100 GB subscription with two devices and one free slot" />
</picture>

**[Install the PWA](https://rezeiwa.rest/en/docs/modules/how-to/pwa/).** Open the subscriber cabinet over HTTPS. In Chrome on Android choose **Install app**. In Safari on iPhone choose **Share → Add to Home Screen**.

- Commands: `/start`, `/help`, `/lang`, `/rules`, `/paysupport`.

## Quick start

[Subscriber guide](#subscriber-guide) · [Updating](#updating)

Already a subscriber? Use your service’s cabinet or bot and skip to the [subscriber guide](#subscriber-guide). The following steps are for operators.

1. Install [Rezeis](https://github.com/dizzzable/rezeis/blob/main/docs/reference.md#-quick-start) first. It stores accounts, subscriptions, payments and business rules. Reiwa reads them through the panel’s internal API and does not need another business database.
2. On **one VPS**, use the shared Docker network and [one proxy for two domains](https://github.com/dizzzable/rezeis/tree/main/rezeis-admin/deploy/proxies). On **[two VPSs](./split-vps-deployment.md)** use the public panel host and a [separate cabinet proxy](../deploy/proxies/README.md).
3. Place the [Compose file](../docker-compose.yml) and [environment template](../.env.example) in `/opt/reiwa`, naming the latter `.env`. Set your cabinet domain, Redis password, bot token and bot username.
4. Set `REZEIS_HOST` to `rezeis` on the shared network or to the panel hostname on separate servers. Use an API token **issued by Rezeis** and the **same** `REZEIS_INTERNAL_SHARED_SECRET` as the panel. Check the [variable reference](./environment.md).
5. Start the [Docker stack](#docker), configure HTTPS and open the cabinet in a browser. Launch it from the bot with the same linked account and compare the plan, expiration and devices.

## Docker

The cabinet and bot run from the same `ghcr.io/dizzzable/reiwa` image. From the configured directory:

```sh
cd /opt/reiwa
docker compose up -d
docker compose ps
docker compose logs --tail=60 reiwa reiwa-bot
```

## Profile notices (private pilot)

With a compatible Rezeis and Reiwa pair, the operator can place up to four
notices under the subscriber's name after sign-in. Cards can include metrics,
progress bars, lists and expandable details. All subscribers see the same
content. Rezeis manages messages and permissions. The button below the cover
opens an in-app page. If a code is shown, use Copy code or select it manually.
Copying does not apply a discount. Use Back to profile to return.
The visible profile
checks for changes through the Reiwa API every 30 seconds. When offline, notices
disappear without blocking other settings. The cabinet neither installs `.rzx`
packages nor runs extension code.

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

[Reiwa v0.9.7.72](https://github.com/dizzzable/reiwa/releases/tag/v0.9.7.72) adds custom sign-in screens, interactive tabs and smoother navigation. Update the panel and worker to [Rezeis v0.9.7.90](https://github.com/dizzzable/rezeis/releases/tag/v0.9.7.90) first. Upgrade both the cabinet and bot. Repeat the [startup checks](#docker). Both integrations are off by default. [Extensions](https://rezeiwa.rest/en/docs/modules/how-to/extensions/) · [NEIX Connect](https://rezeiwa.rest/en/docs/modules/how-to/neix-connect/)

Extensions are opt-in. Set `REZEIS_EXTENSIONS_PREVIEW=true` only in the Rezeis API environment on a test instance. Open **System → Extensions** as DEV with `settings:edit`. A profile tab appears after activation on a compatible panel. [Extensions guide](https://rezeiwa.rest/en/docs/modules/how-to/extensions/).

[Full technical reference in Russian](reference.md#-возможности) · [Release notes](../RELEASE_NOTES.md) · [MIT license](../LICENSE)
