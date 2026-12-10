//! Catálogo de permisos y cálculo de permisos efectivos.

use crate::error::AppResult;
use serde::Serialize;
use sqlx::SqlitePool;
use std::collections::BTreeSet;

#[derive(Debug, Clone, Serialize)]
pub struct PermissionDef {
    pub key: &'static str,
    pub group: &'static str,
    pub label: &'static str,
}

pub const CATALOG: &[PermissionDef] = &[
    PermissionDef { key: "app.staff", group: "Acceso", label: "Entrar al panel" },
    PermissionDef { key: "portal.use", group: "Acceso", label: "Usar el portal de reportes" },
    PermissionDef { key: "overview.view", group: "Red", label: "Ver inicio" },
    PermissionDef { key: "noc.view", group: "Red", label: "Ver NOC" },
    PermissionDef { key: "devices.view", group: "Red", label: "Ver equipos" },
    PermissionDef { key: "devices.operate", group: "Red", label: "Operar equipos" },
    PermissionDef { key: "devices.remote", group: "Red", label: "Acceso remoto" },
    PermissionDef { key: "topology.view", group: "Red", label: "Ver topología" },
    PermissionDef { key: "scanner.view", group: "Red", label: "Ver auditoría de red" },
    PermissionDef { key: "scanner.operate", group: "Red", label: "Ejecutar escaneos" },
    PermissionDef { key: "incidents.view", group: "Incidentes", label: "Ver incidentes" },
    PermissionDef { key: "incidents.operate", group: "Incidentes", label: "Atender incidentes" },
    PermissionDef { key: "incidents.manage", group: "Incidentes", label: "Configurar alertas y runbooks" },
    PermissionDef { key: "notifications.view", group: "Incidentes", label: "Ver notificaciones" },
    PermissionDef { key: "notifications.operate", group: "Incidentes", label: "Gestionar notificaciones" },
    PermissionDef { key: "handoff.view", group: "Operación", label: "Ver turno" },
    PermissionDef { key: "handoff.operate", group: "Operación", label: "Gestionar turno" },
    PermissionDef { key: "syslog.view", group: "Operación", label: "Ver syslog" },
    PermissionDef { key: "syslog.manage", group: "Operación", label: "Configurar reglas de syslog" },
    PermissionDef { key: "tickets.view", group: "Tickets", label: "Ver todos los tickets" },
    PermissionDef { key: "tickets.view_own", group: "Tickets", label: "Ver tickets propios" },
    PermissionDef { key: "tickets.create", group: "Tickets", label: "Crear tickets" },
    PermissionDef { key: "tickets.operate", group: "Tickets", label: "Atender tickets" },
    PermissionDef { key: "knowledge.view", group: "Conocimiento", label: "Ver base de conocimiento" },
    PermissionDef { key: "knowledge.operate", group: "Conocimiento", label: "Editar artículos" },
    PermissionDef { key: "knowledge.manage", group: "Conocimiento", label: "Eliminar artículos" },
    PermissionDef { key: "audit.view", group: "Sistema", label: "Ver auditoría" },
    PermissionDef { key: "settings.view", group: "Sistema", label: "Ver configuración" },
    PermissionDef { key: "settings.manage", group: "Sistema", label: "Cambiar configuración" },
    PermissionDef { key: "users.manage", group: "Sistema", label: "Gestionar usuarios" },
    PermissionDef { key: "roles.manage", group: "Sistema", label: "Gestionar roles y permisos" },
];

pub fn is_known(permission: &str) -> bool {
    CATALOG.iter().any(|item| item.key == permission)
}

pub async fn effective_permissions(
    pool: &SqlitePool,
    user_id: &str,
    role: &str,
) -> AppResult<Vec<String>> {
    let rows: Vec<String> =
        sqlx::query_scalar("SELECT permission FROM role_permissions WHERE role_key = ?")
            .bind(role)
            .fetch_all(pool)
            .await
            .unwrap_or_default();
    let mut set: BTreeSet<String> = rows.into_iter().collect();

    let overrides: Vec<(String, String)> = sqlx::query_as(
        "SELECT permission, effect FROM user_permission_overrides WHERE user_id = ?",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    for (permission, effect) in &overrides {
        if effect == "grant" {
            set.insert(permission.clone());
        }
    }
    for (permission, effect) in &overrides {
        if effect == "deny" {
            set.remove(permission);
        }
    }
    Ok(set.into_iter().collect())
}

pub async fn role_permissions(pool: &SqlitePool, role: &str) -> AppResult<Vec<String>> {
    let rows: Vec<String> =
        sqlx::query_scalar("SELECT permission FROM role_permissions WHERE role_key = ? ORDER BY permission")
            .bind(role)
            .fetch_all(pool)
            .await?;
    Ok(rows)
}
