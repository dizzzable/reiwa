# Cabinet browser checks

## Entry screens / Вход и регистрация

Run `npm run test:entry` against the built SPA to check Reiwa #28. It measures the card before and after registration expands and on return to sign-in. Use `QUALITY_BROWSERS=chromium,webkit,firefox` to cover all three engines. It also disables and re-enables the plugin on an open page and checks that typing keeps the original input mounted. No live API is used.

После сборки кабинета запустите `npm run test:entry`. Проверка повторяет переход с экрана входа на регистрацию и обратно в классическом и двухколоночном оформлении, с плагином и без него. Затем плагин выключается и снова включается на открытой странице. Проверяется сохранность поля и введённого текста. Учётные записи не создаются.

Build web first with Node 26. Run npm ci --ignore-scripts and npm test in this folder with Chrome installed. The Chromium job uses the local Chrome channel. Set QUALITY_BROWSERS=chromium,firefox,webkit to include the Playwright browser builds matching the pinned playwright-core. QUALITY_DIST and QUALITY_REPORT optionally select the local distribution and output directory. No backend, credentials, bots or live traffic are needed.

The suite measures the JavaScript requested on first display (raw bytes) and dashboard calls, records screenshots and checks the card against a small theme color reference and its own return state. It asserts the subscription request count and checks ordering of secondary reads. A synthetic trial verifies actual canvas draws, severe stalls and reduced motion. Paint intervals on a CI machine are a regression signal only. Check physical devices before release. Review any threshold or reference change alongside the screenshots and the impact on older devices. The suite does not upload images.

## Русский

Сначала соберите web на Node 26. В этой папке выполните npm ci --ignore-scripts и npm test. Нужен Chrome. Дополнительные движки включаются переменной QUALITY_BROWSERS=chromium,firefox,webkit при наличии соответствующих сборок Playwright. В report сохраняются локальные снимки и измерения. Внешние запросы заблокированы. Проверяются размер JavaScript, количество и порядок запросов, три темы, возврат к готовой карточке, отрисовка пробной подписки и системное уменьшение движения. Интервалы в CI не заменяют проверки на телефоне.

## WebKit

After building web, run `node node_modules/playwright-core/cli.js install webkit` in this directory, then `npm run test:webkit`. The default profiles emulate iPhone 15 and desktop Safari. Set WEBKIT_PROFILES=phone,tablet,desktop for all three including iPad Pro 11. WEBKIT_EFFECTS=particles,wind runs a focused resize and visibility test. A manual CI run includes the complete suite on a macOS runner. An ordinary push does not invoke that job.

Для полного прогона вручную запустите CI с компьютера издателя через workflow_dispatch или выполните локально команды выше. Проверяем, что при создании и удалении Canvas даёт разные непустые кадры, а для классической анимации меняются стадии. Дополнительно проверяем возврат из фона и смену размера. Профиль WebKit воспроизводит экран, масштаб и возможности браузера. Системное управление памятью, реальный жест удержания и работу встроенного браузера Telegram проверяйте на телефоне. На устройстве с включённым уменьшением движения ожидается упрощённый переход.

## Continuous backgrounds / Анимированный фон карточки

Run **npm run test:backgrounds** against the built cabinet. The scenarios cover every entry in CARD_EFFECT_CATALOG with global and per-slot settings. The test compares rendered pixels over time, checks that the artwork actually changes the card and compares frames after visibility changes. Set RESUME_ALL=1 to check every effect after return. Set REQUIRE_NATIVE=1 for a machine with WebGL 2, or DISABLE_GL=1 to exercise the CSS fallback instead. ENGINE can be webkit, chromium or firefox. Synthetic images and results.json remain in the local report directory.

Для проверки постоянных фонов отдельно запустите **npm run test:backgrounds**. В режиме REQUIRE_NATIVE=1 каждый эффект должен работать без замены на CSS. Если WebGL недоступен, проверьте DISABLE_GL=1 отдельно. Упрощённое оформление сохраняет палитру и прозрачность. При системном ограничении движения CSS-фон может быть статичным. Меняйте QUALITY_REPORT для сохранения разных прогонов.
