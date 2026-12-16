export type UserRole = string;

export interface AuthUser {
  id: string;
  username: string;
  full_name: string;
  email?: string | null;
  role: UserRole;
  totp_enabled?: boolean;
  permissions?: string[];
}

export function hasPermission(
  user: { permissions?: string[] } | null | undefined,
  key: string
): boolean {
  return !!user?.permissions?.includes(key);
}

export interface RoleDto {
  id: string;
  key: string;
  name: string;
  description: string;
  is_system: boolean;
  user_count: number;
  permissions: string[];
}

export interface PermissionDef {
  key: string;
  group: string;
  label: string;
}

export interface UserPermissionState {
  user_id: string;
  role: string;
  role_permissions: string[];
  overrides: Array<{ permission: string; effect: 'grant' | 'deny' }>;
  effective: string[];
}

export interface IssueSummaryRow {
  key: string;
  label: string;
  total: number;
  active: number;
  critical_active: number;
}

export type LicenseStatus =
  | 'valid'
  | 'grace'
  | 'expired'
  | 'missing'
  | 'invalid'
  | 'clock_skew';

export interface LicensePublicView {
  status: LicenseStatus;
  licensed_to?: string | null;
  customer_id?: string | null;
  edition?: string | null;
  expires_at?: string | null;
  grace_ends_at?: string | null;
  max_users?: number | null;
  users_active?: number | null;
  features: string[];
  license_id_suffix?: string | null;
  message: string;
}

export interface AuthStatusResponse {
  needs_setup: boolean;
  organization_name: string;
  /** Nombre visible del sistema en esta instalación (p. ej. B.U.H.O). Motor: MON-RED. */
  product_name: string;
  has_system_logo?: boolean;
  user: AuthUser | null;
  license?: LicensePublicView;
}

export type DeviceType =
  | 'server'
  | 'workstation'
  | 'router'
  | 'switch'
  | 'firewall'
  | 'ap'
  | 'ups'
  | 'nas'
  | 'pos'
  | 'printer'
  | 'fiscal_printer'
  | 'dvr'
  | 'camera'
  | 'phone_ip'
  | 'other';

export type DeviceStatus =
  | 'online'
  | 'degraded'
  | 'offline'
  | 'unreachable'
  | 'maintenance'
  | 'unknown';

export type Criticality = 'critical' | 'high' | 'warning' | 'normal';
export type CheckMethod = 'icmp_and_tcp' | 'icmp' | 'tcp' | 'http' | 'snmp' | 'agent';

export interface DeviceRemoteAccess {
  teamviewer_id?: string | null;
  anydesk_id?: string | null;
  rustdesk_id?: string | null;
  rdp_enabled: boolean;
  rdp_port: number;
  rdp_username?: string | null;
  ssh_enabled: boolean;
  ssh_port: number;
  ssh_username?: string | null;
  has_teamviewer_password?: boolean;
  has_anydesk_password?: boolean;
  has_rustdesk_password?: boolean;
  /** Solo al guardar: nueva contraseña en claro (nunca se lista). */
  teamviewer_password?: string | null;
  anydesk_password?: string | null;
  rustdesk_password?: string | null;
  clear_teamviewer_password?: boolean;
  clear_anydesk_password?: boolean;
  clear_rustdesk_password?: boolean;
}

