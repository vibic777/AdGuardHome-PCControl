export type PCControlPowerActionRequestAction =
    | 'shutdown'
    | 'reboot'
    | 'reboot_apps'
    | 'reboot_recovery'
    | 'logoff'
    | 'lock'
    | 'hibernate'
    | 'abort';
