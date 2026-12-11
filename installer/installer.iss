; Bộ cài Max Proxy (Inno Setup 6). Build: build-setup.ps1 (GitHub Actions: .github/workflows/build.yml).
;  - Cài cho người dùng hiện tại, không cần quyền admin: %LOCALAPPDATA%\Programs\Max Proxy
;  - Biểu tượng trên Desktop + Start Menu; gỡ được trong Cài đặt Windows › Ứng dụng.
;  - App tự cập nhật: tải bộ cài này rồi chạy /VERYSILENT /DIR=<thư mục đang cài>, xong tự mở lại app.
#ifndef AppVersion
  #error AppVersion is required
#endif
#define Exe "Max Proxy.exe"

[Setup]
AppId={{59E39C87-EF9E-466C-AC40-CEE31D7843DC}
AppName=Max Proxy
AppVersion={#AppVersion}
AppVerName=Max Proxy {#AppVersion}
AppPublisher=Mr. Huynh
AppPublisherURL=https://mrhuynh.net
AppSupportURL=https://github.com/alltoolsmax/Max-Proxy
DefaultDirName={autopf}\Max Proxy
DefaultGroupName=Max Proxy
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist
OutputBaseFilename=Max-Proxy-Setup
SetupIconFile=..\dist\icon.ico
UninstallDisplayIcon={app}\{#Exe}
UninstallDisplayName=Max Proxy
VersionInfoVersion={#AppVersion}
VersionInfoProductName=Max Proxy
VersionInfoProductVersion={#AppVersion}
VersionInfoDescription=Max Proxy Setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=force
RestartApplications=no

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"

[Files]
Source: "..\dist\{#Exe}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Max Proxy"; Filename: "{app}\{#Exe}"; WorkingDir: "{app}"
Name: "{autodesktop}\Max Proxy"; Filename: "{app}\{#Exe}"; WorkingDir: "{app}"

[Run]
Filename: "{app}\{#Exe}"; Description: "Mở Max Proxy"; Flags: nowait postinstall skipifsilent

[Code]
// Đóng Max Proxy đang chạy trước khi gỡ (app giữ file .exe).
procedure CloseApp();
var
  Code: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/IM "Max Proxy.exe" /F', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

function InitializeUninstall(): Boolean;
begin
  CloseApp();
  Result := True;
end;

// Gỡ xong: hỏi có xoá luôn hồ sơ Chrome và danh sách proxy (thư mục data) không.
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Data: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    Data := ExpandConstant('{app}\data');
    if DirExists(Data) then
    begin
      if UninstallSilent() then Exit;
      if MsgBox('Xoá luôn các hồ sơ Chrome và danh sách proxy đã lưu?' + #13#10#13#10 +
                'Chọn No để giữ lại (cài lại Max Proxy sẽ dùng tiếp được).', mbConfirmation, MB_YESNO) = IDYES then
        DelTree(ExpandConstant('{app}'), True, True, True);
    end;
  end;
end;
