# NEIX Premium и Connect / NEIX Premium and Connect

[Rezeis](https://github.com/dizzzable/rezeis)

В штатных образах Rezeis 0.9.7.94 и Reiwa 0.9.7.76 есть совместимый адаптер. Обновите оба приложения, затем установите профиль 2.2.0 из официального каталога. Отдельная пересборка или замена контейнеров при установке профиля не требуется. [Инструкция](https://rezeiwa.rest/docs/modules/how-to/neix-connect/) · [Подписанный файл](https://github.com/dizzzable/rezeis/releases/download/v0.9.7.94/neix-full-2.2.0.rzx).

## Цепочки сообщений и продления

В **NEIX Premium → Рассылки** выберите **Публикация → Цепочка**. Нужны активный Premium, право `campaigns` и обновлённый хост. Установленный профиль 2.2.0 сохраните.

1. Задайте время старта и от двух до пяти сообщений. Первое получат устройства по выбранным фильтрам. Для следующего шага можно повторить выбор по фильтрам или обратиться к участникам предыдущего шага, открывшим push либо перешедшим по ссылке.
2. Укажите задержку от предыдущего запуска. При паузе в 6 часов и времени показа 24 часа для зависимого шага подходят значения от 6 до 23 часов. Учитывайте тихие часы. Время первого запуска определяет фиксированное смещение UTC.
3. Проверьте аудиторию и расчётное время каждого шага. Числа показывают верхнюю оценку. При изменении черновика повторите проверку. При переключении на iOS подтвердите отправку push заново.
4. После подтверждения откройте **Расписание**. Остановка отменяет будущие шаги. Если связь оборвалась, проверьте список перед созданием новой цепочки.

Для персональных напоминаний в правилах Connect выберите A, B или сравнение 50/50. Группа закрепляется за подписчиком. В разделе **Аналитика → От напоминания до продления** сравните входы, расчёты цены, счета, оплаты и применённые продления. Счёт учитывается только для той же подписки при подтверждённом источнике входа. Возврат исключает оплату из успешных.

Если кабинет временно не открылся после обмена одноразового кода, воспользуйтесь повтором входа, пока сессия действует. Если повтор недоступен, откройте обычный кабинет. В диагностике проверьте состояние worker и очереди уведомлений и прочтений.

## Быстрое подключение и выбор подписок

Владелец установки открывает мастер в Rezeis и подтверждает действие. В отдельном окне NEIX Premium проверьте провайдера, проект и домен. Вернитесь в то же окно панели. Мастер завершит сопряжение без ручного переноса ключей. Для одного сервиса используйте один проект. Домен подписки и адрес кабинета могут отличаться. Быстрый запуск выдаёт доступ Connect. Для управления профилями потребуется отдельное разрешение. Продления и напоминания оператора включаются отдельно.

Пользователь входит в оформленный кабинет любым доступным способом и продолжает с того же шага. До согласия видны подписки и каналы. Их можно изменить или пропустить подключение. Технические работы, новости и предложения настраиваются отдельно. Сверьте код установки, если кабинет его запрашивает. Назначение главного устройства требует явного выбора после свежего входа, замена существующего главного устройства требует отдельного подтверждения.

## Подключение и Авто по тарифам

В штатных образах Rezeis 0.9.7.94 и Reiwa 0.9.7.76 откройте **NEIX Premium → Подключение и Авто**. Нужны активный Premium, подтверждённый домен подписки, сопряжение с правами `domains` и `profiles`. Для списков HWID понадобится `devices`. Когда сервер скрывает адресные правила, запись заблокирована.

1. Добавьте до 16 профилей. Для повторного использования параметров поставьте выше выключенный шаблон без условий и своего родителя. Настройте задержку, таймаут проверки, число подтверждений и резервный DNS в рамках доступных прав. Основной и резервный DNS требуют согласия клиента и разных HTTPS-адресов на выбранном домене.
2. Создайте до 32 групп Авто. В каждой укажите до 100 точных имён серверов и до 32 меток тарифов. Можно выбрать самый быстрый сервер или проверять их по списку. Предпочтительная группа сохраняет приоритет личного выбора пользователя.
3. Проверьте подбор без отправки. Если в группе Plus указаны Oslo и Paris, а в подписке Plus есть Paris и Rome, доступен только Paris. Клиент сопоставляет метку локально. Группа не выдаёт доступа к новым серверам.
4. Для объединённых ссылок Reiwa отдельно включите **X-Neix-Plan**. Публичная метка по умолчанию выключена. Она действует для всего сервиса и не содержит ID пользователя. Прямые ссылки Remnawave проходят мимо Reiwa, заголовок задаёт источник подписки. Без метки применяются только общие группы. Старые клиенты сохраняют прежнее поведение.
5. Сверьте домен и подтвердите замену обоих списков. При конфликте версии сбросьте черновик и проверьте данные заново. Смена домена или раздела сбрасывает несохранённый черновик.

После смены поколения или ключа проверьте согласие на метку повторно. Отзыв Premium блокирует управление. Локальная метка может остаться в ответе до отключения в Rezeis. Для немедленного прекращения выдачи отключите метку до отзыва доступа или отключите плагин.

## Перед обновлением

- Сохраните базу PostgreSQL, ключ шифрования, образы и конфигурацию запуска. Проверьте восстановление копии отдельно. Остановите задания прежнего подключения и дождитесь завершения обмена ключами.
- Обновите API и worker Rezeis вместе. Проверьте миграции по `20261227020000_branding_revisions` включительно, затем обновите Reiwa и бота. Сохраните параметры внутренней подписи и адрес HTTPS кабинета.
- При самостоятельной сборке из открытого кода без официального адаптера NEIX отключится. Таблицы данных сохранятся.

## Первое подключение

1. Как владелец DEV с правом изменения настроек откройте **Расширения → Официальные расширения → NEIX Premium**. Сверьте издателя, версию и права. Подтвердите установку паролем или вторым фактором. Включать предпросмотр сторонних расширений не требуется.
2. Для ручной настройки запросите подключение аккаунта и подтвердите его в разделе ключей NEIX. Введите ID провайдера и одноразовый код в Rezeis. Нужен активный Premium с правом `connect` и поддержкой `installations/connect` на стороне провайдера. Для NEIX 0.9.5 требуется подтверждение проекта владельцем.
3. Выберите **Подключить кабинет**, сверьте адрес Reiwa и проект. Подтвердите в NEIX ключ, проект и проверенный домен с MFA. Разрешение действует 15 минут. Вернитесь в Rezeis и подтвердите подключение. Секреты проекта передаются между серверами.
4. Включите вход в разделе **NEIX Connect**. Напоминания и разовое продление включаются отдельно. Сохраните прежние привязки при переносе пилота, проверьте доступ двух разных аккаунтов и отзыв на одной из двух подписок.

После потери ответа продолжите тот же запрос в течение пяти минут. После сохранения ключей повторяется проверка профиля. При истечении срока сначала проверьте неиспользованные разрешения в NEIX. Сброс запроса очищает только локальное ожидание.

## Смена версии и отзыв

Для совместимой версии профиля перезапуск не нужен. Отключите расширение перед обновлением или откатом. Действующие сеансы закроются, запланированные отправки отменятся. Снова подтвердите права и проверьте расписания. Удаление с сохранением данных позволяет восстановить привязки. Перед полной очисткой отсоедините NEIX и проверьте удалённые ключи, в том числе выданные вручную.

## English

The official Rezeis 0.9.7.94 and Reiwa 0.9.7.76 images include the adapter. Install profile 2.2.0 in the official catalog. No additional image switch is required. [Setup](https://rezeiwa.rest/en/docs/modules/how-to/neix-connect/) · [Signed profile](https://github.com/dizzzable/rezeis/releases/download/v0.9.7.94/neix-full-2.2.0.rzx).

1. Back up PostgreSQL, the encryption key, images and deployment configuration. Test recovery separately. Finish pairing and pause legacy jobs. Update the Rezeis API and worker together. Verify migrations through `20261227020000_branding_revisions`, then update Reiwa and its bot. Retain the cabinet HTTPS origin and signed internal requests.
2. As the DEV owner with settings edit permission, open **Extensions → Official extensions → NEIX Premium**. Review the publisher, version and permissions, then confirm installation. The third-party preview switch is independent.
3. For manual setup, generate an account challenge and approve it in NEIX Keys. Enter the provider ID and one-time code in Rezeis. The provider needs active Premium, the `connect` permission and support for `installations/connect`. The owner must explicitly approve the project.
4. Choose **Connect cabinet**. Review the Reiwa address and the project. Approve this key, project and verified domain in NEIX with MFA, then confirm in Rezeis within 15 minutes. Project secrets travel between servers. Enable sign-in, reminders and one-time renewal separately. Preserve previous pilot bindings. Check account isolation and revoke one subscription out of two.

After a lost response, retry the same request within five minutes. Once credentials have been stored, resume profile verification. Review unused permissions in NEIX before clearing an expired local request.

Compatible profile updates need no restart. Disable first, update or roll back, then approve access again. Disabling closes sessions and cancels scheduled sends. Review schedules after reactivation. Removal can retain local bindings. Disconnect NEIX and check remote keys separately before erasing data. Switching to base images disables NEIX while retaining data tables.

## Campaign sequences and renewals

Open **NEIX Premium → Campaigns** and select **Delivery → Sequence**. This requires active Premium, the `campaigns` permission and an updated host. Keep your existing 2.2.0 profile.

1. Set a start time and write two to five messages. The first step uses your filters. Later steps can select devices again, target the previous audience or reach people who opened a push or followed its link.
2. Set each delay from the previous run. A 6-hour cooldown and a 24-hour lifetime allow a dependent step after 6 to 23 hours. Check quiet hours. The UTC offset stays fixed at the first run date.
3. Preview the audience and estimated times. Counts are upper bounds. Preview again after editing. Switching to iOS requires a fresh push selection.
4. Confirm and open **Schedule** to monitor or stop future steps. If the connection drops, check the list before creating another sequence.

For personal renewal reminders choose A, B or a 50/50 comparison in Connect rules. Subscribers stay in their assigned group. In **Analytics → From reminder to renewal**, compare sign-ins, quotes, orders, payments and applied renewals. Attribution requires a confirmed source and the same subscription. Refunds leave the success counts.

If the portal cannot load after exchanging the one-time code, retry while the session is valid. If retry is unavailable, open the regular portal. Check worker status, pending events and pending reads in diagnostics.

## Quick setup and subscription consent

The installation owner opens the setup wizard in Rezeis and confirms the action. Review the provider, project and domain in the NEIX Premium window, then return to the same panel window. The wizard pairs the service without manual key transfer. Use one project per service. The subscription and cabinet domains may differ. Quick setup grants Connect access only. Enable provider reminders and renewals separately.

Subscribers can sign in with any available method in their branded cabinet and resume the same request. Review subscriptions and channels before consenting, customize them or skip pairing. Maintenance, news and offers have separate controls. Check the installation code when prompted. Choosing a primary device requires explicit consent after a fresh sign-in. Replacing an existing one requires another confirmation.

## Connection and Auto by plan

On the official Rezeis 0.9.7.94 and Reiwa 0.9.7.76 images open **NEIX Premium → Connection & Auto**. Active Premium, a verified subscription domain and a paired key with `domains` and `profiles` are required. HWID lists require `devices`. Hidden targeting rules block replacement.

1. Create up to 16 profiles. Reuse an earlier disabled template with no conditions or parent. Set probe timeout, switch gain, confirmations and fallback DNS within granted limits. Primary and fallback DNS need client consent and distinct HTTPS paths on the selected domain.
2. Create up to 32 Auto groups. Each supports 100 exact server names and 32 plan labels. Choose fastest or listed order. Personal choices take priority over suggestions.
3. Preview locally. A Plus group with Oslo and Paris matches only Paris in a Plus subscription containing Paris and Rome. The client matches labels locally. Groups never grant access to new servers.
4. Enable **X-Neix-Plan** separately for all merged Reiwa links. The public label defaults to off and contains no subscriber ID. Direct Remnawave links bypass Reiwa. Set the response header at the subscription source. Without a label only general groups apply. Older clients retain existing behavior.
5. Review the domain and confirm both lists together. Reset the draft after version conflicts. Changing domain or section discards unsaved edits.

Check consent again after a generation or pairing change. Remote Premium revocation blocks management. A local public label may remain until disabled in Rezeis. To stop it immediately switch off the label before revoking access or disable the extension.
