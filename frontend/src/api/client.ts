import { useEffect, useRef, useState } from 'react';
import type {
  AlertChannelRow,
  AlertDeliveryRow,
  AlertPolicyRow,
  AlertRuleRow,
  AuditChainVerification,
  AuditLogEntry,
  AuditSummaryReport,
  AuthStatusResponse,
  AuthUser,
  CompanyProfile,
  DeviceDetailResponse,
  DeviceDto,
  DeviceServiceRow,
  DutyShiftRow,
  FleetOverview,
  DiagnoseResult,
  DiagnoseTool,
  DeviceTemplate,
  DeviceTrends,
  HandoffSummary,
  IncidentContext,
  IncidentDto,
  KnowledgeArticle,
  MaintenanceWindowRow,
  AlertMessageTemplateRow,
  NetworkFindingRow,
  OnDutyOperator,
  RealtimeEvent,
  RemoteCommandJobRow,
  RemoteLaunchResponse,
  RunbookDto,
  RunbookStep,
  ScanResponse,
  ScanScheduleRow,
  ScanSnapshotRow,
  SnapshotDiff,
  ScheduledReportRow,
  ServiceCommentDto,
  ServiceMediaDto,
  ServiceRecordDetail,
  ServiceRecordDto,
  SessionRow,
  SnmpProfileRow,
  SyslogEventRow,
  SyslogRuleRow,
  SystemInfo,
  SystemHealth,
  PreflightReport,
  LocalControlStatus,
  AutostartStatus,
  ServiceSlaTargets,
  SlaTargets,
  MetricThresholdRow,
  TopologyResponse,
  TotpSetupResponse,
  UpsertDevicePayload,
  OperatorRow,
  UserRow,
  RoleDto,
  PermissionDef,
  UserPermissionState,
  IssueSummaryRow,
} from '../types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    let msg = `Error HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

async function requestForm<T>(url: string, form: FormData, method = 'POST'): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    method,
    body: form,
  });
  if (!res.ok) {
    let msg = `Error HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

async function requestBlob(url: string): Promise<Blob> {
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) {
    let msg = `Error HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.blob();
}

