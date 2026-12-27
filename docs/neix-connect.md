# NEIX Premium и Connect / NEIX Premium and Connect

[Rezeis](https://github.com/dizzzable/rezeis)

В штатных образах Rezeis 0.9.7.92 и Reiwa 0.9.7.74 есть совместимый адаптер. Обновите оба приложения, затем установите профиль 2.2.0 из официального каталога. Отдельная пересборка или замена контейнеров при установке профиля не требуется. [Инструкция](https://rezeiwa.rest/docs/modules/how-to/neix-connect/) · [Подписанный файл](https://github.com/dizzzable/rezeis/releases/download/v0.9.7.92/neix-full-2.2.0.rzx).

## Перед обновлением

- Сохраните базу PostgreSQL, ключ шифрования, образы и конфигурацию запуска. Проверьте восстановление копии отдельно. Остановите задания прежнего подключения и дождитесь завершения обмена ключами.
- Обновите API и worker Rezeis вместе. Проверьте миграции по `20261227020000_branding_revisions` включительно, затем обновите Reiwa и бота. Сохраните параметры внутренней подписи и адрес HTTPS кабинета.
- При самостоятельной сборке из открытого кода без официального адаптера NEIX отключится. Таблицы данных сохранятся.

## Первое подключение

1. Как владелец DEV с правом изменения настроек откройте **Расширения → Официальные расширения → NEIX Premium**. Сверьте издателя, версию и права. Подтвердите установку паролем или вторым фактором. Включать предпросмотр сторонних расширений не требуется.
2. Запросите подключение аккаунта и подтвердите его в разделе ключей NEIX. Введите ID провайдера и одноразовый код в Rezeis. Нужен активный Premium с правом `connect` и поддержкой `installations/connect` на стороне провайдера. Для NEIX 0.9.3 требуется подтверждение проекта владельцем.
3. Выберите **Подключить кабинет**, сверьте адрес Reiwa и проект. Подтвердите в NEIX ключ, проект и проверенный домен с MFA. Разрешение действует 15 минут. Вернитесь в Rezeis и подтвердите подключение. Секреты проекта передаются между серверами.
4. Включите вход в разделе **NEIX Connect**. Напоминания и разовое продление включаются отдельно. Сохраните прежние привязки при переносе пилота, проверьте доступ двух разных аккаунтов и отзыв на одной из двух подписок.

После потери ответа продолжите тот же запрос в течение пяти минут. После сохранения ключей повторяется проверка профиля. При истечении срока сначала проверьте неиспользованные разрешения в NEIX. Сброс запроса очищает только локальное ожидание.

## Смена версии и отзыв

Для совместимой версии профиля перезапуск не нужен. Отключите расширение перед обновлением или откатом. Действующие сеансы закроются, запланированные отправки отменятся. Снова подтвердите права и проверьте расписания. Удаление с сохранением данных позволяет восстановить привязки. Перед полной очисткой отсоедините NEIX и проверьте удалённые ключи, в том числе выданные вручную.

## English

The official Rezeis 0.9.7.92 and Reiwa 0.9.7.74 images include the adapter. Install profile 2.2.0 in the official catalog. No additional image switch is required. [Setup](https://rezeiwa.rest/en/docs/modules/how-to/neix-connect/) · [Signed profile](https://github.com/dizzzable/rezeis/releases/download/v0.9.7.92/neix-full-2.2.0.rzx).

1. Back up PostgreSQL, the encryption key, images and deployment configuration. Test recovery separately. Finish pairing and pause legacy jobs. Update the Rezeis API and worker together. Verify migrations through `20261227020000_branding_revisions`, then update Reiwa and its bot. Retain the cabinet HTTPS origin and signed internal requests.
2. As the DEV owner with settings edit permission, open **Extensions → Official extensions → NEIX Premium**. Review the publisher, version and permissions, then confirm installation. The third-party preview switch is independent.
3. Generate an account challenge and approve it in NEIX Keys. Enter the provider ID and one-time code in Rezeis. The provider needs active Premium, the `connect` permission and support for `installations/connect`. The owner must explicitly approve the project.
4. Choose **Connect cabinet**. Review the Reiwa address and the project. Approve this key, project and verified domain in NEIX with MFA, then confirm in Rezeis within 15 minutes. Project secrets travel between servers. Enable sign-in, reminders and one-time renewal separately. Preserve previous pilot bindings. Check account isolation and revoke one subscription out of two.

After a lost response, retry the same request within five minutes. Once credentials have been stored, resume profile verification. Review unused permissions in NEIX before clearing an expired local request.

Compatible profile updates need no restart. Disable first, update or roll back, then approve access again. Disabling closes sessions and cancels scheduled sends. Review schedules after reactivation. Removal can retain local bindings. Disconnect NEIX and check remote keys separately before erasing data. Switching to base images disables NEIX while retaining data tables.
