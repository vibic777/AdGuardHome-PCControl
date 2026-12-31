import type {
    AccessList,
    AddUrlRequest,
    AddressesInfo,
    BlockedServicesAll,
    BlockedServicesSchedule,
    CheckConfigRequest,
    CheckConfigResponse,
    Client,
    ClientDelete,
    ClientUpdate,
    Clients,
    ClientsFindResponse,
    ClientsSearchRequest,
    DHCPNetInterfaces,
    DNSConfig,
    DhcpConfig,
    DhcpFindActiveReq,
    DhcpSearchResult,
    DhcpStaticLeaseBody,
    DhcpStatus,
    DnsInfo200,
    FilterCheckHostResponse,
    FilterConfig,
    FilterRefreshRequest,
    FilterRefreshResponse,
    FilterSetUrl,
    FilterStatus,
    FilteringCheckHostParams,
    GetQueryLogConfigResponse,
    GetStatsConfigResponse,
    GetVersionRequest,
    InitialConfiguration,
    Login,
    MobileConfigDoHParams,
    MobileConfigDoTParams,
    PCControlAccountEnabledRequest,
    PCControlAccountGroupMemberRequest,
    PCControlAccountPasswordRequest,
    PCControlApplicationPolicy,
    PCControlApplicationUsageSummary,
    PCControlAuditEvent,
    PCControlAutologonConfig,
    PCControlAutologonInfo,
    PCControlConfig,
    PCControlFirewallInventory,
    PCControlFirewallRuleChange,
    PCControlInstalledApplication,
    PCControlLocalAccount,
    PCControlLocalGroup,
    PCControlNetworkChange,
    PCControlNetworkInventory,
    PCControlPowerActionRequest,
    PCControlPowerActionResult,
    PCControlPowerSafetyRequest,
    PCControlPowerSafetyState,
    PCControlProcessInfo,
    PCControlStatus,
    PCControlTimeGrant,
    PCControlTimerAdjustmentRequest,
    PCControlTimerRequest,
    PCControlUserBlockRequest,
    PCControlUserPolicy,
    PCControlUserStatus,
    ParentalConfig,
    ParentalStatus200,
    PcControlAuditParams,
    PcControlFirewallParams,
    PcControlNotificationSend200,
    PcControlNotificationSendBody,
    PcControlNotificationTest200,
    PcControlSessions200Item,
    ProfileInfo,
    QueryLog,
    QueryLogParams,
    RemoveUrlRequest,
    RewriteEntryBody,
    RewriteList,
    RewriteSettings,
    RewriteSettingsBody,
    RewriteUpdateBody,
    SafeBrowsingConfig,
    SafeSearchConfig,
    SafebrowsingStatus200,
    ServerStatus,
    SetProtectionRequest,
    SetRulesRequest,
    Stats,
    StatsParams,
    TlsConfig,
    TlsConfigBody,
    UpstreamsConfig,
    UpstreamsConfigResponse,
    VersionInfo,
    WebUserPasswordUpdate,
    WebUsersListResponse,
} from './model';

import { customFetch } from './customFetch';
export const getStatusUrl = () => {
    return `control/status`;
};

/**
 * @summary Get DNS server current status and general settings
 */
export const status = async (options?: RequestInit): Promise<ServerStatus> => {
    return customFetch<ServerStatus>(getStatusUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getDnsInfoUrl = () => {
    return `control/dns_info`;
};

/**
 * @summary Get general DNS parameters
 */
export const dnsInfo = async (options?: RequestInit): Promise<DnsInfo200> => {
    return customFetch<DnsInfo200>(getDnsInfoUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getDnsConfigUrl = () => {
    return `control/dns_config`;
};

/**
 * @summary Set general DNS parameters
 */
export const dnsConfig = async (dNSConfig?: DNSConfig, options?: RequestInit): Promise<void> => {
    return customFetch<void>(getDnsConfigUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(dNSConfig),
    });
};

export const getSetProtectionUrl = () => {
    return `control/protection`;
};

/**
 * @summary Set protection state and duration
 */
export const setProtection = async (
    setProtectionRequest?: SetProtectionRequest,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getSetProtectionUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(setProtectionRequest),
    });
};

export const getCacheClearUrl = () => {
    return `control/cache_clear`;
};

/**
 * @summary Clear DNS cache
 */
export const cacheClear = async (options?: RequestInit): Promise<void> => {
    return customFetch<void>(getCacheClearUrl(), {
        ...options,
        method: 'POST',
    });
};

export const getTestUpstreamDNSUrl = () => {
    return `control/test_upstream_dns`;
};

/**
 * @summary Test upstream configuration
 */
export const testUpstreamDNS = async (
    upstreamsConfig?: UpstreamsConfig,
    options?: RequestInit,
): Promise<UpstreamsConfigResponse> => {
    return customFetch<UpstreamsConfigResponse>(getTestUpstreamDNSUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(upstreamsConfig),
    });
};

export const getGetVersionJsonUrl = () => {
    return `control/version.json`;
};

/**
 * @summary Gets information about the latest available version of AdGuard

 */
export const getVersionJson = async (
    getVersionRequest: GetVersionRequest,
    options?: RequestInit,
): Promise<VersionInfo> => {
    return customFetch<VersionInfo>(getGetVersionJsonUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(getVersionRequest),
    });
};

export const getBeginUpdateUrl = () => {
    return `control/update`;
};

/**
 * @summary Begin auto-upgrade procedure
 */
export const beginUpdate = async (options?: RequestInit): Promise<void> => {
    return customFetch<void>(getBeginUpdateUrl(), {
        ...options,
        method: 'POST',
    });
};

