; Draft to Take dockerless Windows installer scaffold.
; Build with installer\windows-native\scripts\build-installer.ps1.

#define MyAppName "Draft to Take"
#define MyAppVersion "3.0.0-beta.20-dev"
#define MyAppPublisher "Draft to Take"
#define SourceRoot "..\..\release\windows-native\staging\app"

[Setup]
AppId={{7F1D73E4-9670-4B27-B5A7-D6CB34BB0709}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\DraftToTake\App
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\..\release\windows-native
OutputBaseFilename=DraftToTake-Native-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName={#MyAppName}
UninstallDisplayIcon={app}\DraftToTake.bat
SetupLogging=yes
AlwaysShowComponentsList=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Types]
Name: "full"; Description: "Full Studio (recommended)"
Name: "core"; Description: "Core dialogue only"
Name: "custom"; Description: "Custom"; Flags: iscustom

[Components]
Name: "core"; Description: "Core dialogue voice engine (required)"; Types: full core custom; Flags: fixed
Name: "models\script"; Description: "AI script writer model (Qwen)"; Types: full custom
Name: "models\voiceforge"; Description: "OmniVoice Voice Designer (non-commercial model licence)"; Types: full custom
Name: "models\sound"; Description: "Sound design: MOSS effects/ambience and ACE-Step instrumental music"; Types: full custom

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"; Flags: unchecked
Name: "setupruntime"; Description: "Prepare or repair runtime and download selected model packs after install"; GroupDescription: "Runtime setup:"
Name: "cleannativeruntime"; Description: "Clean reinstall local runtime first (keeps projects, voices, and downloaded models)"; GroupDescription: "Runtime setup:"; Flags: unchecked

[Files]
Source: "{#SourceRoot}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Draft to Take"; Filename: "{app}\DraftToTake.bat"; WorkingDir: "{app}"
Name: "{group}\Install Full Studio Models"; Filename: "{app}\DraftToTake-Install-Full-Studio.bat"; WorkingDir: "{app}"
Name: "{group}\Stop Draft to Take"; Filename: "{app}\DraftToTake-Stop.bat"; WorkingDir: "{app}"
Name: "{group}\Diagnostics"; Filename: "{app}\DraftToTake-Diagnostics.bat"; WorkingDir: "{app}"
Name: "{group}\Open Data Folder"; Filename: "{app}\DraftToTake-Open-Data.bat"; WorkingDir: "{app}"
Name: "{autodesktop}\Draft to Take"; Filename: "{app}\DraftToTake.bat"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\DraftToTake.bat"; WorkingDir: "{app}"; Description: "Launch Draft to Take"; Flags: postinstall nowait skipifsilent unchecked

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\installer\windows-native\scripts\stop-native.ps1"""; WorkingDir: "{app}"; Flags: runhidden waituntilterminated; RunOnceId: "StopDraftToTakeNativeRuntime"

[InstallDelete]
Type: filesandordirs; Name: "{app}\.runtime"; Tasks: cleannativeruntime

[UninstallDelete]
Type: filesandordirs; Name: "{app}\.runtime"

[Code]
var
  NativeSetupProgressPage: TOutputProgressWizardPage;
  NativeSetupStep: Integer;
  NativeSetupStepCount: Integer;

function IsExistingDraftToTakeInstall(): Boolean;
begin
  Result := DirExists(ExpandConstant('{localappdata}\DraftToTake\App'));
end;

function InitializeSetup(): Boolean;
begin
  Result := True;
  if IsExistingDraftToTakeInstall() then
  begin
    MsgBox(
      'Draft to Take is already installed. This setup will update/reinstall the app files and keep your projects, voices, models, and exports.' + #13#10 + #13#10 +
      'Leave "Prepare or repair runtime" enabled to repair missing Python packages and model packs.' + #13#10 +
      'Use "Clean reinstall local runtime first" only if the local Python/runtime files seem broken.',
      mbInformation,
      MB_OK
    );
  end;
end;

procedure InitializeWizard();
begin
  NativeSetupProgressPage := CreateOutputProgressPage(
    'Preparing Draft to Take',
    'The selected local runtimes and model packs are being prepared.'
  );
end;

procedure RunNativeSetupStep(const StepTitle: String; const ScriptName: String; const ExtraParameters: String);
var
  ResultCode: Integer;
  Parameters: String;
  ScriptPath: String;
begin
  NativeSetupStep := NativeSetupStep + 1;
  NativeSetupProgressPage.SetText(
    StepTitle,
    'Large runtimes and model packs can take several minutes on first install. Existing downloads are reused.'
  );
  NativeSetupProgressPage.SetProgress(NativeSetupStep - 1, NativeSetupStepCount);

  ScriptPath := ExpandConstant('{app}\installer\windows-native\scripts\' + ScriptName);
  Parameters := '-NoProfile -ExecutionPolicy Bypass -File "' + ScriptPath + '"';
  if ExtraParameters <> '' then
    Parameters := Parameters + ' ' + ExtraParameters;

  if (not Exec('powershell.exe', Parameters, ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode)) or
     (ResultCode <> 0) then
  begin
    RaiseException(
      StepTitle + ' failed.' + #13#10 + #13#10 +
      'Your projects, voices, and downloaded models have been kept.' + #13#10 +
      'Run DraftToTake-Diagnostics.bat from the Start Menu for the detailed report.'
    );
  end;

  NativeSetupProgressPage.SetProgress(NativeSetupStep, NativeSetupStepCount);
end;

procedure PrepareNativeRuntime();
begin
  if not WizardIsTaskSelected('setupruntime') then
    exit;

  NativeSetupStep := 0;
  NativeSetupStepCount := 1;
  if WizardIsComponentSelected('models\script') then
    NativeSetupStepCount := NativeSetupStepCount + 2;
  if WizardIsComponentSelected('models\voiceforge') then
    NativeSetupStepCount := NativeSetupStepCount + 2;
  if WizardIsComponentSelected('models\sound') then
    NativeSetupStepCount := NativeSetupStepCount + 2;

  NativeSetupProgressPage.Show;
  try
    RunNativeSetupStep('Preparing the core dialogue engine', 'bootstrap-runtime.ps1', '');

    if WizardIsComponentSelected('models\script') then
    begin
      RunNativeSetupStep('Downloading the script and emotion model', 'install-model-packs.ps1', '-Packs script');
      RunNativeSetupStep('Preparing local script and emotion analysis', 'install-script-llm-runtime.ps1', '');
    end;

    if WizardIsComponentSelected('models\voiceforge') then
    begin
      RunNativeSetupStep('Downloading the Voice Designer model', 'install-model-packs.ps1', '-Packs voice-forge');
      RunNativeSetupStep('Preparing the Voice Designer runtime', 'bootstrap-omnivoice-runtime.ps1', '');
    end;

    if WizardIsComponentSelected('models\sound') then
    begin
      RunNativeSetupStep('Downloading the sound and music models', 'install-model-packs.ps1', '-Packs sound-design');
      RunNativeSetupStep('Preparing isolated MOSS and ACE-Step runtimes', 'bootstrap-sound-runtimes.ps1', '');
    end;

    NativeSetupProgressPage.SetText(
      'Draft to Take is ready',
      'Setup reused existing downloads where possible and preserved your shared data.'
    );
    NativeSetupProgressPage.SetProgress(NativeSetupStepCount, NativeSetupStepCount);
    Sleep(500);
  finally
    NativeSetupProgressPage.Hide;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
    PrepareNativeRuntime();
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
  begin
    MsgBox('Draft to Take user data was preserved in your user profile under DraftToTake\shared.', mbInformation, MB_OK);
  end;
end;
