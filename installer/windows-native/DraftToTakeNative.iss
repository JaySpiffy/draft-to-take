; Draft to Take dockerless Windows installer.
; Build with installer\windows-native\scripts\build-installer.ps1.

#define MyAppName "Draft to Take"
#define MyAppVersion "3.0.0"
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
OutputBaseFilename=DraftToTake-Setup-v{#MyAppVersion}
SetupIconFile=..\..\frontend\assets\images\favicon.ico
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName={#MyAppName}
UninstallDisplayIcon={app}\frontend\assets\images\favicon.ico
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
Name: "models\script"; Description: "AI script writer and emotion model (Qwen)"; Types: full custom
Name: "models\voiceforge"; Description: "OmniVoice Voice Designer (non-commercial model licence)"; Types: full custom
Name: "models\sound"; Description: "Sound design: MOSS effects/ambience and ACE-Step instrumental music"; Types: full custom
Name: "models\transcription"; Description: "Local transcription and speaker segmentation (Whisper Turbo + ECAPA)"; Types: full custom

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"; Flags: unchecked
Name: "setupruntime"; Description: "Prepare or repair runtime and download selected model packs after install"; GroupDescription: "Runtime setup:"
Name: "cleannativeruntime"; Description: "Clean reinstall local runtime first (keeps projects, voices, and downloaded models)"; GroupDescription: "Runtime setup:"; Flags: unchecked

[Files]
Source: "{#SourceRoot}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Draft to Take"; Filename: "{app}\DraftToTake.bat"; WorkingDir: "{app}"; IconFilename: "{app}\frontend\assets\images\favicon.ico"
Name: "{group}\Install Full Studio Models"; Filename: "{app}\DraftToTake-Install-Full-Studio.bat"; WorkingDir: "{app}"
Name: "{group}\Stop Draft to Take"; Filename: "{app}\DraftToTake-Stop.bat"; WorkingDir: "{app}"
Name: "{group}\Diagnostics"; Filename: "{app}\DraftToTake-Diagnostics.bat"; WorkingDir: "{app}"
Name: "{group}\Open Data Folder"; Filename: "{app}\DraftToTake-Open-Data.bat"; WorkingDir: "{app}"
Name: "{autodesktop}\Draft to Take"; Filename: "{app}\DraftToTake.bat"; WorkingDir: "{app}"; IconFilename: "{app}\frontend\assets\images\favicon.ico"; Tasks: desktopicon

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
  DataDirPage: TInputDirWizardPage;
  NativeSetupProgressPage: TOutputProgressWizardPage;
  NativeSetupStep: Integer;
  NativeSetupStepCount: Integer;

function IsExistingDraftToTakeInstall(): Boolean;
begin
  Result := DirExists(ExpandConstant('{localappdata}\DraftToTake\App'));
end;

function GetDefaultSharedDataDir(): String;
var
  EnvFile: String;
  Lines: TArrayOfString;
  I, EqPos: Integer;
  Key, Val, UserProfile: String;
begin
  EnvFile := ExpandConstant('{localappdata}\DraftToTake\App\.env.native');
  if FileExists(EnvFile) and LoadStringsFromFile(EnvFile, Lines) then
  begin
    for I := 0 to GetArrayLength(Lines) - 1 do
    begin
      EqPos := Pos('=', Lines[I]);
      if EqPos > 1 then
      begin
        Key := Trim(Copy(Lines[I], 1, EqPos - 1));
        Val := Trim(Copy(Lines[I], EqPos + 1, MaxInt));
        if (CompareText(Key, 'DRAFT_TO_TAKE_SHARED_DIR') = 0) and (Val <> '') then
        begin
          Result := Val;
          exit;
        end;
      end;
    end;
  end;

  UserProfile := GetEnv('USERPROFILE');
  if UserProfile <> '' then
    Result := AddBackslash(UserProfile) + 'DraftToTake\shared'
  else
    Result := ExpandConstant('{localappdata}\DraftToTake\shared');
end;

procedure WriteSharedDataEnvFile();
var
  EnvFile, SelectedDir, Line, Key: String;
  ExistingLines, UpdatedLines: TArrayOfString;
  I, EqPos, OutCount: Integer;
  Replaced: Boolean;
begin
  SelectedDir := Trim(DataDirPage.Values[0]);
  if SelectedDir = '' then
    SelectedDir := GetDefaultSharedDataDir();

  ForceDirectories(SelectedDir);
  EnvFile := ExpandConstant('{app}\.env.native');
  Replaced := False;
  OutCount := 0;

  if FileExists(EnvFile) and LoadStringsFromFile(EnvFile, ExistingLines) then
  begin
    for I := 0 to GetArrayLength(ExistingLines) - 1 do
    begin
      Line := ExistingLines[I];
      EqPos := Pos('=', Line);
      if EqPos > 1 then
      begin
        Key := Trim(Copy(Line, 1, EqPos - 1));
        if CompareText(Key, 'DRAFT_TO_TAKE_SHARED_DIR') = 0 then
        begin
          Line := 'DRAFT_TO_TAKE_SHARED_DIR=' + SelectedDir;
          Replaced := True;
        end;
      end;
      SetArrayLength(UpdatedLines, OutCount + 1);
      UpdatedLines[OutCount] := Line;
      OutCount := OutCount + 1;
    end;
  end;

  if not Replaced then
  begin
    SetArrayLength(UpdatedLines, OutCount + 1);
    UpdatedLines[OutCount] := 'DRAFT_TO_TAKE_SHARED_DIR=' + SelectedDir;
  end;

  SaveStringsToUTF8File(EnvFile, UpdatedLines, False);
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
  DataDirPage := CreateInputDirPage(
    wpSelectDir,
    'Select Data and Models Folder',
    'Where should Draft to Take store downloaded AI models, voices, and projects?',
    'Full Studio models use 35+ GB of disk space. Choose a folder on a drive with plenty of free space (for example D:\DraftToTake\shared), then click Next.',
    False,
    'DraftToTake\shared'
  );
  DataDirPage.Add('Shared data, voices, projects, and AI models folder:');
  DataDirPage.Values[0] := GetDefaultSharedDataDir();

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
  if WizardIsComponentSelected('models\transcription') then
    NativeSetupStepCount := NativeSetupStepCount + 1;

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

    if WizardIsComponentSelected('models\transcription') then
    begin
      RunNativeSetupStep('Downloading local transcription and speaker models', 'install-model-packs.ps1', '-Packs transcription');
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
  begin
    WriteSharedDataEnvFile();
    PrepareNativeRuntime();
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
  begin
    MsgBox('Draft to Take user data, voices, projects, and downloaded models were preserved in your configured DraftToTake\shared folder.', mbInformation, MB_OK);
  end;
end;