export const getQueryLogUrl = (params?: QueryLogParams) => {
    const normalizedParams = new URLSearchParams();

    Object.entries(params || {}).forEach(([key, value]) => {
        const explodeParameters = ['reason'];

        if (Array.isArray(value) && explodeParameters.includes(key)) {
            value.forEach((v) => {
                normalizedParams.append(key, v === null ? 'null' : String(v));
            });
            return;
        }

        if (value !== undefined) {
            normalizedParams.append(key, value === null ? 'null' : String(value));
        }
    });

    const stringifiedParams = normalizedParams.toString();

    return stringifiedParams.length > 0
        ? `control/querylog?${stringifiedParams}`
        : `control/querylog`;
};

/**
 * @summary Get DNS server query log.
 */
export const queryLog = async (
    params?: QueryLogParams,
    options?: RequestInit,
): Promise<QueryLog> => {
    return customFetch<QueryLog>(getQueryLogUrl(params), {
        ...options,
        method: 'GET',
    });
};

export const getQuerylogClearUrl = () => {
    return `control/querylog_clear`;
};

/**
 * @summary Clear query log
 */
export const querylogClear = async (options?: RequestInit): Promise<void> => {
    return customFetch<void>(getQuerylogClearUrl(), {
        ...options,
        method: 'POST',
    });
};

export const getGetQueryLogConfigUrl = () => {
    return `control/querylog/config`;
};

/**
 * @summary Get query log parameters
 */
export const getQueryLogConfig = async (
    options?: RequestInit,
): Promise<GetQueryLogConfigResponse> => {
    return customFetch<GetQueryLogConfigResponse>(getGetQueryLogConfigUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPutQueryLogConfigUrl = () => {
    return `control/querylog/config/update`;
};

/**
 * @summary Set query log parameters
 */
export const putQueryLogConfig = async (
    getQueryLogConfigResponse: GetQueryLogConfigResponse,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getPutQueryLogConfigUrl(), {
        ...options,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(getQueryLogConfigResponse),
    });
};

export const getStatsUrl = (params?: StatsParams) => {
    const normalizedParams = new URLSearchParams();

    Object.entries(params || {}).forEach(([key, value]) => {
        if (value !== undefined) {
            normalizedParams.append(key, value === null ? 'null' : String(value));
        }
    });

    const stringifiedParams = normalizedParams.toString();

    return stringifiedParams.length > 0 ? `control/stats?${stringifiedParams}` : `control/stats`;
};

/**
 * @summary Get DNS server statistics
 */
export const stats = async (params?: StatsParams, options?: RequestInit): Promise<Stats> => {
    return customFetch<Stats>(getStatsUrl(params), {
        ...options,
        method: 'GET',
    });
};

export const getStatsResetUrl = () => {
    return `control/stats_reset`;
};

/**
 * @summary Reset all statistics to zeroes
 */
export const statsReset = async (options?: RequestInit): Promise<void> => {
    return customFetch<void>(getStatsResetUrl(), {
        ...options,
        method: 'POST',
    });
};

export const getGetStatsConfigUrl = () => {
    return `control/stats/config`;
};

/**
 * @summary Get statistics parameters
 */
export const getStatsConfig = async (options?: RequestInit): Promise<GetStatsConfigResponse> => {
    return customFetch<GetStatsConfigResponse>(getGetStatsConfigUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPutStatsConfigUrl = () => {
    return `control/stats/config/update`;
};

/**
 * @summary Set statistics parameters
 */
export const putStatsConfig = async (
    getStatsConfigResponse: GetStatsConfigResponse,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getPutStatsConfigUrl(), {
        ...options,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(getStatsConfigResponse),
    });
};

export const getTlsStatusUrl = () => {
    return `control/tls/status`;
};

/**
 * @summary Returns TLS configuration and its status
 */
export const tlsStatus = async (options?: RequestInit): Promise<TlsConfig> => {
    return customFetch<TlsConfig>(getTlsStatusUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getTlsConfigureUrl = () => {
    return `control/tls/configure`;
};

/**
 * @summary Updates current TLS configuration
 */
export const tlsConfigure = async (
    tlsConfigBody: TlsConfigBody,
    options?: RequestInit,
): Promise<TlsConfig> => {
    return customFetch<TlsConfig>(getTlsConfigureUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(tlsConfigBody),
    });
};

export const getTlsValidateUrl = () => {
    return `control/tls/validate`;
};

/**
 * @summary Checks if the current TLS configuration is valid
 */
export const tlsValidate = async (
    tlsConfigBody: TlsConfigBody,
    options?: RequestInit,
): Promise<TlsConfig> => {
    return customFetch<TlsConfig>(getTlsValidateUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(tlsConfigBody),
    });
};

export const getDhcpStatusUrl = () => {
    return `control/dhcp/status`;
};

/**
 * @summary Gets the current DHCP settings and status
 */
export const dhcpStatus = async (options?: RequestInit): Promise<DhcpStatus> => {
    return customFetch<DhcpStatus>(getDhcpStatusUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getDhcpInterfacesUrl = () => {
    return `control/dhcp/interfaces`;
};

/**
 * @summary Gets the available interfaces
 */
export const dhcpInterfaces = async (options?: RequestInit): Promise<DHCPNetInterfaces> => {
    return customFetch<DHCPNetInterfaces>(getDhcpInterfacesUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getDhcpSetConfigUrl = () => {
    return `control/dhcp/set_config`;
};

/**
 * @summary Updates the current DHCP server configuration
 */
export const dhcpSetConfig = async (
    dhcpConfig?: DhcpConfig,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getDhcpSetConfigUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(dhcpConfig),
    });
};

export const getCheckActiveDhcpUrl = () => {
    return `control/dhcp/find_active_dhcp`;
};

/**
 * @summary Searches for an active DHCP server on the network
 */
export const checkActiveDhcp = async (
    dhcpFindActiveReq?: DhcpFindActiveReq,
    options?: RequestInit,
): Promise<DhcpSearchResult> => {
    return customFetch<DhcpSearchResult>(getCheckActiveDhcpUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(dhcpFindActiveReq),
    });
};

export const getDhcpAddStaticLeaseUrl = () => {
    return `control/dhcp/add_static_lease`;
};

/**
 * @summary Adds a static lease
 */
export const dhcpAddStaticLease = async (
    dhcpStaticLeaseBody: DhcpStaticLeaseBody,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getDhcpAddStaticLeaseUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(dhcpStaticLeaseBody),
    });
};

export const getDhcpRemoveStaticLeaseUrl = () => {
    return `control/dhcp/remove_static_lease`;
};

/**
 * @summary Removes a static lease
 */
export const dhcpRemoveStaticLease = async (
    dhcpStaticLeaseBody: DhcpStaticLeaseBody,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getDhcpRemoveStaticLeaseUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(dhcpStaticLeaseBody),
    });
};

