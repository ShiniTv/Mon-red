-- Contraseñas de acceso remoto (TeamViewer / AnyDesk / RustDesk), cifradas en aplicación (AES-GCM).
ALTER TABLE device_remote_access ADD COLUMN teamviewer_password TEXT;
ALTER TABLE device_remote_access ADD COLUMN anydesk_password TEXT;
ALTER TABLE device_remote_access ADD COLUMN rustdesk_password TEXT;