export interface DeviceDto {
  id: string;
  asset_tag?: string | null;
  hostname: string;
  display_name: string;
  device_type: DeviceType;
  ip_address: string;
  mac_address?: string | null;
  vendor?: string | null;
  os_info?: string | null;
  department?: string | null;
  location?: string | null;
  site_name?: string | null;
  assigned_user?: string | null;
  criticality: Criticality;
  status: DeviceStatus;
  check_method: CheckMethod;
  tcp_ports: number[];
  expected_ports?: number[] | null;
  check_interval_sec: number;
  /** Segundos entre telemetrías del mon-red-agent (10–600). */
  agent_interval_sec: number;
  fail_threshold: number;
  degraded_latency_ms?: number | null;
  packet_loss_threshold_pct: number;
  consecutive_failures: number;
  flapping_count: number;
  last_seen_at?: string | null;
  last_checked_at?: string | null;
  last_latency_ms?: number | null;
  last_jitter_ms?: number | null;
  last_packet_loss_pct?: number | null;
  last_method_used?: string | null;
  parent_device_id?: string | null;
  tags: string[];
  maintenance_until?: string | null;
  snmp_enabled: boolean;
  snmp_profile_id?: string | null;
  has_agent_token: boolean;
  agent_last_seen_at?: string | null;
  agent_version?: string | null;
  notes?: string | null;
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
  remote_access: DeviceRemoteAccess;
  uptime_24h_pct?: number | null;
}

export interface CheckSample {
  id: number;
  checked_at: string;
  status: 'online' | 'degraded' | 'offline';
  latency_ms?: number | null;
  packet_loss_pct?: number | null;
  jitter_ms?: number | null;
  method_used: string;
  error_detail?: string | null;
}

export interface DailyStatRow {
  stat_date: string;
  checks_total: number;
  checks_ok: number;
  checks_degraded: number;
  checks_offline: number;
  avg_latency_ms?: number | null;
  max_latency_ms?: number | null;
}

export interface DeviceServiceRow {
  id: string;
  device_id: string;
  name: string;
  service_type: 'tcp' | 'http' | 'https' | 'dns' | 'tls' | 'rtsp';
  target: string;
  expected_status?: number | null;
  expected_keyword?: string | null;
  ssl_warn_days: number;
  is_critical: number;
  is_enabled: number;
  status: 'online' | 'degraded' | 'offline' | 'unknown';
  last_latency_ms?: number | null;
  last_error?: string | null;
  ssl_days_remaining?: number | null;
  ssl_expires_at?: string | null;
  ssl_subject?: string | null;
  last_checked_at?: string | null;
}

export interface DeviceMetricRow {
  id: number;
  device_id: string;
  source: 'snmp' | 'agent';
  collected_at: string;
  cpu_pct?: number | null;
  mem_pct?: number | null;
  disk_max_pct?: number | null;
  uptime_sec?: number | null;
  temp_c?: number | null;
  toner_pct?: number | null;
  battery_pct?: number | null;
  power_status?: string | null;
  payload_json?: string | null;
}

export interface DeviceInterfaceRow {
  device_id: string;
  if_index: number;
  name: string;
  descr?: string | null;
  admin_status: string;
  oper_status: string;
  speed_bps?: number | null;
  in_bps?: number | null;
  out_bps?: number | null;
  in_errors: number;
  out_errors: number;
  updated_at: string;
}

export interface DeviceDetailResponse {
  device: DeviceDto;
  recent_checks: CheckSample[];
  daily_stats: DailyStatRow[];
  services: DeviceServiceRow[];
  latest_metric?: DeviceMetricRow | null;
  metrics_history: DeviceMetricRow[];
  interfaces: DeviceInterfaceRow[];
}

export interface FleetOverview {
  total: number;
  online: number;
  degraded: number;
  offline: number;
  unreachable: number;
  maintenance: number;
  unknown: number;
  avg_latency_ms?: number | null;
  open_incidents: number;
  open_findings: number;
  servers_total: number;
  servers_online: number;
  network_total: number;
  network_online: number;
  workstations_total: number;
  workstations_online: number;
}

export interface RemoteLaunchResponse {
  tool: string;
  launch_uri?: string | null;
  download_url?: string | null;
  cli_command?: string | null;
  target_label: string;
}

export interface DiscoveredHost {
  ip_address: string;
  hostname?: string | null;
  mac_address?: string | null;
  vendor?: string | null;
  latency_ms?: number | null;
  open_ports: number[];
  banner?: string | null;
  guessed_type: DeviceType;
  already_registered: boolean;
  registered_device_id?: string | null;
}