export const getDhcpUpdateStaticLeaseUrl = () => {
    return `control/dhcp/update_static_lease`;
};

/**
 * Updates IP address, hostname of the static lease.  IP version must be the same as previous.
 * @summary Updates a static lease
 */
export const dhcpUpdateStaticLease = async (
    dhcpStaticLeaseBody: DhcpStaticLeaseBody,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getDhcpUpdateStaticLeaseUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(dhcpStaticLeaseBody),
    });
};

export const getDhcpResetUrl = () => {
    return `control/dhcp/reset`;
};

/**
 * @summary Reset DHCP configuration
 */
export const dhcpReset = async (options?: RequestInit): Promise<void> => {
    return customFetch<void>(getDhcpResetUrl(), {
        ...options,
        method: 'POST',
    });
};

export const getDhcpResetLeasesUrl = () => {
    return `control/dhcp/reset_leases`;
};

/**
 * @summary Reset DHCP leases
 */
export const dhcpResetLeases = async (options?: RequestInit): Promise<void> => {
    return customFetch<void>(getDhcpResetLeasesUrl(), {
        ...options,
        method: 'POST',
    });
};

export const getFilteringStatusUrl = () => {
    return `control/filtering/status`;
};

/**
 * @summary Get filtering parameters
 */
export const filteringStatus = async (options?: RequestInit): Promise<FilterStatus> => {
    return customFetch<FilterStatus>(getFilteringStatusUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getFilteringConfigUrl = () => {
    return `control/filtering/config`;
};

/**
 * @summary Set filtering parameters
 */
export const filteringConfig = async (
    filterConfig: FilterConfig,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getFilteringConfigUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(filterConfig),
    });
};

export const getFilteringAddURLUrl = () => {
    return `control/filtering/add_url`;
};

/**
 * @summary Add filter URL or an absolute file path
 */
export const filteringAddURL = async (
    addUrlRequest: AddUrlRequest,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getFilteringAddURLUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(addUrlRequest),
    });
};

export const getFilteringRemoveURLUrl = () => {
    return `control/filtering/remove_url`;
};

/**
 * @summary Remove filter URL
 */
export const filteringRemoveURL = async (
    removeUrlRequest: RemoveUrlRequest,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getFilteringRemoveURLUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(removeUrlRequest),
    });
};

export const getFilteringSetURLUrl = () => {
    return `control/filtering/set_url`;
};

/**
 * @summary Set URL parameters
 */
export const filteringSetURL = async (
    filterSetUrl?: FilterSetUrl,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getFilteringSetURLUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(filterSetUrl),
    });
};

export const getFilteringRefreshUrl = () => {
    return `control/filtering/refresh`;
};

/**
 * @summary Reload filtering rules from URLs.  This might be needed if new URL was just added and you don't want to wait for automatic refresh to kick in. This API request is ratelimited, so you can call it freely as often as you like, it wont create unnecessary burden on servers that host the URL.  This should work as intended, a `force` parameter is offered as last-resort attempt to make filter lists fresh.  If you ever find yourself using `force` to make something work that otherwise wont, this is a bug and report it accordingly.

 */
export const filteringRefresh = async (
    filterRefreshRequest?: FilterRefreshRequest,
    options?: RequestInit,
): Promise<FilterRefreshResponse> => {
    return customFetch<FilterRefreshResponse>(getFilteringRefreshUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(filterRefreshRequest),
    });
};

export const getFilteringSetRulesUrl = () => {
    return `control/filtering/set_rules`;
};

/**
 * @summary Set user-defined filter rules
 */
export const filteringSetRules = async (
    setRulesRequest?: SetRulesRequest,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getFilteringSetRulesUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(setRulesRequest),
    });
};

export const getFilteringCheckHostUrl = (params: FilteringCheckHostParams) => {
    const normalizedParams = new URLSearchParams();

    Object.entries(params || {}).forEach(([key, value]) => {
        if (value !== undefined) {
            normalizedParams.append(key, value === null ? 'null' : String(value));
        }
    });

    const stringifiedParams = normalizedParams.toString();

    return stringifiedParams.length > 0
        ? `control/filtering/check_host?${stringifiedParams}`
        : `control/filtering/check_host`;
};

/**
 * @summary Check if host name is filtered
 */
export const filteringCheckHost = async (
    params: FilteringCheckHostParams,
    options?: RequestInit,
): Promise<FilterCheckHostResponse> => {
    return customFetch<FilterCheckHostResponse>(getFilteringCheckHostUrl(params), {
        ...options,
        method: 'GET',
    });
};

export const getSafebrowsingSettingsUrl = () => {
    return `control/safebrowsing`;
};

/**
 * @summary Replace safebrowsing settings
 */
export const safebrowsingSettings = async (
    safeBrowsingConfig: SafeBrowsingConfig,
    options?: RequestInit,
): Promise<SafeBrowsingConfig> => {
    return customFetch<SafeBrowsingConfig>(getSafebrowsingSettingsUrl(), {
        ...options,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(safeBrowsingConfig),
    });
};

export const getSafebrowsingEnableUrl = () => {
    return `control/safebrowsing/enable`;
};

/**
 * Deprecated: Use `PUT /control/safebrowsing` instead.
 * @deprecated
 * @summary Enable safebrowsing
 */
