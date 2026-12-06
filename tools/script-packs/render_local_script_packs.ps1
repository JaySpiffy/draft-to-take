param(
    [string[]]$PackPaths = @(
        "examples/script-packs/local/dark_panel_parody_1min.md",
        "examples/script-packs/local/dark_kitchen_boardroom_evil_pack.md"
    ),
    [string]$ApiBaseUrl = "http://localhost:8001/api",
    [int]$PollSeconds = 3
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Get-TrimmedValue {
    param([string]$Value)
    if ($null -eq $Value) {
        return $null
    }
    $trimmed = $Value.Trim()
    if ($trimmed.Length -ge 2) {
        if (($trimmed.StartsWith("'") -and $trimmed.EndsWith("'")) -or ($trimmed.StartsWith('"') -and $trimmed.EndsWith('"'))) {
            return $trimmed.Substring(1, $trimmed.Length - 2)
        }
    }
    return $trimmed
}

function Get-MarkdownSectionCodeFence {
    param(
        [string]$Content,
        [string]$Heading,
        [string]$FenceType
    )

    $pattern = '(?s)##\s+{0}\b.*?```{1}\s*(.*?)\s*```' -f [regex]::Escape($Heading), [regex]::Escape($FenceType)
    $match = [regex]::Match($Content, $pattern)
    if (-not $match.Success) {
        throw "Could not find '$Heading' block in markdown."
    }
    return $match.Groups[1].Value.Trim()
}

function Get-MarkdownHeadingTitle {
    param([string]$Content)
    $match = [regex]::Match($Content, "(?m)^#\s+(.+?)\s*$")
    if ($match.Success) {
        return $match.Groups[1].Value.Trim()
    }
    return "Untitled Pack"
}

function Parse-LinePlans {
    param([string]$PlanText)

    $plans = @{}
    $blockMatches = [regex]::Matches($PlanText, "(?ms)^\s*-\s+id:\s*(L\d+)\s*$.*?(?=^\s*-\s+id:\s*L\d+\s*$|\z)")
    foreach ($blockMatch in $blockMatches) {
        $block = $blockMatch.Value
        $id = Get-TrimmedValue $blockMatch.Groups[1].Value
        if (-not $id) {
            continue
        }

        $indexMatch = [regex]::Match($id, "^L(\d+)$")
        if (-not $indexMatch.Success) {
            continue
        }
        $lineIndex = [int]$indexMatch.Groups[1].Value - 1

        $emotionTextMatch = [regex]::Match($block, "(?m)^\s+emotion_text:\s*(.+?)\s*$")
        $emotionWeightMatch = [regex]::Match($block, "(?m)^\s+emotion_weight:\s*(.+?)\s*$")

        $plan = @{
            line_index = $lineIndex
            emotion_text = if ($emotionTextMatch.Success) { Get-TrimmedValue $emotionTextMatch.Groups[1].Value } else { $null }
            emotion_weight = if ($emotionWeightMatch.Success) { [double](Get-TrimmedValue $emotionWeightMatch.Groups[1].Value) } else { $null }
        }
        $plans[$lineIndex] = $plan
    }

    return $plans
}

function Parse-ScriptPack {
    param([string]$Path)

    $content = Get-Content -Raw -Path $Path
    $title = Get-MarkdownHeadingTitle -Content $content
    $scriptText = Get-MarkdownSectionCodeFence -Content $content -Heading "Pasteable Script" -FenceType "text"
    $planText = Get-MarkdownSectionCodeFence -Content $content -Heading "Emotion And Timing Plan" -FenceType "yaml"
    $linePlans = Parse-LinePlans -PlanText $planText

    $lines = @()
    $scriptLines = $scriptText -split "`r?`n" | Where-Object { $_.Trim() }
    for ($i = 0; $i -lt $scriptLines.Count; $i++) {
        $scriptLine = $scriptLines[$i].Trim()
        $match = [regex]::Match($scriptLine, "^(?<speaker>[^:]+):\s*(?<text>.+)$")
        if (-not $match.Success) {
            throw "Invalid script line format in '$Path': $scriptLine"
        }

        $line = [ordered]@{
            speaker = (Get-TrimmedValue $match.Groups["speaker"].Value)
            text = (Get-TrimmedValue $match.Groups["text"].Value)
            line_number = $i
        }

        if ($linePlans.ContainsKey($i)) {
            $plan = $linePlans[$i]
            if ($plan.emotion_text) {
                $line["emotion_control_method"] = "from_text"
                $line["emotion_text"] = $plan.emotion_text
            }
            if ($null -ne $plan.emotion_weight) {
                $line["emotion_weight"] = $plan.emotion_weight
            }
        }

        $lines += [pscustomobject]$line
    }

    return [pscustomobject]@{
        path = $Path
        title = $title
        lines = $lines
    }
}

function Get-Slug {
    param([string]$Text)
    $slug = $Text.ToLowerInvariant() -replace "[^a-z0-9]+", "_"
    $slug = $slug.Trim("_")
    if (-not $slug) {
        return "conversation"
    }
    return $slug
}

function Get-SpeakerFilenameMap {
    param([string]$BaseUrl)

    $response = Invoke-RestMethod -Uri "$BaseUrl/speakers" -Method Get
    $map = @{}
    foreach ($speaker in $response.speakers) {
        $map[$speaker.name.ToLowerInvariant()] = $speaker.filename
        $map[$speaker.filename.ToLowerInvariant()] = $speaker.filename
    }
    return $map
}

function Convert-ToConversationPayload {
    param(
        [pscustomobject]$Pack,
        [hashtable]$SpeakerMap
    )

    $scriptLines = @()
    foreach ($line in $Pack.lines) {
        $speakerKey = $line.speaker.ToLowerInvariant()
        if (-not $SpeakerMap.ContainsKey($speakerKey)) {
            throw "Speaker '$($line.speaker)' from '$($Pack.path)' was not found in the local voice library."
        }

        $payloadLine = [ordered]@{
            speaker_filename = $SpeakerMap[$speakerKey]
            text = $line.text
            line_number = $line.line_number
        }

        if ($line.PSObject.Properties.Name -contains "emotion_control_method") {
            $payloadLine["emotion_control_method"] = $line.emotion_control_method
        }
        if ($line.PSObject.Properties.Name -contains "emotion_text") {
            $payloadLine["emotion_text"] = $line.emotion_text
        }
        if ($line.PSObject.Properties.Name -contains "emotion_weight") {
            $payloadLine["emotion_weight"] = $line.emotion_weight
        }

        $scriptLines += $payloadLine
    }

    $sceneProfile = if ($Pack.path -match "evil") { "snappy" } else { "balanced" }
    $sceneGap = if ($Pack.path -match "evil") { 155 } else { 170 }
    $speakerPacing = @()
    if ($SpeakerMap.ContainsKey("asmongold")) {
        $speakerPacing += @{
            speaker_filename = $SpeakerMap["asmongold"]
            delivery_rate = 1.08
        }
    }

    return @{
        script = @{
            title = $Pack.title
            lines = $scriptLines
        }
        versions_per_line = 1
        similarity_threshold = 0.60
        robotic_threshold = 0.70
        auto_regen_attempts = 0
        seed_strategy = "fixed_base_reused_list"
        fixed_base_seed = 1847
        pacing_preset = "natural"
        scene_pacing_profile = $sceneProfile
        scene_gap_ms = $sceneGap
        respect_punctuation_pauses = $true
        speaker_pacing = $speakerPacing
        emotion_control_method = "from_speaker"
        emotion_weight = 1.0
        use_random_sampling = $false
        max_text_tokens_per_segment = 100
        do_sample = $false
        top_p = 0.8
        top_k = 30
        temperature = 0.8
        length_penalty = 0.0
        num_beams = 3
        repetition_penalty = 10.0
        max_mel_tokens = 1500
    }
}

function Wait-ConversationCompletion {
    param(
        [string]$BaseUrl,
        [string]$ConversationId,
        [int]$PollDelaySeconds
    )

    while ($true) {
        $status = Invoke-RestMethod -Uri "$BaseUrl/conversation/status/$ConversationId" -Method Get
        $taskStatus = $status.task.status
        $progress = [double]$status.task.progress_percent
        $step = $status.task.current_step
        Write-Host ("[{0}] {1}% - {2}" -f $ConversationId.Substring(0, 8), [math]::Round($progress, 1), $step)

        if ($taskStatus -eq "completed") {
            return $status.task
        }
        if ($taskStatus -in @("failed", "stopped")) {
            throw ("Conversation {0} ended with status '{1}': {2}" -f $ConversationId, $taskStatus, $status.task.error)
        }

        Start-Sleep -Seconds $PollDelaySeconds
    }
}

function Wait-ConcatenationCompletion {
    param(
        [string]$BaseUrl,
        [string]$ConversationId,
        [int]$PollDelaySeconds
    )

    while ($true) {
        $status = Invoke-RestMethod -Uri "$BaseUrl/conversation/status/$ConversationId" -Method Get
        $result = $status.task.result
        if ($null -ne $result -and $result.concatenation_completed) {
            return $status.task
        }
        if ($null -ne $result -and $result.concatenation_error) {
            throw ("Concatenation failed for {0}: {1}" -f $ConversationId, $result.concatenation_error)
        }
        Start-Sleep -Seconds $PollDelaySeconds
    }
}

$speakerMap = Get-SpeakerFilenameMap -BaseUrl $ApiBaseUrl
$outputDir = Join-Path $PSScriptRoot "generated_audio"
New-Item -Path $outputDir -ItemType Directory -Force | Out-Null

$renderSummary = @()

foreach ($packPath in $PackPaths) {
    Write-Host ""
    Write-Host "=== Rendering $packPath ==="

    $fullPackPath = Join-Path (Get-Location) $packPath
    $pack = Parse-ScriptPack -Path $fullPackPath
    $payload = Convert-ToConversationPayload -Pack $pack -SpeakerMap $speakerMap
    $jsonBody = $payload | ConvertTo-Json -Depth 8

    $generateResponse = Invoke-RestMethod -Uri "$ApiBaseUrl/conversation/generate" -Method Post -ContentType "application/json" -Body $jsonBody
    $conversationId = $generateResponse.conversation_id
    Write-Host "Started conversation $conversationId"

    $completedStatus = Wait-ConversationCompletion -BaseUrl $ApiBaseUrl -ConversationId $conversationId -PollDelaySeconds $PollSeconds

    $lineCount = @($completedStatus.result.lines).Count
    for ($lineIndex = 0; $lineIndex -lt $lineCount; $lineIndex++) {
        Invoke-RestMethod -Uri "$ApiBaseUrl/conversation/results/$conversationId/line/$lineIndex/select-version?version_index=0" -Method Post | Out-Null
    }

    Invoke-RestMethod -Uri "$ApiBaseUrl/conversation/results/$conversationId/concatenate" -Method Post | Out-Null
    Write-Host "Concatenation started for $conversationId"
    $concatStatus = Wait-ConcatenationCompletion -BaseUrl $ApiBaseUrl -ConversationId $conversationId -PollDelaySeconds 2

    $slug = Get-Slug -Text $pack.title
    $wavPath = Join-Path $outputDir ("{0}_{1}.wav" -f $slug, $conversationId.Substring(0, 8))
    $jsonPath = Join-Path $outputDir ("{0}_{1}.json" -f $slug, $conversationId.Substring(0, 8))

    Invoke-WebRequest -Uri "$ApiBaseUrl/conversation/results/$conversationId/download" -OutFile $wavPath
    $concatStatus | ConvertTo-Json -Depth 10 | Set-Content -Path $jsonPath -Encoding UTF8

    $renderSummary += [pscustomobject]@{
        title = $pack.title
        conversation_id = $conversationId
        wav_path = $wavPath
        metadata_path = $jsonPath
        total_lines = $pack.lines.Count
    }

    Write-Host "Saved audio to $wavPath"
}

Write-Host ""
Write-Host "=== Render Summary ==="
$renderSummary | Format-Table -AutoSize