export interface ScanResponse {
  cidr: string;
  scanned_hosts: number;
  active_hosts: DiscoveredHost[];
  rogue_count: number;
  changes_detected: number;
  duration_ms: number;
}

export interface ScanScheduleRow {
  id: string;
  name: string;
  cidr: string;
  ports_json: string;
  interval_min: number;
  alert_on_rogue: number;
  alert_on_mac_change: number;
  alert_on_port_drift: number;
  is_enabled: number;
  last_run_at?: string | null;
  created_at: string;
}

export interface ScanSnapshotRow {
  id: string;
  cidr: string;
  scanned_hosts: number;
  active_hosts_count: number;
  rogue_count: number;
  changes_count: number;
  duration_ms: number;
  created_at: string;
}

export interface NetworkFindingRow {
  id: string;
  finding_type: 'rogue_host' | 'mac_change' | 'port_drift' | 'ip_conflict';
  severity: Criticality;
  ip_address: string;
  mac_address?: string | null;
  hostname?: string | null;
  device_id?: string | null;
  summary: string;
  details_json?: string | null;
  status: 'open' | 'acknowledged' | 'resolved' | 'ignored';
  detected_at: string;
  resolved_at?: string | null;
}

export interface SlaTargets {
  critical: number;
  high: number;
  warning: number;
  normal: number;
}

export interface ServiceSlaTargets {
  critical: number;
  high: number;
  medium: number;
  low: number;
}

export interface MetricThresholdRow {
  id: string;
  device_id?: string | null;
  metric_key: string;
  warn_value: number;
  crit_value: number;
  comparison: 'gt' | 'lt';
  is_enabled: number;
}

export interface IncidentDto {
  id: string;
  device_id: string;
  device_name: string;
  device_ip: string;
  device_type: DeviceType;
  incident_type: string;
  severity: Criticality;
  status: 'open' | 'acknowledged' | 'resolved';
  title: string;
  root_incident_id?: string | null;
  suppressed_children_count: number;
  details_json?: string | null;
  escalation_level: number;
  started_at: string;
  acknowledged_at?: string | null;
  acknowledged_by_name?: string | null;
  assigned_to?: string | null;
  assigned_to_name?: string | null;
  assigned_at?: string | null;
  resolved_at?: string | null;
  resolution_note?: string | null;
}

export interface OperatorRow {
  id: string;
  full_name: string;
  role: string;
}

export interface RunbookStep {
  title: string;
  detail: string;
  action?: string;
}

export interface RootCauseHint {
  code: string;
  confidence: number;
  title: string;
  detail: string;
  target_device_id?: string | null;
  suggested_action?: string | null;
}

export interface TimelineEvent {
  at: string;
  kind: string;
  title: string;
  detail?: string | null;
}