export const safebrowsingEnable = async (options?: RequestInit): Promise<void> => {
    return customFetch<void>(getSafebrowsingEnableUrl(), {
        ...options,
        method: 'POST',
    });
};

export const getSafebrowsingDisableUrl = () => {
    return `control/safebrowsing/disable`;
};

/**
 * Deprecated: Use `PUT /control/safebrowsing` instead.
 * @deprecated
 * @summary Disable safebrowsing
 */
export const safebrowsingDisable = async (options?: RequestInit): Promise<void> => {
    return customFetch<void>(getSafebrowsingDisableUrl(), {
        ...options,
        method: 'POST',
    });
};

export const getSafebrowsingStatusUrl = () => {
    return `control/safebrowsing/status`;
};

/**
 * @summary Get safebrowsing status
 */
export const safebrowsingStatus = async (options?: RequestInit): Promise<SafebrowsingStatus200> => {
    return customFetch<SafebrowsingStatus200>(getSafebrowsingStatusUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getParentalSettingsUrl = () => {
    return `control/parental`;
};

/**
 * @summary Replace parental filtering settings
 */
export const parentalSettings = async (
    parentalConfig: ParentalConfig,
    options?: RequestInit,
): Promise<ParentalConfig> => {
    return customFetch<ParentalConfig>(getParentalSettingsUrl(), {
        ...options,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(parentalConfig),
    });
};

export const getParentalEnableUrl = () => {
    return `control/parental/enable`;
};

/**
 * Deprecated: Use `PUT /control/parental` instead.
 * @deprecated
 * @summary Enable parental filtering
 */
export const parentalEnable = async (options?: RequestInit): Promise<void> => {
    return customFetch<void>(getParentalEnableUrl(), {
        ...options,
        method: 'POST',
    });
};

export const getParentalDisableUrl = () => {
    return `control/parental/disable`;
};

/**
 * Deprecated: Use `PUT /control/parental` instead.
 * @deprecated
 * @summary Disable parental filtering
 */
export const parentalDisable = async (options?: RequestInit): Promise<void> => {
    return customFetch<void>(getParentalDisableUrl(), {
        ...options,
        method: 'POST',
    });
};

export const getParentalStatusUrl = () => {
    return `control/parental/status`;
};

/**
 * @summary Get parental filtering status
 */
export const parentalStatus = async (options?: RequestInit): Promise<ParentalStatus200> => {
    return customFetch<ParentalStatus200>(getParentalStatusUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getSafesearchSettingsUrl = () => {
    return `control/safesearch/settings`;
};

/**
 * @summary Update safesearch settings
 */
export const safesearchSettings = async (
    safeSearchConfig?: SafeSearchConfig,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getSafesearchSettingsUrl(), {
        ...options,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(safeSearchConfig),
    });
};

export const getSafesearchStatusUrl = () => {
    return `control/safesearch/status`;
};

/**
 * @summary Get safesearch status
 */
export const safesearchStatus = async (options?: RequestInit): Promise<SafeSearchConfig> => {
    return customFetch<SafeSearchConfig>(getSafesearchStatusUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getClientsStatusUrl = () => {
    return `control/clients`;
};

/**
 * @summary Get information about configured clients
 */
export const clientsStatus = async (options?: RequestInit): Promise<Clients> => {
    return customFetch<Clients>(getClientsStatusUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getClientsAddUrl = () => {
    return `control/clients/add`;
};

/**
 * @summary Add a new client
 */
export const clientsAdd = async (client: Client, options?: RequestInit): Promise<void> => {
    return customFetch<void>(getClientsAddUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(client),
    });
};

export const getClientsDeleteUrl = () => {
    return `control/clients/delete`;
};

/**
 * @summary Remove a client
 */
export const clientsDelete = async (
    clientDelete: ClientDelete,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getClientsDeleteUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(clientDelete),
    });
};

export const getClientsUpdateUrl = () => {
    return `control/clients/update`;
};

/**
 * @summary Update client information
 */
export const clientsUpdate = async (
    clientUpdate: ClientUpdate,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getClientsUpdateUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(clientUpdate),
    });
};

export const getClientsSearchUrl = () => {
    return `control/clients/search`;
};

/**
 * @summary Retrieve information about clients by performing an exact match search using IP addresses, CIDRs, MAC addresses, or ClientIDs.

 */
export const clientsSearch = async (
    clientsSearchRequest: ClientsSearchRequest,
    options?: RequestInit,
): Promise<ClientsFindResponse> => {
    return customFetch<ClientsFindResponse>(getClientsSearchUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(clientsSearchRequest),
    });
};

export const getAccessListUrl = () => {
    return `control/access/list`;
};

/**
 * @summary List (dis)allowed clients, blocked hosts, etc.
 */
export const accessList = async (options?: RequestInit): Promise<AccessList> => {
    return customFetch<AccessList>(getAccessListUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getAccessSetUrl = () => {
    return `control/access/set`;
};

/**
 * @summary Set (dis)allowed clients, blocked hosts, etc.
 */
export const accessSet = async (accessList: AccessList, options?: RequestInit): Promise<void> => {
    return customFetch<void>(getAccessSetUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(accessList),
    });
};

export const getBlockedServicesAllUrl = () => {
    return `control/blocked_services/all`;
};

/**
 * @summary Get available services to use for blocking
 */
export const blockedServicesAll = async (options?: RequestInit): Promise<BlockedServicesAll> => {
    return customFetch<BlockedServicesAll>(getBlockedServicesAllUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getBlockedServicesScheduleUrl = () => {
    return `control/blocked_services/get`;
};

/**
 * @summary Get blocked services
 */
export const blockedServicesSchedule = async (
    options?: RequestInit,
): Promise<BlockedServicesSchedule> => {
    return customFetch<BlockedServicesSchedule>(getBlockedServicesScheduleUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getBlockedServicesScheduleUpdateUrl = () => {
    return `control/blocked_services/update`;
};

/**
 * @summary Update blocked services
 */
export const blockedServicesScheduleUpdate = async (
    blockedServicesSchedule: BlockedServicesSchedule,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getBlockedServicesScheduleUpdateUrl(), {
        ...options,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(blockedServicesSchedule),
    });
};

export const getRewriteListUrl = () => {
    return `control/rewrite/list`;
};

/**
 * @summary Get list of Rewrite rules
 */
export const rewriteList = async (options?: RequestInit): Promise<RewriteList> => {
    return customFetch<RewriteList>(getRewriteListUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getRewriteAddUrl = () => {
    return `control/rewrite/add`;
};

/**
 * @summary Add a new Rewrite rule
 */
export const rewriteAdd = async (
    rewriteEntryBody: RewriteEntryBody,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getRewriteAddUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(rewriteEntryBody),
    });
};

export const getRewriteDeleteUrl = () => {
    return `control/rewrite/delete`;
};

/**
 * @summary Remove a Rewrite rule
 */
export const rewriteDelete = async (
    rewriteEntryBody: RewriteEntryBody,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getRewriteDeleteUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(rewriteEntryBody),
    });
};

export const getRewriteSettingsGetUrl = () => {
    return `control/rewrite/settings`;
};

/**
 * @summary Get rewrite settings
 */
export const rewriteSettingsGet = async (options?: RequestInit): Promise<RewriteSettings> => {
    return customFetch<RewriteSettings>(getRewriteSettingsGetUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getRewriteSettingsUpdateUrl = () => {
    return `control/rewrite/settings/update`;
};

/**
 * @summary Update rewrite settings
 */
export const rewriteSettingsUpdate = async (
    rewriteSettingsBody: RewriteSettingsBody,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getRewriteSettingsUpdateUrl(), {
        ...options,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(rewriteSettingsBody),
    });
};

export const getRewriteUpdateUrl = () => {
    return `control/rewrite/update`;
};

/**
 * @summary Update a Rewrite rule
 */
export const rewriteUpdate = async (
    rewriteUpdateBody: RewriteUpdateBody,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getRewriteUpdateUrl(), {
        ...options,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(rewriteUpdateBody),
    });
};

export const getInstallGetAddressesUrl = () => {
    return `control/install/get_addresses`;
};

/**
 * @summary Gets the network interfaces information.
 */
export const installGetAddresses = async (options?: RequestInit): Promise<AddressesInfo> => {
    return customFetch<AddressesInfo>(getInstallGetAddressesUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getInstallCheckConfigUrl = () => {
    return `control/install/check_config`;
};

/**
 * @summary Checks configuration
 */
export const installCheckConfig = async (
    checkConfigRequest: CheckConfigRequest,
    options?: RequestInit,
): Promise<CheckConfigResponse> => {
    return customFetch<CheckConfigResponse>(getInstallCheckConfigUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(checkConfigRequest),
    });
};

export const getInstallConfigureUrl = () => {
    return `control/install/configure`;
};

/**
 * @summary Applies the initial configuration.
 */
export const installConfigure = async (
    initialConfiguration: InitialConfiguration,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getInstallConfigureUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(initialConfiguration),
    });
};

export const getLoginUrl = () => {
    return `control/login`;
};

/**
 * @summary Perform administrator log-in
 */
export const login = async (login: Login, options?: RequestInit): Promise<void> => {
    return customFetch<void>(getLoginUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(login),
    });
};

export const getLogoutUrl = () => {
    return `control/logout`;
};

/**
 * @summary Perform administrator log-out
 */
export const logout = async (options?: RequestInit): Promise<unknown> => {
    return customFetch<unknown>(getLogoutUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getUpdateProfileUrl = () => {
    return `control/profile/update`;
};

/**
 * @summary Updates current user info
 */
export const updateProfile = async (
    profileInfo?: ProfileInfo,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getUpdateProfileUrl(), {
        ...options,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(profileInfo),
    });
};

export const getGetProfileUrl = () => {
    return `control/profile`;
};

export const getProfile = async (options?: RequestInit): Promise<ProfileInfo> => {
    return customFetch<ProfileInfo>(getGetProfileUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getMobileConfigDoHUrl = (params: MobileConfigDoHParams) => {
    const normalizedParams = new URLSearchParams();

    Object.entries(params || {}).forEach(([key, value]) => {
        if (value !== undefined) {
            normalizedParams.append(key, value === null ? 'null' : String(value));
        }
    });

    const stringifiedParams = normalizedParams.toString();

    return stringifiedParams.length > 0
        ? `control/apple/doh.mobileconfig?${stringifiedParams}`
        : `control/apple/doh.mobileconfig`;
};

/**
 * @summary Get DNS over HTTPS .mobileconfig.
 */
export const mobileConfigDoH = async (
    params: MobileConfigDoHParams,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getMobileConfigDoHUrl(params), {
        ...options,
        method: 'GET',
    });
};

export const getMobileConfigDoTUrl = (params: MobileConfigDoTParams) => {
    const normalizedParams = new URLSearchParams();

    Object.entries(params || {}).forEach(([key, value]) => {
        if (value !== undefined) {
            normalizedParams.append(key, value === null ? 'null' : String(value));
        }
    });

    const stringifiedParams = normalizedParams.toString();

    return stringifiedParams.length > 0
        ? `control/apple/dot.mobileconfig?${stringifiedParams}`
        : `control/apple/dot.mobileconfig`;
};

/**
 * @summary Get DNS over TLS .mobileconfig.
 */
export const mobileConfigDoT = async (
    params: MobileConfigDoTParams,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getMobileConfigDoTUrl(params), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlStatusUrl = () => {
    return `control/pccontrol/status`;
};

/**
 * @summary Get PC Control runtime status
 */
export const pcControlStatus = async (options?: RequestInit): Promise<PCControlStatus> => {
    return customFetch<PCControlStatus>(getPcControlStatusUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlGetConfigUrl = () => {
    return `control/pccontrol/config`;
};

/**
 * @summary Get PC Control configuration
 */
export const pcControlGetConfig = async (options?: RequestInit): Promise<PCControlConfig> => {
    return customFetch<PCControlConfig>(getPcControlGetConfigUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlUpdateConfigUrl = () => {
    return `control/pccontrol/config/update`;
};

/**
 * @summary Replace PC Control configuration
 */
export const pcControlUpdateConfig = async (
    pCControlConfig: PCControlConfig,
    options?: RequestInit,
): Promise<PCControlConfig> => {
    return customFetch<PCControlConfig>(getPcControlUpdateConfigUrl(), {
        ...options,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlConfig),
    });
};

export const getPcControlUsersUrl = () => {
    return `control/pccontrol/users`;
};

/**
 * @summary Get controlled Windows users
 */
export const pcControlUsers = async (options?: RequestInit): Promise<PCControlUserStatus[]> => {
    return customFetch<PCControlUserStatus[]>(getPcControlUsersUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlUpdateUserUrl = (id: string) => {
    return `control/pccontrol/users/${id}`;
};

/**
 * @summary Create or update one controlled user policy
 */
export const pcControlUpdateUser = async (
    id: string,
    pCControlUserPolicy: PCControlUserPolicy,
    options?: RequestInit,
): Promise<PCControlUserStatus[]> => {
    return customFetch<PCControlUserStatus[]>(getPcControlUpdateUserUrl(id), {
        ...options,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlUserPolicy),
    });
};

export const getPcControlResetUserCounterUrl = (id: string) => {
    return `control/pccontrol/users/${id}/reset_counter`;
};

/**
 * @summary Reset user login counter
 */
export const pcControlResetUserCounter = async (
    id: string,
    options?: RequestInit,
): Promise<PCControlUserStatus[]> => {
    return customFetch<PCControlUserStatus[]>(getPcControlResetUserCounterUrl(id), {
        ...options,
        method: 'POST',
    });
};

export const getPcControlTimerStartUrl = () => {
    return `control/pccontrol/timer/start`;
};

/**
 * @summary Start or replace a shutdown timer
 */
export const pcControlTimerStart = async (
    pCControlTimerRequest: PCControlTimerRequest,
    options?: RequestInit,
): Promise<PCControlStatus> => {
    return customFetch<PCControlStatus>(getPcControlTimerStartUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlTimerRequest),
    });
};

export const getPcControlTimerCancelUrl = () => {
    return `control/pccontrol/timer/cancel`;
};

/**
 * @summary Cancel a shutdown timer
 */
export const pcControlTimerCancel = async (
    pCControlTimerRequest?: PCControlTimerRequest,
    options?: RequestInit,
): Promise<PCControlStatus> => {
    return customFetch<PCControlStatus>(getPcControlTimerCancelUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlTimerRequest),
    });
};

export const getPcControlTimerResetUrl = () => {
    return `control/pccontrol/timer/reset`;
};

/**
 * @summary Reset a shutdown timer to policy defaults
 */
export const pcControlTimerReset = async (
    pCControlTimerRequest: PCControlTimerRequest,
    options?: RequestInit,
): Promise<PCControlStatus> => {
    return customFetch<PCControlStatus>(getPcControlTimerResetUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlTimerRequest),
    });
};

export const getPcControlGetAppPoliciesUrl = () => {
    return `control/pccontrol/apps/policies`;
};

/**
 * @summary Get application control policies
 */
export const pcControlGetAppPolicies = async (
    options?: RequestInit,
): Promise<PCControlApplicationPolicy[]> => {
    return customFetch<PCControlApplicationPolicy[]>(getPcControlGetAppPoliciesUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlPutAppPoliciesUrl = () => {
    return `control/pccontrol/apps/policies/update`;
};

/**
 * @summary Replace application control policies
 */
export const pcControlPutAppPolicies = async (
    pCControlApplicationPolicy: PCControlApplicationPolicy[],
    options?: RequestInit,
): Promise<PCControlApplicationPolicy[]> => {
    return customFetch<PCControlApplicationPolicy[]>(getPcControlPutAppPoliciesUrl(), {
        ...options,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlApplicationPolicy),
    });
};

export const getPcControlInstalledAppsUrl = () => {
    return `control/pccontrol/apps/installed`;
};

/**
 * @summary Get installed or discoverable application inventory
 */
export const pcControlInstalledApps = async (
    options?: RequestInit,
): Promise<PCControlInstalledApplication[]> => {
    return customFetch<PCControlInstalledApplication[]>(getPcControlInstalledAppsUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlRunningAppsUrl = () => {
    return `control/pccontrol/apps/running`;
};

/**
 * @summary Get latest observed process list
 */
export const pcControlRunningApps = async (
    options?: RequestInit,
): Promise<PCControlProcessInfo[]> => {
    return customFetch<PCControlProcessInfo[]>(getPcControlRunningAppsUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlApplicationUsageUrl = () => {
    return `control/pccontrol/apps/usage`;
};

/**
 * @summary Get persistent per-day application usage summaries
 */
export const pcControlApplicationUsage = async (
    options?: RequestInit,
): Promise<PCControlApplicationUsageSummary[]> => {
    return customFetch<PCControlApplicationUsageSummary[]>(getPcControlApplicationUsageUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlNetworkUrl = () => {
    return `control/pccontrol/network`;
};

/**
 * @summary Get network interface inventory
 */
export const pcControlNetwork = async (
    options?: RequestInit,
): Promise<PCControlNetworkInventory> => {
    return customFetch<PCControlNetworkInventory>(getPcControlNetworkUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlNetworkApplyUrl = () => {
    return `control/pccontrol/network/apply`;
};

/**
 * @summary Apply a network interface mutation
 */
export const pcControlNetworkApply = async (
    pCControlNetworkChange: PCControlNetworkChange,
    options?: RequestInit,
): Promise<PCControlNetworkInventory> => {
    return customFetch<PCControlNetworkInventory>(getPcControlNetworkApplyUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlNetworkChange),
    });
};

export const getPcControlUserBlockUrl = (id: string) => {
    return `control/pccontrol/users/${id}/block`;
};

/**
 * Blocking locks all active sessions of the user immediately and keeps locking new sessions on every monitor scan until the flag is cleared. Applications keep running in the locked session, so no progress is lost.
 * @summary Set or clear the manual blocked flag of a controlled user
 */
export const pcControlUserBlock = async (
    id: string,
    pCControlUserBlockRequest: PCControlUserBlockRequest,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getPcControlUserBlockUrl(id), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlUserBlockRequest),
    });
};

export const getPcControlUserGrantUrl = (id: string) => {
    return `control/pccontrol/users/${id}/grant`;
};

/**
 * Adds the given minutes to today's manually granted budget extension. The grant is persisted immediately and lifts the exhaustion enforcement on the next monitor scan.
 * @summary Extend today's time budget of a controlled user
 */
export const pcControlUserGrant = async (
    id: string,
    pCControlTimeGrant: PCControlTimeGrant,
    options?: RequestInit,
): Promise<PCControlUserStatus[]> => {
    return customFetch<PCControlUserStatus[]>(getPcControlUserGrantUrl(id), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlTimeGrant),
    });
};

export const getPcControlUserTimerAdjustUrl = (id: string) => {
    return `control/pccontrol/users/${id}/timer/adjust`;
};

export const pcControlUserTimerAdjust = async (
    id: string,
    request: PCControlTimerAdjustmentRequest,
    options?: RequestInit,
): Promise<PCControlStatus> => {
    return customFetch<PCControlStatus>(getPcControlUserTimerAdjustUrl(id), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(request),
    });
};

export const getPcControlAccountsUrl = () => {
    return `control/pccontrol/accounts`;
};

/**
 * Read-only inventory of local accounts with enabled state and administrator membership.  Passwords are never part of the inventory.
 * @summary List local Windows accounts
 */
export const pcControlAccounts = async (
    options?: RequestInit,
): Promise<PCControlLocalAccount[]> => {
    return customFetch<PCControlLocalAccount[]>(getPcControlAccountsUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlAccountGroupsUrl = () => {
    return `control/pccontrol/accounts/groups`;
};

/**
 * @summary List local Windows groups and members
 */
export const pcControlAccountGroups = async (
    options?: RequestInit,
): Promise<PCControlLocalGroup[]> => {
    return customFetch<PCControlLocalGroup[]>(getPcControlAccountGroupsUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlAccountSetEnabledUrl = () => {
    return `control/pccontrol/accounts/set_enabled`;
};

/**
 * Disabling the last enabled administrator account is refused.  Honours dry-run mode.
 * @summary Enable or disable a local Windows account
 */
export const pcControlAccountSetEnabled = async (
    pCControlAccountEnabledRequest: PCControlAccountEnabledRequest,
    options?: RequestInit,
): Promise<PCControlLocalAccount[]> => {
    return customFetch<PCControlLocalAccount[]>(getPcControlAccountSetEnabledUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlAccountEnabledRequest),
    });
};

export const getPcControlAccountGroupSetMemberUrl = () => {
    return `control/pccontrol/accounts/groups/set_member`;
};

/**
 * Refuses to remove the last enabled local administrator. Honours dry-run mode.
 * @summary Add or remove a local Windows account from a group
 */
export const pcControlAccountGroupSetMember = async (
    pCControlAccountGroupMemberRequest: PCControlAccountGroupMemberRequest,
    options?: RequestInit,
): Promise<PCControlLocalGroup[]> => {
    return customFetch<PCControlLocalGroup[]>(getPcControlAccountGroupSetMemberUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlAccountGroupMemberRequest),
    });
};

export const getPcControlAccountSetPasswordUrl = () => {
    return `control/pccontrol/accounts/set_password`;
};

/**
 * Write-only operation; the password is never logged or returned.  Honours dry-run mode.
 * @summary Set a new password of a local Windows account
 */
export const pcControlAccountSetPassword = async (
    pCControlAccountPasswordRequest: PCControlAccountPasswordRequest,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getPcControlAccountSetPasswordUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlAccountPasswordRequest),
    });
};

