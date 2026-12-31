# PC Control — AdGuard Home fork

This fork is **AdGuard Home v1.0.3** plus the **PC Control** module: a
Windows-oriented parental-control and device-management layer integrated into
the AdGuard Home web interface and API.

* [Русская версия](#pc-control--форк-adguard-home)

## What this fork adds

The upstream project is unchanged; everything lives in the `pccontrol`
branch on top of the upstream `v1.0.3` release.  The module consists of:

- **`internal/pccontrol`** — Go backend (API endpoints under
  `/control/pccontrol/*`, protected by the standard AdGuard Home
  authentication);
- **Settings → PC Control** — a dedicated section of the web UI
  (`client_v2`), with English and Russian localization.

### Feature overview

| Area | Capabilities |
| --- | --- |
| **Status & sessions** | Host status, active user sessions, boot time. |
| **Local accounts** | List local Windows accounts, enable/disable accounts, set passwords, manage local group membership (e.g. Administrators). |
| **Applications** | Inventory of installed applications, running processes, per-user usage auditing, application policies. |
| **Autologon** | Scheduled automatic logon profiles. |
| **Firewall** | Firewall rule inventory, apply/manage rules created by the module. |
| **Network** | Network configuration inventory and apply. |
| **Power** | Power timers (shutdown/reboot/logoff scheduling), cancellation, safety options. |
| **Notifications** | Send/test notifications to the managed machine. |
| **Audit** | Audit log of management actions with actor attribution. |

## Platform support

PC Control targets **Windows hosts** (it is designed to run on the machine
being managed).  The code builds on every platform AdGuard Home supports:
outside Windows the module compiles to an inert stub and its operations
report that the platform is unsupported.

## Repository layout

- `master` — tracks upstream
  [AdguardTeam/AdGuardHome](https://github.com/AdguardTeam/AdGuardHome);
- `pccontrol` — upstream `v1.0.3` + the PC Control module
  (the fork's feature branch).

To update the fork, merge or rebase `pccontrol` onto a newer upstream
release tag.

## License

Same as upstream: [GNU GPL v3](LICENSE.txt).

---

# PC Control — форк AdGuard Home

Этот форк — **AdGuard Home v1.0.3** плюс модуль **PC Control**: слой
родительского контроля и управления Windows-машиной, встроенный в веб-интерфейс
и API AdGuard Home.

## Что добавляет форк

Upstream-проект не изменён; весь код живёт в ветке `pccontrol` поверх
релиза `v1.0.3`:

- **`internal/pccontrol`** — Go-бэкенд (эндпоинты `/control/pccontrol/*`
  под стандартной аутентификацией AdGuard Home);
- **Настройки → PC Control** — отдельный раздел веб-интерфейса с русской и
  английской локализацией.

### Возможности

- статус хоста и активные сессии пользователей;
- локальные учётные записи Windows: включение/отключение, пароли, членство
  в локальных группах;
- приложения: инвентарь установленных, запущенные процессы, аудит
  использования, политики;
- расписания автоматического входа (autologon);
- таблица правил брандмауэра и применение правил модуля;
- конфигурация сети;
- таймеры питания (выключение/перезагрузка/выход), отмена, защитные опции;
- уведомления на управляемую машину;
- аудит действий управления с указанием актора.

## Поддержка платформ

PC Control рассчитан на **Windows-хосты** — модуль работает на управляемой
машине. Код собирается на всех платформах AdGuard Home: вне Windows модуль
компилируется в инертный stub и сообщает, что платформа не поддерживается.

## Структура репозитория

- `master` — следует за upstream
  [AdguardTeam/AdGuardHome](https://github.com/AdguardTeam/AdGuardHome);
- `pccontrol` — upstream `v1.0.3` + модуль PC Control.

## Лицензия

Как и upstream: [GNU GPL v3](LICENSE.txt).