export const api = {
  // Auth & Sessions
  authStatus: () => request<AuthStatusResponse>('/api/auth/status'),
  setupAdmin: (payload: {
    username: string;
    full_name: string;
    email?: string;
    password: string;
  }) =>
    request<AuthUser>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (username: string, password: string, totp_code?: string) =>
    request<AuthUser>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username,
        password,
        ...(totp_code ? { totp_code } : {}),
      }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  changeMyPassword: (current_password: string, new_password: string) =>
    request<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ current_password, new_password }),
    }),
  beginMfaSetup: () =>
    request<TotpSetupResponse>('/api/auth/mfa/setup', { method: 'POST' }),
  confirmMfaSetup: (code: string) =>
    request<{ ok: boolean }>('/api/auth/mfa/confirm', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  disableMfa: (code: string) =>
    request<{ ok: boolean }>('/api/auth/mfa/disable', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  listMySessions: () => request<SessionRow[]>('/api/auth/sessions'),
  revokeMySession: (id: string) =>
    request<{ ok: boolean }>(`/api/auth/sessions/${id}`, { method: 'DELETE' }),
  getSessionPolicy: () =>
    request<{ single_session_on_login: boolean }>('/api/auth/session-policy'),
  setSessionPolicy: (single_session_on_login: boolean) =>
    request<{ single_session_on_login: boolean }>('/api/auth/session-policy', {
      method: 'PUT',
      body: JSON.stringify({ single_session_on_login }),
    }),

  // Overview, Topology & Devices
  overview: () => request<FleetOverview>('/api/overview'),
  topology: () => request<TopologyResponse>('/api/topology'),
  listDevices: (params?: {
    device_type?: string;
    status?: string;
    criticality?: string;
    site_name?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.device_type) qs.set('device_type', params.device_type);
    if (params?.status) qs.set('status', params.status);
    if (params?.criticality) qs.set('criticality', params.criticality);
    if (params?.site_name) qs.set('site_name', params.site_name);
    if (params?.search) qs.set('search', params.search);
    if (params?.limit != null) qs.set('limit', String(params.limit));
    if (params?.offset != null) qs.set('offset', String(params.offset));
    const s = qs.toString();
    return request<DeviceDto[]>(`/api/devices${s ? `?${s}` : ''}`);
  },
  getDeviceDetail: (id: string) => request<DeviceDetailResponse>(`/api/devices/${id}`),
  createDevice: (payload: UpsertDevicePayload) =>
    request<DeviceDto>('/api/devices', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDevice: (id: string, payload: UpsertDevicePayload) =>
    request<DeviceDto>(`/api/devices/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteDevice: (id: string) =>
    request<{ ok: boolean }>(`/api/devices/${id}`, { method: 'DELETE' }),
  checkDeviceNow: (id: string) =>
    request<{ queued: boolean }>(`/api/devices/${id}/check-now`, { method: 'POST' }),
  checkAllDevices: () =>
    request<{ queued: boolean }>('/api/devices/check-all', { method: 'POST' }),
  importDevicesCsv: (csv_content: string) =>
    request<{ created: number; skipped: number; errors: string[] }>('/api/devices/import-csv', {
      method: 'POST',
      body: JSON.stringify({ csv_content }),
    }),

  // Device Services & Agent Token
  createDeviceService: (
    deviceId: string,
    payload: {
      name: string;
      service_type: 'tcp' | 'http' | 'https' | 'dns' | 'tls' | 'rtsp';
      target: string;
      expected_status?: number;
      expected_keyword?: string;
      ssl_warn_days?: number;
      is_critical?: boolean;
    }
  ) =>
    request<DeviceServiceRow>(`/api/devices/${deviceId}/services`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteDeviceService: (deviceId: string, serviceId: string) =>
    request<{ ok: boolean }>(`/api/devices/${deviceId}/services/${serviceId}`, {
      method: 'DELETE',
    }),
  generateAgentToken: (deviceId: string) =>
    request<{
      device_id: string;
      agent_token: string;
      install_cmd_windows: string;
      server_url?: string;
      lan_ip?: string | null;
      agent_dir?: string;
      agent_exe?: string;
    }>(`/api/devices/${deviceId}/agent-token`, { method: 'POST' }),
  getAgentRuntime: () =>
    request<{
      lan_ip: string | null;
      port: number;
      server_url: string;
      agent_dir: string;
      agent_exe: string;
    }>('/api/agent-runtime'),
  buildAgentCommand: (token: string, intervalSec: number) =>
    request<{
      command: string;
      server_url: string;
      lan_ip: string | null;
      agent_dir: string;
      agent_exe: string;
      port: number;
    }>('/api/agent-command', {
      method: 'POST',
      body: JSON.stringify({ token, interval_sec: intervalSec }),
    }),

  // Remote access
  launchRemote: (deviceId: string, tool: string, reason?: string) =>
    request<RemoteLaunchResponse>(`/api/devices/${deviceId}/remote-launch`, {
      method: 'POST',
      body: JSON.stringify({ tool, reason }),
    }),

  // SNMP Profiles
  listSnmpProfiles: () => request<SnmpProfileRow[]>('/api/snmp-profiles'),
  createSnmpProfile: (payload: {
    name: string;
    version?: 'v2c' | 'v3';
    community?: string;
    v3_username?: string;
    v3_auth_protocol?: string;
    v3_auth_password?: string;
    v3_priv_protocol?: string;
    v3_priv_password?: string;
    port?: number;
    timeout_ms?: number;
  }) =>
    request<SnmpProfileRow>('/api/snmp-profiles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteSnmpProfile: (id: string) =>
    request<{ ok: boolean }>(`/api/snmp-profiles/${id}`, { method: 'DELETE' }),

  listKnowledge: (params?: {
    search?: string;
    device_id?: string;
    device_type?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.device_id) qs.set('device_id', params.device_id);
    if (params?.device_type) qs.set('device_type', params.device_type);
    const s = qs.toString();
    return request<KnowledgeArticle[]>(`/api/knowledge${s ? `?${s}` : ''}`);
  },
  createKnowledge: (payload: {
    title: string;
    body: string;
    device_id?: string | null;
    device_type?: string;
    vendor?: string;
    tags?: string[];
    is_enabled?: boolean;
  }) =>
    request<KnowledgeArticle>('/api/knowledge', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateKnowledge: (
    id: string,
    payload: {
      title: string;
      body: string;
      device_id?: string | null;
      device_type?: string;
      vendor?: string;
      tags?: string[];
      is_enabled?: boolean;
    }
  ) =>
    request<KnowledgeArticle>(`/api/knowledge/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteKnowledge: (id: string) =>
    request<{ ok: boolean }>(`/api/knowledge/${id}`, { method: 'DELETE' }),

  // Scanner, Schedules, Snapshots & Findings
  scannerDefaults: () => request<{ default_subnets: string[] }>('/api/scanner/defaults'),
  updateScannerDefaults: (default_subnets: string[]) =>
    request<{ default_subnets: string[] }>('/api/scanner/defaults', {
      method: 'PUT',
      body: JSON.stringify({ default_subnets }),
    }),
  runScan: (cidr: string, ports?: number[]) =>
    request<ScanResponse>('/api/scanner/scan', {
      method: 'POST',
      body: JSON.stringify({ cidr, ports, audit_changes: true }),
    }),
  listScanSchedules: () => request<ScanScheduleRow[]>('/api/scanner/schedules'),
  createScanSchedule: (payload: {
    name: string;
    cidr: string;
    interval_min?: number;
    alert_on_rogue?: boolean;
    alert_on_mac_change?: boolean;
    alert_on_port_drift?: boolean;
  }) =>
    request<ScanScheduleRow>('/api/scanner/schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteScanSchedule: (id: string) =>
    request<{ ok: boolean }>(`/api/scanner/schedules/${id}`, { method: 'DELETE' }),
  listScanSnapshots: () => request<ScanSnapshotRow[]>('/api/scanner/snapshots'),
  listFindings: (status?: string) =>
    request<NetworkFindingRow[]>(`/api/findings${status ? `?status=${status}` : ''}`),
  updateFinding: (id: string, status: 'acknowledged' | 'resolved' | 'ignored') =>
    request<{ ok: boolean }>(`/api/findings/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  // Syslog
  listSyslog: (params?: { search?: string; max_severity?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.max_severity != null) qs.set('max_severity', String(params.max_severity));
    if (params?.limit) qs.set('limit', String(params.limit));
    const s = qs.toString();
    return request<SyslogEventRow[]>(`/api/syslog${s ? `?${s}` : ''}`);
  },
  listSyslogRules: () => request<SyslogRuleRow[]>('/api/syslog/rules'),
  createSyslogRule: (payload: {
    name: string;
    pattern: string;
    max_severity?: number;
    alert_criticality?: string;
  }) =>
    request<SyslogRuleRow>('/api/syslog/rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteSyslogRule: (id: string) =>
    request<{ ok: boolean }>(`/api/syslog/rules/${id}`, { method: 'DELETE' }),

  // Incidents, Alert Channels, Rules, Deliveries & Maintenance
  listIncidents: (status?: string) =>
    request<IncidentDto[]>(`/api/incidents${status ? `?status=${status}` : ''}`),
  updateIncident: (
    id: string,
    action: 'acknowledge' | 'resolve' | 'claim' | 'assign' | 'unassign',
    resolution_note?: string,
    assignee_user_id?: string
  ) =>
    request<{ ok: boolean; status: string }>(`/api/incidents/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ action, resolution_note, assignee_user_id }),
    }),
  getIncidentContext: (id: string) => request<IncidentContext>(`/api/incidents/${id}/context`),
  toggleIncidentStep: (id: string, step_index: number, checked: boolean) =>
    request<{ ok: boolean }>(`/api/incidents/${id}/steps`, {
      method: 'POST',
      body: JSON.stringify({ step_index, checked }),
    }),
  listRunbooks: () => request<RunbookDto[]>('/api/runbooks'),
  createRunbook: (payload: {
    name: string;
    incident_type?: string;
    device_type?: string;
    steps: RunbookStep[];
    is_enabled?: boolean;
  }) =>
    request<RunbookDto>('/api/runbooks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateRunbook: (
    id: string,
    payload: {
      name: string;
      incident_type?: string;
      device_type?: string;
      steps: RunbookStep[];
      is_enabled?: boolean;
    }
  ) =>
    request<RunbookDto>(`/api/runbooks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteRunbook: (id: string) =>
    request<{ ok: boolean }>(`/api/runbooks/${id}`, { method: 'DELETE' }),
  diagnoseDevice: (
    id: string,
    tool: DiagnoseTool | string,
    opts?: { port?: number; url?: string }
  ) =>
    request<DiagnoseResult>(`/api/devices/${id}/diagnose`, {
      method: 'POST',
      body: JSON.stringify({ tool, ...opts }),
    }),
  getSystemHealth: () => request<SystemHealth>('/api/system/health'),
  runSystemPreflight: () => request<PreflightReport>('/api/system/preflight'),
  localStatus: () => request<LocalControlStatus>('/api/local/status'),
  localGetAutostart: () => request<AutostartStatus>('/api/local/autostart'),
  localSetAutostart: (enabled: boolean) =>
    request<AutostartStatus>('/api/local/autostart', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),
  localGetPreflight: () => request<PreflightReport>('/api/local/preflight'),
  localRunPreflight: () =>
    request<PreflightReport>('/api/local/preflight', { method: 'POST' }),
  localShutdown: () =>
    request<{ ok: boolean; stopping: boolean }>('/api/local/shutdown', {
      method: 'POST',
    }),
  localFactoryReset: () =>
    request<{ ok: boolean; stopping: boolean; message?: string }>(
      '/api/local/factory-reset',
      { method: 'POST' }
    ),
  diskUsage: () =>
    request<{
      db_bytes: number;
      backups_bytes: number;
      backups_manual_bytes: number;
      media_bytes: number;
      db_path: string;
      backups_dir: string;
      media_dir: string;
    }>('/api/system/disk-usage'),
  systemPrune: (payload?: {
    backups_manual_keep?: number;
    run_retention?: boolean;
    prune_auto_backups?: boolean;
  }) =>
    request<{
      ok: boolean;
      manual_removed: number;
      manual_bytes: number;
      auto_removed: number;
      auto_bytes: number;
      retention_ran: boolean;
    }>('/api/system/prune', {
      method: 'POST',
      body: JSON.stringify(payload ?? { backups_manual_keep: 3, run_retention: true }),
    }),
  publicReportConfig: () =>
    request<{
      enabled: boolean;
      org_name: string;
    }>('/api/public/report-config'),
  getPublicReportAdmin: () =>
    request<{
      enabled: boolean;
      pin_configured: boolean;
      report_path: string;
      critical_ip_limit: number;
      critical_mac_limit: number;
      critical_window_hours: number;
    }>('/api/system/public-report'),
  setPublicReportAdmin: (payload: {
    enabled: boolean;
    pin?: string;
    critical_ip_limit?: number;
    critical_mac_limit?: number;
    critical_window_hours?: number;
  }) =>
    request<{
      enabled: boolean;
      pin_configured: boolean;
      report_path: string;
      critical_ip_limit: number;
      critical_mac_limit: number;
      critical_window_hours: number;
    }>('/api/system/public-report', { method: 'PUT', body: JSON.stringify(payload) }),
  listRoles: () => request<RoleDto[]>('/api/roles'),
  listPermissionCatalog: () => request<PermissionDef[]>('/api/permissions'),
  createRole: (payload: { name: string; description?: string; permissions: string[] }) =>
    request<RoleDto>('/api/roles', { method: 'POST', body: JSON.stringify(payload) }),
  updateRole: (key: string, payload: { name: string; description?: string; permissions: string[] }) =>
    request<RoleDto>(`/api/roles/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteRole: (key: string) =>
    request<{ ok: boolean }>(`/api/roles/${encodeURIComponent(key)}`, { method: 'DELETE' }),
  getUserPermissions: (id: string) => request<UserPermissionState>(`/api/users/${id}/permissions`),
  setUserPermissions: (
    id: string,
    overrides: Array<{ permission: string; effect: 'grant' | 'deny' }>
  ) =>
    request<UserPermissionState>(`/api/users/${id}/permissions`, {
      method: 'PUT',
      body: JSON.stringify({ overrides }),
    }),
  issueSummary: () => request<IssueSummaryRow[]>('/api/service-records/issue-summary'),
  createPublicTicket: (payload: {
    pin: string;
    requester_name: string;
    title: string;
    description?: string;
    category?: string;
    priority?: string;
    department?: string;
    location_text?: string;
    reported_hostname?: string;
    issue_key?: string;
    file?: File | null;
  }) => {
    const form = new FormData();
    form.append('pin', payload.pin);
    form.append('requester_name', payload.requester_name);
    form.append('title', payload.title);
    if (payload.description) form.append('description', payload.description);
    if (payload.category) form.append('category', payload.category);
    if (payload.priority) form.append('priority', payload.priority);
    if (payload.department) form.append('department', payload.department);
    if (payload.location_text) form.append('location_text', payload.location_text);
    if (payload.reported_hostname) form.append('reported_hostname', payload.reported_hostname);
    if (payload.issue_key) form.append('issue_key', payload.issue_key);
    if (payload.file) form.append('file', payload.file);
    return requestForm<{
      id: string;
      title: string;
      matched_device_name?: string | null;
      matched_mac?: string | null;
      client_ip?: string | null;
    }>('/api/public/tickets', form);
  },
  listDeviceTemplates: () => request<DeviceTemplate[]>('/api/devices/templates'),
  getSnapshotDiff: (id: string, otherId: string) =>
    request<SnapshotDiff>(
      `/api/scanner/snapshots/${id}/diff?other_id=${encodeURIComponent(otherId)}`
    ),
  exportIncident: (id: string) => requestBlob(`/api/incidents/${id}/export`),
  getDeviceTrends: (id: string, days = 7) =>
    request<DeviceTrends>(`/api/devices/${id}/trends?days=${days}`),
  getHandoff: () => request<HandoffSummary>('/api/handoff'),
  listAlertChannels: () => request<AlertChannelRow[]>('/api/alert-channels'),
  getWhatsAppSetup: () =>
    request<{
      bridge_url: string;
      has_local_key: boolean;
      bridge_ready: boolean;
      message: string;
      groups: Array<{ id: string; name: string }>;
    }>('/api/whatsapp/setup'),
  createAlertChannel: (payload: {
    name: string;
    channel_type: 'telegram' | 'webhook' | 'email' | 'whatsapp';
    config: Record<string, unknown>;
    min_criticality: string;
    escalation_level?: number;
    is_enabled?: boolean;
  }) =>
    request<AlertChannelRow>('/api/alert-channels', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAlertChannel: (
    id: string,
    payload: {
      name?: string;
      config?: Record<string, unknown>;
      min_criticality?: string;
      escalation_level?: number;
      is_enabled?: boolean;
    }
  ) =>
    request<AlertChannelRow>(`/api/alert-channels/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteAlertChannel: (id: string) =>
    request<{ ok: boolean }>(`/api/alert-channels/${id}`, { method: 'DELETE' }),
  testAlertChannel: (id: string) =>
    request<{ ok: boolean }>(`/api/alert-channels/${id}/test`, { method: 'POST' }),
  listAlertTemplates: () => request<AlertMessageTemplateRow[]>('/api/alert-templates'),
  upsertAlertTemplate: (payload: {
    event_type: string;
    category?: string;
    subject_template: string;
    body_template: string;
    is_enabled?: boolean;
  }) =>
    request<AlertMessageTemplateRow>('/api/alert-templates', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  listAlertRules: () => request<AlertRuleRow[]>('/api/alert-rules'),
  createAlertRule: (payload: {
    name: string;
    channel_id: string;
    event_types?: string[];
    device_types?: string[];
    departments?: string[];
    min_criticality?: string;
    escalation_after_min?: number;
    renotify_interval_min?: number;
  }) =>
    request<AlertRuleRow>('/api/alert-rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteAlertRule: (id: string) =>
    request<{ ok: boolean }>(`/api/alert-rules/${id}`, { method: 'DELETE' }),
  listAlertPolicies: () => request<AlertPolicyRow[]>('/api/alert-policies'),
  patchAlertPolicy: (
    id: string,
    payload: {
      is_enabled?: boolean;
      renotify_interval_min?: number;
      channel_id?: string | null;
    }
  ) =>
    request<AlertPolicyRow>(`/api/alert-policies/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  listAlertDeliveries: () => request<AlertDeliveryRow[]>('/api/alert-deliveries'),
  listMaintenanceWindows: () => request<MaintenanceWindowRow[]>('/api/maintenance-windows'),
  createMaintenanceWindow: (payload: {
    name: string;
    device_id?: string | null;
    start_at: string;
    end_at: string;
    recurrence?: 'once' | 'daily' | 'weekly';
    weekday?: number | null;
    start_time?: string | null;
    end_time?: string | null;
    notify_on_transition?: boolean;
  }) =>
    request<MaintenanceWindowRow>('/api/maintenance-windows', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteMaintenanceWindow: (id: string) =>
    request<{ ok: boolean }>(`/api/maintenance-windows/${id}`, { method: 'DELETE' }),

  listDutyShifts: () => request<DutyShiftRow[]>('/api/duty-shifts'),
  listOnDuty: () => request<OnDutyOperator[]>('/api/duty-shifts/on-duty'),
  createDutyShift: (payload: {
    label: string;
    user_id: string;
    start_at: string;
    end_at: string;
    recurrence?: 'once' | 'daily' | 'weekly';
    weekday?: number | null;
    start_time?: string | null;
    end_time?: string | null;
    site_scope?: string | null;
  }) =>
    request<DutyShiftRow>('/api/duty-shifts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteDutyShift: (id: string) =>
    request<{ ok: boolean }>(`/api/duty-shifts/${id}`, { method: 'DELETE' }),

  listRemoteCommands: (deviceId: string) =>
    request<RemoteCommandJobRow[]>(`/api/devices/${deviceId}/remote-commands`),
  createRemoteCommand: (
    deviceId: string,
    payload: { command_key: string; args?: Record<string, unknown>; reason: string }
  ) =>
    request<RemoteCommandJobRow>(`/api/devices/${deviceId}/remote-commands`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Audit & Reports
  listAuditLogs: (params?: {
    action?: string;
    entity_type?: string;
    entity_id?: string;
    search?: string;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.action) qs.set('action', params.action);
    if (params?.entity_type) qs.set('entity_type', params.entity_type);
    if (params?.entity_id) qs.set('entity_id', params.entity_id);
    if (params?.search) qs.set('search', params.search);
    if (params?.limit) qs.set('limit', String(params.limit));
    const s = qs.toString();
    return request<AuditLogEntry[]>(`/api/audit-logs${s ? `?${s}` : ''}`);
  },
  verifyAuditChain: () => request<AuditChainVerification>('/api/audit-logs/verify'),
  executiveReport: (days = 30) =>
    request<AuditSummaryReport>(`/api/reports/executive?days=${days}`),
  listScheduledReports: () => request<ScheduledReportRow[]>('/api/scheduled-reports'),
  createScheduledReport: (payload: {
    name: string;
    report_type?: 'executive' | 'security' | 'remote';
    channel_id: string;
    frequency: 'daily' | 'weekly';
    weekday?: number;
    hour_utc?: number;
  }) =>
    request<ScheduledReportRow>('/api/scheduled-reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteScheduledReport: (id: string) =>
    request<{ ok: boolean }>(`/api/scheduled-reports/${id}`, { method: 'DELETE' }),

  // Users & System
  listUsers: () => request<UserRow[]>('/api/users'),
  listOperators: () => request<OperatorRow[]>('/api/operators'),
  createUser: (payload: {
    username: string;
    full_name: string;
    email?: string;
    password: string;
    role: string;
  }) =>
    request<UserRow>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (
    id: string,
    payload: {
      full_name?: string;
      email?: string;
      role?: string;
      is_active?: boolean;
      password?: string;
    }
  ) =>
    request<UserRow>(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteUser: (id: string) =>
    request<{ ok: boolean }>(`/api/users/${id}`, { method: 'DELETE' }),
  systemInfo: () => request<SystemInfo>('/api/system/info'),
  getCompanyProfile: () => request<CompanyProfile>('/api/company'),
  updateCompanyProfile: (payload: {
    name: string;
    product_name?: string;
    legal_name?: string;
    tax_id?: string;
    address?: string;
    city?: string;
    phone?: string;
    email?: string;
    website?: string;
    report_footer?: string;
  }) =>
    request<CompanyProfile>('/api/company', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  uploadCompanyLogo: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return requestForm<CompanyProfile>('/api/company/logo', form);
  },
  deleteCompanyLogo: () =>
    request<CompanyProfile>('/api/company/logo', { method: 'DELETE' }),
  companyLogoUrl: (updatedAt?: string | null) =>
    `/api/company/logo${updatedAt ? `?v=${encodeURIComponent(updatedAt)}` : ''}`,
  uploadSystemLogo: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return requestForm<CompanyProfile>('/api/company/system-logo', form);
  },
  deleteSystemLogo: () =>
    request<CompanyProfile>('/api/company/system-logo', { method: 'DELETE' }),
  systemLogoUrl: (updatedAt?: string | null) =>
    `/api/company/system-logo${updatedAt ? `?v=${encodeURIComponent(updatedAt)}` : ''}`,
  /** Mark por defecto del motor cuando la instancia no subió logo de sistema. */
  engineLogoUrl: () => '/brand/mon-red-engine.png',
  getSla: () => request<SlaTargets>('/api/sla'),
  updateSla: (payload: SlaTargets) =>
    request<SlaTargets>('/api/sla', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getServiceSla: () => request<ServiceSlaTargets>('/api/service-sla'),
  updateServiceSla: (payload: ServiceSlaTargets) =>
    request<ServiceSlaTargets>('/api/service-sla', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  listMetricThresholds: () => request<MetricThresholdRow[]>('/api/metric-thresholds'),
  updateMetricThreshold: (
    id: string,
    payload: { warn_value: number; crit_value: number; is_enabled: boolean }
  ) =>
    request<MetricThresholdRow>(`/api/metric-thresholds/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Service records & evidence
  listServiceRecords: (params?: {
    device_id?: string;
    status?: string;
    service_type?: string;
    category?: string;
    priority?: string;
    assigned_to?: string;
    department?: string;
    from?: string;
    to?: string;
    agenda?: string;
    search?: string;
    mine?: boolean;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.device_id) qs.set('device_id', params.device_id);
    if (params?.status) qs.set('status', params.status);
    if (params?.service_type) qs.set('service_type', params.service_type);
    if (params?.category) qs.set('category', params.category);
    if (params?.priority) qs.set('priority', params.priority);
    if (params?.assigned_to) qs.set('assigned_to', params.assigned_to);
    if (params?.department) qs.set('department', params.department);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.agenda) qs.set('agenda', params.agenda);
    if (params?.search) qs.set('search', params.search);
    if (params?.mine) qs.set('mine', 'true');
    if (params?.limit) qs.set('limit', String(params.limit));
    const s = qs.toString();
    return request<ServiceRecordDto[]>(`/api/service-records${s ? `?${s}` : ''}`);
  },
  getServiceRecord: (id: string) =>
    request<ServiceRecordDetail>(`/api/service-records/${id}`),
  createServiceRecord: (payload: {
    device_id?: string | null;
    title: string;
    description?: string;
    service_type?: string;
    status?: string;
    category?: string;
    priority?: string;
    department?: string;
    location_text?: string;
    requester_name?: string;
    assigned_to_user_id?: string | null;
    performed_at?: string;
    scheduled_at?: string;
    performed_by_name?: string;
  }) =>
    request<ServiceRecordDto>('/api/service-records', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateServiceRecord: (
    id: string,
    payload: {
      device_id?: string | null;
      title?: string;
      description?: string;
      service_type?: string;
      status?: string;
      category?: string;
      priority?: string;
      department?: string;
      location_text?: string;
      requester_name?: string;
      assigned_to_user_id?: string | null;
      clear_assignee?: boolean;
      clear_device?: boolean;
      performed_at?: string;
      scheduled_at?: string | null;
      performed_by_name?: string;
    }
  ) =>
    request<ServiceRecordDto>(`/api/service-records/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteServiceRecord: (id: string) =>
    request<{ ok: boolean }>(`/api/service-records/${id}`, { method: 'DELETE' }),
  listServiceComments: (id: string) =>
    request<ServiceCommentDto[]>(`/api/service-records/${id}/comments`),
  createServiceComment: (id: string, body: string) =>
    request<ServiceCommentDto>(`/api/service-records/${id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),
  uploadServiceMedia: (
    serviceId: string,
    file: File,
    opts?: { kind?: string; caption?: string }
  ) => {
    const form = new FormData();
    form.append('file', file);
    if (opts?.kind) form.append('kind', opts.kind);
    if (opts?.caption) form.append('caption', opts.caption);
    return requestForm<ServiceMediaDto>(`/api/service-records/${serviceId}/media`, form);
  },
  deleteServiceMedia: (id: string) =>
    request<{ ok: boolean }>(`/api/media/${id}`, { method: 'DELETE' }),
  mediaUrl: (id: string) => `/api/media/${id}`,
  mediaThumbUrl: (id: string) => `/api/media/${id}/thumb`,
};

export function useRealtimeEvents(
  enabled: boolean,
  onEvent: (event: RealtimeEvent) => void
) {
  const [connected, setConnected] = useState(false);
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return;
    }

    const es = new EventSource('/api/events', { withCredentials: true });
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data) as RealtimeEvent;
        callbackRef.current(parsed);
      } catch {
        // ignore heartbeat
      }
    };

    return () => {
      es.close();
      setConnected(false);
    };
  }, [enabled]);

  return connected;
}