export const getPcControlAutologonGetUrl = () => {
    return `control/pccontrol/autologon`;
};

/**
 * Returns whether automatic logon is enabled and for which account. The stored password is never returned, only its presence.
 * @summary Get the Windows automatic logon configuration
 */
export const pcControlAutologonGet = async (
    options?: RequestInit,
): Promise<PCControlAutologonInfo> => {
    return customFetch<PCControlAutologonInfo>(getPcControlAutologonGetUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlFirewallUrl = (params?: PcControlFirewallParams) => {
    const normalizedParams = new URLSearchParams();

    Object.entries(params || {}).forEach(([key, value]) => {
        if (value !== undefined) {
            normalizedParams.append(key, value === null ? 'null' : String(value));
        }
    });

    const stringifiedParams = normalizedParams.toString();

    return stringifiedParams.length > 0
        ? `control/pccontrol/firewall?${stringifiedParams}`
        : `control/pccontrol/firewall`;
};

/**
 * Returns the read-only snapshot of Windows Firewall rules.  Results are cached for one minute unless the refresh parameter is set.
 * @summary List Windows Firewall rules (read-only)
 */
export const pcControlFirewall = async (
    params?: PcControlFirewallParams,
    options?: RequestInit,
): Promise<PCControlFirewallInventory> => {
    return customFetch<PCControlFirewallInventory>(getPcControlFirewallUrl(params), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlFirewallApplyUrl = () => {
    return `control/pccontrol/firewall/apply`;
};

export const pcControlFirewallApply = async (
    change: PCControlFirewallRuleChange,
    options?: RequestInit,
): Promise<{ ok?: boolean }> => {
    return customFetch<{ ok?: boolean }>(getPcControlFirewallApplyUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(change),
    });
};

export const getPcControlAutologonSetUrl = () => {
    return `control/pccontrol/autologon/update`;
};

/**
 * Enabling requires the account username and password; the password is write-only and is stored in the Winlogon registry key exactly like the standard Windows autologon does.  Disabling clears the stored password.
 * @summary Configure or disable Windows automatic logon
 */
export const pcControlAutologonSet = async (
    pCControlAutologonConfig: PCControlAutologonConfig,
    options?: RequestInit,
): Promise<PCControlAutologonInfo> => {
    return customFetch<PCControlAutologonInfo>(getPcControlAutologonSetUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlAutologonConfig),
    });
};

export const getPcControlNotificationTestUrl = () => {
    return `control/pccontrol/notifications/test`;
};

/**
 * Renders the configured warning template with the live timer values (or sample values when no timer is running) and shows it in every active session of the controlled users through WTSSendMessage. Works regardless of dry-run so the operator can validate the end-to-end pipeline before enforcement goes live.
 * @summary Send a test session notification
 */
export const pcControlNotificationTest = async (
    options?: RequestInit,
): Promise<PcControlNotificationTest200> => {
    return customFetch<PcControlNotificationTest200>(getPcControlNotificationTestUrl(), {
        ...options,
        method: 'POST',
    });
};

export const getPcControlSessionsUrl = () => {
    return `control/pccontrol/sessions`;
};

/**
 * Returns the current Windows Terminal Services sessions so the operator can pick the target of a custom session message.
 * @summary List active Windows sessions
 */
export const pcControlSessions = async (
    options?: RequestInit,
): Promise<PcControlSessions200Item[]> => {
    return customFetch<PcControlSessions200Item[]>(getPcControlSessionsUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlNotificationSendUrl = () => {
    return `control/pccontrol/notifications/send`;
};

/**
 * Shows an operator-written message box inside the chosen Windows session through WTSSendMessage, regardless of dry-run mode.
 * @summary Send a custom message into a Windows session
 */
export const pcControlNotificationSend = async (
    pcControlNotificationSendBody: PcControlNotificationSendBody,
    options?: RequestInit,
): Promise<PcControlNotificationSend200> => {
    return customFetch<PcControlNotificationSend200>(getPcControlNotificationSendUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pcControlNotificationSendBody),
    });
};

export const getUsersListUrl = () => {
    return `control/users/list`;
};

/**
 * Lists the legacy web interface logins without password hashes.  For each login the response reports whether it currently resolves to a Windows-backed sign-in and whether the legacy password is effective.
 * @summary List legacy web users
 */
export const usersList = async (options?: RequestInit): Promise<WebUsersListResponse> => {
    return customFetch<WebUsersListResponse>(getUsersListUrl(), {
        ...options,
        method: 'GET',
    });
};

export const getUsersUpdatePasswordUrl = () => {
    return `control/users/password`;
};

/**
 * Replaces the legacy bcrypt password of an existing web user and persists the configuration file.  Existing sessions are left intact.
 * @summary Change the legacy password of a web user
 */
export const usersUpdatePassword = async (
    webUserPasswordUpdate: WebUserPasswordUpdate,
    options?: RequestInit,
): Promise<void> => {
    return customFetch<void>(getUsersUpdatePasswordUrl(), {
        ...options,
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(webUserPasswordUpdate),
    });
};

export const getPcControlAuditUrl = (params?: PcControlAuditParams) => {
    const normalizedParams = new URLSearchParams();

    Object.entries(params || {}).forEach(([key, value]) => {
        if (value !== undefined) {
            normalizedParams.append(key, value === null ? 'null' : String(value));
        }
    });

    const stringifiedParams = normalizedParams.toString();

    return stringifiedParams.length > 0
        ? `control/pccontrol/audit?${stringifiedParams}`
        : `control/pccontrol/audit`;
};

/**
 * @summary Get PC Control audit events
 */
export const pcControlAudit = async (
    params?: PcControlAuditParams,
    options?: RequestInit,
): Promise<PCControlAuditEvent[]> => {
    return customFetch<PCControlAuditEvent[]>(getPcControlAuditUrl(params), {
        ...options,
        method: 'GET',
    });
};

export const getPcControlWatchdogRepairUrl = () => {
    return `control/pccontrol/watchdog/repair`;
};

/**
 * @summary Force scheduled task repair
 */
export const pcControlWatchdogRepair = async (options?: RequestInit): Promise<PCControlStatus> => {
    return customFetch<PCControlStatus>(getPcControlWatchdogRepairUrl(), {
        ...options,
        method: 'POST',
    });
};

export const getPcControlPowerActionUrl = () => {
    return `control/pccontrol/power`;
};

/**
 * Executes a manual power action (shutdown, reboot, logoff, hibernate, reboot with application restart, reboot to the recovery menu, or abort of a pending shutdown).  While the power safety latch is engaged the action is only recorded in the audit log.  The abort action always executes regardless of the latch.
 * @summary Execute or simulate a manual power action
 */
export const pcControlPowerAction = async (
    pCControlPowerActionRequest: PCControlPowerActionRequest,
    options?: RequestInit,
): Promise<PCControlPowerActionResult> => {
    return customFetch<PCControlPowerActionResult>(getPcControlPowerActionUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlPowerActionRequest),
    });
};

export const getPcControlPowerSafetyUrl = () => {
    return `control/pccontrol/power/safety`;
};

/**
 * Disarming is one-shot: the latch is consumed by the next power action attempt and automatically re-engages.  A service restart always re-engages the safety.
 * @summary Toggle the manual power action safety latch
 */
export const pcControlPowerSafety = async (
    pCControlPowerSafetyRequest: PCControlPowerSafetyRequest,
    options?: RequestInit,
): Promise<PCControlPowerSafetyState> => {
    return customFetch<PCControlPowerSafetyState>(getPcControlPowerSafetyUrl(), {
        ...options,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...options?.headers },
        body: JSON.stringify(pCControlPowerSafetyRequest),
    });
};
