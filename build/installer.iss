#ifndef MyAppVersion
  #define MyAppVersion "1.0.0"
#endif

#ifndef MySourceDir
  #define MySourceDir "..\release\PersonalChessAnalyzer-win32-x64"
#endif

#ifndef MyOutputDir
  #define MyOutputDir "..\dist-release"
#endif

#ifndef MyOutputBaseFilename
  #define MyOutputBaseFilename "PersonalChessAnalyzer-win32-x64-Setup"
#endif

[Setup]
AppId={{B7D5A3F1-4E2A-4D62-9F8C-71C9D2E40F1A}
AppName=Personal Chess Analyzer
AppVersion={#MyAppVersion}
AppPublisher=Simon Kuhn
AppPublisherURL=https://github.com/simonkuhn-eng/Personal_Chess_Analyzer
AppSupportURL=https://github.com/simonkuhn-eng/Personal_Chess_Analyzer/issues
DefaultDirName={autopf}\Personal Chess Analyzer
DefaultGroupName=Personal Chess Analyzer
AllowNoIcons=yes
LicenseFile=..\LICENSE
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir={#MyOutputDir}
OutputBaseFilename={#MyOutputBaseFilename}
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\PersonalChessAnalyzer.exe
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "german"; MessagesFile: "compiler:Languages\German.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#MySourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Personal Chess Analyzer"; Filename: "{app}\PersonalChessAnalyzer.exe"
Name: "{autodesktop}\Personal Chess Analyzer"; Filename: "{app}\PersonalChessAnalyzer.exe"; Tasks: desktopicon
Name: "{autoprograms}\Personal Chess Analyzer\Uninstall Personal Chess Analyzer"; Filename: "{uninstallexe}"

[Run]
Filename: "{app}\PersonalChessAnalyzer.exe"; Description: "{cm:LaunchProgram,Personal Chess Analyzer}"; Flags: nowait postinstall skipifsilent
