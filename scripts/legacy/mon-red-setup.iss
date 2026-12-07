; LEGACY — no forma parte del flujo oficial.
; MON-RED se despliega con la carpeta portable dist\ (ver docs\GUIA-INSTALACION.md).
; Este script Inno Setup se conserva solo por si alguien lo necesita a mano:
;   iscc scripts\mon-red-setup.iss
; build-release.ps1 YA NO genera MON-RED-Setup.exe.

#define MyAppName "MON-RED"
#define MyAppVersion "2.0.0"
#define MyAppPublisher "MON-RED"
#define MyAppURL "http://localhost:8440"
#define MyAppExeName "mon-red.exe"

[Setup]
AppId={{A7C3E9F1-2B4D-4E6A-9C1F-8D5E0B7A3F21}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
DefaultDirName={commonappdata}\MON-RED
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
OutputDir=..\dist
OutputBaseFilename=MON-RED-Setup
Compression=lzma
SolidCompression=yes
PrivilegesRequired=admin
ArchitecturesInstallIn64BitMode=x64compatible
SetupLogging=yes
UninstallDisplayIcon={app}\{#MyAppExeName}

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "desktopicon"; Description: "Crear icono en el escritorio"; GroupDescription: "Iconos:"; Flags: unchecked
Name: "firewall"; Description: "Abrir puerto 8440 en el Firewall (LAN)"; GroupDescription: "Red:"; Flags: checkedonce
Name: "autoservice"; Description: "Arrancar MON-RED automaticamente (servicio/tarea)"; GroupDescription: "Inicio:"; Flags: checkedonce

[Files]
Source: "..\dist\mon-red.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\dist\mon-red-agent.exe"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "..\dist\mon-red.toml"; DestDir: "{app}"; Flags: onlyifdoesntexist
Source: "..\config.example.toml"; DestDir: "{app}"; DestName: "mon-red.example.toml"; Flags: ignoreversion
Source: "install-service.ps1"; DestDir: "{app}\scripts"; Flags: ignoreversion

[Dirs]
Name: "{app}\data"
Name: "{app}\data\media"
Name: "{app}\data\backups"

[Icons]
Name: "{group}\MON-RED"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"
Name: "{group}\Abrir panel MON-RED"; Filename: "http://localhost:8440"
Name: "{autodesktop}\MON-RED"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\scripts\install-service.ps1"" -InstallDir ""{app}"" -Port 8440 -OpenFirewall"; StatusMsg: "Configurando firewall..."; Tasks: firewall; Flags: runhidden waituntilterminated
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\scripts\install-service.ps1"" -InstallDir ""{app}"" -Port 8440 -RegisterService"; StatusMsg: "Registrando arranque automatico..."; Tasks: autoservice; Flags: runhidden waituntilterminated
Filename: "http://localhost:8440"; Description: "Abrir panel en el navegador"; Flags: postinstall shellexec skipifsilent