export interface RunbookDto {
  id: string;
  name: string;
  incident_type: string;
  device_type: string;
  steps: RunbookStep[];
  is_builtin: boolean;
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface StepCheck {
  step_index: number;
  checked_by_name?: string | null;
  checked_at: string;
}

export interface IncidentContext {
  incident: IncidentDto;
  details: unknown;
  device_status: string;
  checks: CheckSample[];
  services: DeviceServiceRow[];
  syslog: SyslogEventRow[];
  metrics: DeviceMetricRow[];
  unreachable_children: Array<{
    id: string;
    display_name: string;
    ip_address: string;
    status: string;
  }>;
  remote: {
    teamviewer: boolean;
    anydesk: boolean;
    rustdesk: boolean;
    rdp: boolean;
    ssh: boolean;
  };
  sla: {
    target_minutes: number;
    due_at: string;
  };
  runbook?: {
    id: string;
    name: string;
    steps: RunbookStep[];
    checks: StepCheck[];
  } | null;
  root_cause_hints?: RootCauseHint[];
  timeline?: TimelineEvent[];
  auto_checked_steps?: number[];
}

export type DiagnoseTool =
  | 'ping'
  | 'traceroute'
  | 'dns'
  | 'tcp'
  | 'http'
  | 'compare-neighbors';

export interface DiagnoseResult {
  tool: DiagnoseTool;
  target_ip: string;
  exit_code?: number | null;
  output: string;
  duration_ms: number;
  timed_out: boolean;
}

export interface HandoffSummary {
  generated_at: string;
  on_duty: OnDutyOperator[];
  open_incidents: number;
  critical_open: number;
  high_open: number;
  unassigned_open: number;
  sla_at_risk: number;
  notes?: string | null;
}

export interface DeviceTemplate {
  id: string;
  name: string;
  device_type: DeviceType;
  check_method?: CheckMethod;
  tcp_ports?: number[];
  expected_ports?: number[] | null;
  criticality?: Criticality;
  tags?: string[];
  notes?: string | null;
}

export interface SnapshotDiffHostChange {
  ip_address: string;
  field: string;
  before?: string | null;
  after?: string | null;
}

export interface SnapshotDiff {
  snapshot_id: string;
  other_id: string;
  added_ips: string[];
  removed_ips: string[];
  changed: SnapshotDiffHostChange[];
}

export interface SystemHealth {
  ok: boolean;
  server_time_utc: string;
  monitor: {
    cycle_sec: number;
    last_cycle_at?: string | null;
    checks_in_flight?: number;
    stale_agents?: number;
  };
  alerts: {
    queue_pending: number;
    queue_failed: number;
  };
  database: {
    size_bytes: number;
    path?: string;
  };
  backup?: {
    auto_enabled: boolean;
    last_success_at?: string | null;
    last_error?: string | null;
  };
}

export interface PreflightCheck {
  id: string;
  ok: boolean;
  detail: string;
}

export interface PreflightReport {
  ok: boolean;
  checked_at: string;
  app_version: string;
  db_path: string;
  migration_version?: number | null;
  expected_migration_version: number;
  checks: PreflightCheck[];
}

export interface LocalControlStatus {
  ok: boolean;
  version: string;
  port: number;
  autostart: boolean;
  preflight_ok?: boolean | null;
  migration_version?: number | null;
  expected_migration_version: number;
  panel_url: string;
  widget_url: string;
  noc_url: string;
  control_url: string;
  license_status?: string;
  licensed_to?: string | null;
  product_name?: string;
  engine_name?: string;
  has_system_logo?: boolean;
}

export interface AutostartStatus {
  enabled: boolean;
}

export interface DeviceTrends {
  device_id: string;
  days: number;
  uptime_pct?: number | null;
  avg_latency_ms?: number | null;
  daily_stats: DailyStatRow[];
  open_incident_count?: number;
}

export interface AlertChannelRow {
  id: string;
  name: string;
  channel_type: 'telegram' | 'webhook' | 'email' | 'whatsapp';
  config_json: string;
  min_criticality: Criticality;
  escalation_level: number;
  is_enabled: number;
  created_at: string;
  updated_at: string;
}

export interface AlertRuleRow {
  id: string;
  name: string;
  channel_id: string;
  event_types_json: string;
  device_types_json: string;
  departments_json: string;
  min_criticality: Criticality;
  escalation_after_min: number;
  renotify_interval_min: number;
  is_enabled: number;
  created_at: string;
  updated_at: string;
}

export interface AlertPolicyRow {
  id: string;
  code: string;
  name: string;
  description: string;
  relevance_rank: number;
  event_types_json: string;
  device_types_json: string;
  min_severity: Criticality;
  require_device_criticality?: string | null;
  channel_id?: string | null;
  renotify_interval_min: number;
  is_enabled: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface AlertDeliveryRow {
  id: string;
  incident_id?: string | null;
  channel_id: string;
  channel_name: string;
  channel_type: string;
  subject: string;
  status: 'pending' | 'sent' | 'failed';
  attempts: number;
  max_attempts: number;
  next_retry_at: string;
  sent_at?: string | null;
  last_error?: string | null;
  created_at: string;
}

export interface MaintenanceWindowRow {
  id: string;
  name: string;
  device_id?: string | null;
  start_at: string;
  end_at: string;
  recurrence: 'once' | 'daily' | 'weekly';
  weekday?: number | null;
  start_time?: string | null;
  end_time?: string | null;
  is_enabled: number;
  created_by?: string | null;
  created_at: string;
  notify_on_transition?: number;
}

export interface AlertMessageTemplateRow {
  id: string;
  event_type: string;
  category: string;
  subject_template: string;
  body_template: string;
  is_enabled: number;
  updated_at: string;
}

export interface SnmpProfileRow {
  id: string;
  name: string;
  version: 'v2c' | 'v3';
  community?: string | null;
  v3_username?: string | null;
  v3_auth_protocol?: string | null;
  v3_priv_protocol?: string | null;
  port: number;
  timeout_ms: number;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeArticle {
  id: string;
  title: string;
  body: string;
  device_id?: string | null;
  device_type: string;
  vendor: string;
  tags_json: string;
  is_enabled: number;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TotpSetupResponse {
  secret: string;
  otpauth_url: string;
}

export interface DutyShiftRow {
  id: string;
  label: string;
  user_id: string;
  user_name: string;
  start_at: string;
  end_at: string;
  recurrence: string;
  weekday?: number | null;
  start_time?: string | null;
  end_time?: string | null;
  site_scope?: string | null;
  is_enabled: number;
  created_by?: string | null;
  created_at: string;
}

export interface OnDutyOperator {
  user_id: string;
  full_name: string;
  shift_id: string;
  shift_label: string;
  site_scope?: string | null;
}

export interface RemoteCommandJobRow {
  id: string;
  device_id: string;
  requested_by?: string | null;
  requested_by_name: string;
  command_key: string;
  args_json: string;
  reason: string;
  status: string;
  stdout_text?: string | null;
  exit_code?: number | null;
  created_at: string;
  started_at?: string | null;
  completed_at?: string | null;
}

export interface SyslogEventRow {
  id: number;
  received_at: string;
  source_ip: string;
  device_id?: string | null;
  facility: number;
  severity: number;
  severity_label: string;
  hostname?: string | null;
  app_name?: string | null;
  message: string;
}

export interface SyslogRuleRow {
  id: string;
  name: string;
  pattern: string;
  max_severity: number;
  alert_criticality: Criticality;
  is_enabled: number;
  created_at: string;
}

export interface TopologyNode {
  id: string;
  display_name: string;
  ip_address: string;
  device_type: DeviceType;
  status: DeviceStatus;
  criticality: Criticality;
  site_name?: string | null;
  department?: string | null;
  parent_device_id?: string | null;
  last_latency_ms?: number | null;
  last_packet_loss_pct?: number | null;
  open_incidents: number;
  open_incident_id?: string | null;
  is_root_cause?: boolean;
}

export interface TopologyResponse {
  nodes: TopologyNode[];
  edges: Array<{ source: string; target: string; status: DeviceStatus }>;
}

export interface AuditLogEntry {
  id: number;
  actor_user_id?: string | null;
  actor_username: string;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  summary: string;
  metadata_json?: string | null;
  before_json?: string | null;
  after_json?: string | null;
  client_ip?: string | null;
  prev_hash?: string | null;
  entry_hash?: string | null;
  created_at: string;
}

export interface AuditChainVerification {
  valid: boolean;
  total_entries: number;
  verified_chained_entries: number;
  legacy_unchained_entries: number;
  first_broken_id?: number | null;
  message: string;
  verified_at: string;
}

export interface CompanyProfile {
  name: string;
  /** Nombre del sistema en esta instalación (vacío = MON-RED). Ej.: B.U.H.O */
  product_name: string;
  legal_name: string;
  tax_id: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  website: string;
  report_footer: string;
  has_logo: boolean;
  has_system_logo: boolean;
  updated_at?: string | null;
}

export interface AuditSummaryReport {
  organization_name: string;
  company?: CompanyProfile;
  generated_at: string;
  generated_by: string;
  period_days: number;
  totals: {
    total_devices: number;
    online: number;
    degraded: number;
    offline: number;
    unreachable: number;
    maintenance: number;
    unknown: number;
    open_incidents: number;
    open_findings: number;
  };
  sla_metrics: {
    fleet_sla_pct?: number | null;
    mttr_minutes?: number | null;
    incidents_in_period: number;
    resolved_in_period: number;
  };
  devices: Array<{
    id: string;
    asset_tag?: string | null;
    display_name: string;
    hostname: string;
    device_type: DeviceType;
    ip_address: string;
    site_name?: string | null;
    department?: string | null;
    assigned_user?: string | null;
    criticality: Criticality;
    status: DeviceStatus;
    last_latency_ms?: number | null;
    uptime_30d_pct?: number | null;
  }>;
  recent_incidents: Array<{
    id: string;
    device_name: string;
    incident_type: string;
    severity: Criticality;
    status: string;
    title: string;
    started_at: string;
    resolved_at?: string | null;
  }>;
  recent_remote_sessions: AuditLogEntry[];
  security_findings: Array<{
    id: string;
    finding_type: string;
    severity: Criticality;
    ip_address: string;
    mac_address?: string | null;
    hostname?: string | null;
    summary: string;
    status: string;
    detected_at: string;
  }>;
  expiring_certs: Array<{
    service_id: string;
    device_name: string;
    service_name: string;
    target: string;
    ssl_days_remaining?: number | null;
    ssl_expires_at?: string | null;
    ssl_subject?: string | null;
  }>;
}

export interface ScheduledReportRow {
  id: string;
  name: string;
  report_type: 'executive' | 'security' | 'remote';
  channel_id: string;
  frequency: 'daily' | 'weekly';
  weekday?: number | null;
  hour_utc: number;
  last_sent_at?: string | null;
  is_enabled: number;
  created_at: string;
}

export interface SessionRow {
  id: string;
  client_ip?: string | null;
  user_agent?: string | null;
  created_at: string;
  expires_at: string;
}

export interface UserRow {
  id: string;
  username: string;
  full_name: string;
  email?: string | null;
  role: UserRole;
  is_active: number;
  created_at: string;
  last_login_at?: string | null;
}

export interface SystemInfo {
  version: string;
  organization_name: string;
  product_name: string;
  engine_name?: string;
  db_path: string;
  db_size_bytes: number;
  monitoring: {
    max_concurrent_checks: number;
    probe_timeout_ms: number;
    degraded_latency_ms: number;
    ping_count?: number;
    snmp_interval_sec?: number;
    raw_retention_days: number;
  };
  scanner: {
    default_subnets: string[];
    max_concurrent_hosts: number;
  };
  syslog?: {
    enabled: boolean;
    udp_port: number;
    retention_days: number;
  };
  backup?: {
    auto_enabled: boolean;
    directory: string;
    interval_hours: number;
    keep_count: number;
  };
  server_time_utc: string;
}

export type RealtimeEvent =
  | {
      type: 'device_check';
      payload: {
        device_id: string;
        status: DeviceStatus;
        latency_ms?: number | null;
        packet_loss_pct?: number | null;
        jitter_ms?: number | null;
        method_used: string;
        checked_at: string;
      };
    }
  | {
      type: 'incident_created';
      payload: {
        incident_id: string;
        device_id: string;
        device_name: string;
        incident_type: string;
        severity: Criticality;
        title: string;
        started_at: string;
      };
    }
  | {
      type: 'incident_updated';
      payload: {
        incident_id: string;
        device_id: string;
        status: string;
      };
    }
  | {
      type: 'inventory_updated';
      payload: {
        action: string;
        device_id: string;
      };
    }
  | {
      type: 'finding_created';
      payload: {
        finding_id: string;
        finding_type: string;
        severity: Criticality;
        ip_address: string;
        summary: string;
      };
    }
  | {
      type: 'syslog_alert';
      payload: {
        source_ip: string;
        severity: Criticality;
        message: string;
      };
    }
  | {
      type: 'syslog_event';
      payload: SyslogEventRow;
    }
  | {
      type: 'metrics_updated';
      payload: {
        device_id: string;
        source: string;
        cpu_pct?: number | null;
        mem_pct?: number | null;
        disk_max_pct?: number | null;
      };
    }
  | {
      type: 'resync_required';
      payload: Record<string, never>;
    };

export type ServiceType = 'repair' | 'maintenance' | 'inspection' | 'upgrade' | 'other';
export type ServiceStatus = 'scheduled' | 'open' | 'in_progress' | 'closed' | 'cancelled';
export type ServiceMediaKind = 'before' | 'during' | 'after' | 'other';
export type ServiceAgendaFilter = 'due' | 'upcoming' | 'scheduled';
export type ServiceCategory =
  | 'hardware'
  | 'red'
  | 'impresora'
  | 'camara'
  | 'facturacion'
  | 'caja'
  | 'software'
  | 'otro';
export type ServicePriority = 'low' | 'medium' | 'high' | 'critical';

export interface ServiceRecordDto {
  id: string;
  device_id?: string | null;
  device_name: string;
  device_hostname: string;
  title: string;
  description: string;
  service_type: ServiceType;
  status: ServiceStatus;
  category: ServiceCategory;
  priority: ServicePriority;
  department: string;
  location_text: string;
  requester_name: string;
  requester_user_id?: string | null;
  assigned_to_user_id?: string | null;
  assigned_to_name: string;
  performed_at: string;
  scheduled_at?: string | null;
  performed_by_user_id?: string | null;
  performed_by_name: string;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  sla_due_at?: string | null;
  issue_key?: string;
  media_count: number;
  comment_count: number;
}

export interface ServiceCommentDto {
  id: string;
  service_record_id: string;
  author_user_id?: string | null;
  author_name: string;
  body: string;
  created_at: string;
}

export interface ServiceMediaDto {
  id: string;
  service_record_id: string;
  device_id?: string | null;
  kind: ServiceMediaKind;
  caption: string;
  original_filename: string;
  content_type: string;
  storage_path: string;
  thumb_path: string;
  byte_size: number;
  width: number;
  height: number;
  sha256: string;
  uploaded_by?: string | null;
  captured_at?: string | null;
  created_at: string;
}

export interface ServiceRecordDetail extends ServiceRecordDto {
  media: ServiceMediaDto[];
  comments: ServiceCommentDto[];
}

export interface UpsertDevicePayload {
  asset_tag?: string | null;
  hostname: string;
  display_name: string;
  device_type: DeviceType;
  ip_address: string;
  mac_address?: string | null;
  vendor?: string | null;
  os_info?: string | null;
  department?: string | null;
  location?: string | null;
  site_name?: string | null;
  assigned_user?: string | null;
  criticality?: Criticality;
  check_method?: CheckMethod;
  tcp_ports?: number[];
  expected_ports?: number[] | null;
  check_interval_sec?: number;
  agent_interval_sec?: number;
  fail_threshold?: number;
  degraded_latency_ms?: number | null;
  packet_loss_threshold_pct?: number;
  parent_device_id?: string | null;
  tags?: string[];
  maintenance_until?: string | null;
  snmp_enabled?: boolean;
  snmp_profile_id?: string | null;
  notes?: string | null;
  is_enabled?: boolean;
  maintenance_mode?: boolean;
  remote_access?: Partial<DeviceRemoteAccess>;
}
