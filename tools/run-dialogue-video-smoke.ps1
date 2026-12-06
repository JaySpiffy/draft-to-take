param(
    [string]$ApiBase = "http://127.0.0.1:8001/api",
    [string]$ComfyBase = "http://127.0.0.1:8188",
    [string]$PrimarySpeaker = "young_adult_male_moderate_pitch_british_accent_take_01.wav",
    [string]$SecondarySpeaker = "young_adult_female_moderate_pitch_british_accent_take_01.wav"
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

function Write-Stage {
    param([string]$Message)
    Write-Host "[SMOKE] $Message"
}

function Invoke-JsonApi {
    param(
        [ValidateSet("GET", "POST", "PUT", "DELETE")]
        [string]$Method,
        [string]$Path,
        [object]$Body = $null,
        [int]$TimeoutSeconds = 1800
    )

    $parameters = @{
        Method = $Method
        Uri = "$ApiBase$Path"
        TimeoutSec = $TimeoutSeconds
    }
    if ($null -ne $Body) {
        $parameters.ContentType = "application/json"
        $parameters.Body = $Body | ConvertTo-Json -Depth 30 -Compress
    }

    try {
        return Invoke-RestMethod @parameters
    }
    catch {
        $detail = $_.Exception.Message
        if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
            $detail = $_.ErrorDetails.Message
        }
        throw "$Method $Path failed: $detail"
    }
}

function Invoke-GenerationApiWithRetry {
    param(
        [string]$Path,
        [object]$Body,
        [int]$TimeoutSeconds = 1800,
        [int]$Attempts = 3
    )

    for ($attempt = 1; $attempt -le $Attempts; $attempt++) {
        try {
            return Invoke-JsonApi -Method POST -Path $Path -Body $Body -TimeoutSeconds $TimeoutSeconds
        }
        catch {
            if ($attempt -ge $Attempts) {
                throw
            }
            Write-Warning "Generation request attempt $attempt failed. Waiting before a clean retry: $($_.Exception.Message)"
            Start-Sleep -Seconds (5 * $attempt)
        }
    }
}

function Add-TimelineTrack {
    param(
        [string]$ProjectId,
        [string]$Name,
        [string]$Type,
        [string]$SpeakerFilename = ""
    )

    $response = Invoke-JsonApi -Method POST -Path "/timeline/$ProjectId/tracks" -Body @{
        track_name = $Name
        track_type = $Type
        speaker_filename = if ($SpeakerFilename) { $SpeakerFilename } else { $null }
    }
    if (-not $response.track.track_id) {
        throw "Track creation did not return a track id for $Name."
    }
    return [string]$response.track.track_id
}

function Add-DialogueSegment {
    param(
        [string]$ProjectId,
        [string]$TrackId,
        [string]$Text,
        [double]$StartTime,
        [int]$Seed
    )

    $created = Invoke-JsonApi -Method POST -Path "/timeline/$ProjectId/tracks/$TrackId/segments" -Body @{
        track_id = $TrackId
        text = $Text
        segment_type = "dialogue"
        start_time = $StartTime
        duration = 5.0
        emotion_control_method = "from_speaker"
        emotion_weight = 1.0
        emotion_vectors = @()
        emotion_text = ""
        use_random_sampling = $false
        max_text_tokens_per_segment = 140
        do_sample = $false
        top_p = 0.8
        top_k = 30
        temperature = 0.8
        length_penalty = 0.0
        num_beams = 3
        repetition_penalty = 10.0
        max_mel_tokens = 900
    }
    $segmentId = [string]$created.segment.segment_id
    if (-not $segmentId) {
        throw "Dialogue segment creation did not return a segment id."
    }

    $generated = Invoke-JsonApi -Method POST -Path "/timeline/$ProjectId/tracks/$TrackId/segments/$segmentId/generate" -Body @{
        seed = $Seed
    }
    if (-not $generated.segment.audio_filename) {
        throw "Dialogue generation did not return an audio filename for segment $segmentId."
    }
    return $generated.segment
}

function Add-VisualSegment {
    param(
        [string]$ProjectId,
        [string]$TrackId,
        [string]$Prompt,
        [string]$Filename,
        [string]$MediaType,
        [string]$Motion,
        [double]$StartTime,
        [double]$Duration,
        [object]$Provenance
    )

    $response = Invoke-JsonApi -Method POST -Path "/timeline/$ProjectId/tracks/$TrackId/segments" -Body @{
        track_id = $TrackId
        text = $Prompt
        segment_type = "visual"
        start_time = $StartTime
        duration = $Duration
        visual_filename = $Filename
        visual_media_type = $MediaType
        visual_motion = $Motion
        visual_fit = "cover"
        visual_fade_seconds = 0.45
        visual_provenance = $Provenance
    }
    if (-not $response.segment.segment_id) {
        throw "Visual segment creation did not return a segment id for $Filename."
    }
    return $response.segment
}

$runStamp = Get-Date -Format "yyyyMMdd-HHmmss"
$projectName = "Dialogue Video Production Smoke $runStamp"
$outputName = "dialogue-video-production-smoke-$runStamp.mp4"
$projectId = ""

$dialogue = @(
    @{ track = "primary"; text = "The last weather station on Greyhaven Point had been silent for twenty years." },
    @{ track = "secondary"; text = "Then, at eleven forty seven, its lamp began to pulse beneath the storm." },
    @{ track = "primary"; text = "Mara leaned toward the receiver. That is not static, she whispered. It is counting." },
    @{ track = "secondary"; text = "Three slow beats crossed the dark room, followed by a voice that knew her name." },
    @{ track = "primary"; text = "Outside, the sea struck the cliffs hard enough to shake dust from the ceiling." },
    @{ track = "secondary"; text = "Do not answer it, Jonas said, as the dead transmitter clicked open by itself." },
    @{ track = "primary"; text = "Mara held the switch down. Greyhaven Station, she said. We are listening." },
    @{ track = "secondary"; text = "Beyond the glass, every warning light turned green, one after another, toward the shore." }
)

$shotPrompts = @(
    "Cinematic wide shot of an abandoned British coastal weather station on black cliffs during a night storm, rain crossing the frame, a single amber window, realistic film still, restrained teal and amber colour, coherent architecture, no text, no collage, 16:9",
    "Low coastal tracking view approaching the abandoned British weather station across wet black rocks, storm sea at frame left, mast ahead, realistic cinematic film still, restrained teal and amber colour, coherent architecture, no text, no collage, 16:9",
    "Interior of an old coastal radio control room at night, two operators shown only as subtle silhouettes facing an analogue receiver, green instrument lamps waking one by one, rain on windows, realistic cinematic film still, no text, no collage, 16:9",
    "Close cinematic view of a weathered radio transmitter console, brass switches, analogue meter and one pulsing red lamp, moody practical lighting, realistic detail, shallow depth of field, no readable text, no collage, 16:9",
    "Tight cinematic profile of a radio operator listening through headphones in a dark coastal control room, face mostly in shadow, rain reflected on glass, restrained fear, realistic film still, no text, no collage, 16:9",
    "Wide interior of the radio room as a storm wave strikes the cliff outside, dust falling through amber practical light, two stable human silhouettes beside the transmitter, realistic cinematic film still, no text, no collage, 16:9",
    "Close cinematic view of a gloved hand holding down a weathered brass transmitter switch, green warning lamps illuminating in sequence behind it, realistic macro detail, no readable text, no collage, 16:9",
    "Cinematic dawn over a storm-beaten coast, abandoned radio mast above dark sea cliffs, clouds breaking with pale gold light, realistic film still, quiet ominous atmosphere, no text, no collage, 16:9"
)

try {
    Write-Stage "Checking prepared speakers"
    foreach ($speaker in @($PrimarySpeaker, $SecondarySpeaker)) {
        if (-not (Test-Path -LiteralPath (Join-Path "shared\audio\speakers" $speaker))) {
            throw "Prepared speaker is missing: $speaker"
        }
    }

    Write-Stage "Releasing ComfyUI models before dialogue generation"
    try {
        Invoke-RestMethod -Method POST -Uri "$ComfyBase/free" -ContentType "application/json" -Body '{"unload_models":true,"free_memory":true}' -TimeoutSec 30 | Out-Null
    }
    catch {
        Write-Warning "ComfyUI did not accept the memory-release request; dialogue generation will still be attempted."
    }

    Write-Stage "Creating the timeline project"
    $projectResponse = Invoke-JsonApi -Method POST -Path "/timeline/create" -Body @{
        project_name = $projectName
        description = "Private production smoke for durable dialogue, generated visuals, motion, export, and reload."
    }
    $projectId = [string]$projectResponse.project.project_id
    if (-not $projectId) {
        throw "Timeline creation did not return a project id."
    }

    $primaryTrack = Add-TimelineTrack -ProjectId $projectId -Name "Mara" -Type "dialogue" -SpeakerFilename $PrimarySpeaker
    $secondaryTrack = Add-TimelineTrack -ProjectId $projectId -Name "Jonas" -Type "dialogue" -SpeakerFilename $SecondarySpeaker

    $cursor = 0.0
    $generatedDialogue = @()
    for ($index = 0; $index -lt $dialogue.Count; $index++) {
        $line = $dialogue[$index]
        $trackId = if ($line.track -eq "primary") { $primaryTrack } else { $secondaryTrack }
        Write-Stage "Generating dialogue line $($index + 1) of $($dialogue.Count)"
        $segment = Add-DialogueSegment -ProjectId $projectId -TrackId $trackId -Text $line.text -StartTime $cursor -Seed (7100 + $index)
        $duration = [double]$segment.duration
        $generatedDialogue += [pscustomobject]@{
            segment_id = [string]$segment.segment_id
            audio_filename = [string]$segment.audio_filename
            start_time = [math]::Round($cursor, 3)
            duration = [math]::Round($duration, 3)
        }
        $cursor += $duration + 0.4
    }
    $totalDuration = [math]::Round($cursor - 0.4, 3)
    if ($totalDuration -lt 30.0 -or $totalDuration -gt 40.0) {
        throw "Expected 30 to 40 seconds of dialogue for eight five-second quality shots, generated $totalDuration seconds."
    }

    Write-Stage "Releasing the TTS runtime before visual generation"
    Invoke-JsonApi -Method POST -Path "/runtime/tts/unload" -Body @{} -TimeoutSeconds 120 | Out-Null

    $generatedImages = @()
    for ($index = 0; $index -lt $shotPrompts.Count; $index++) {
        Write-Stage "Generating widescreen image $($index + 1) of $($shotPrompts.Count)"
        $response = Invoke-GenerationApiWithRetry -Path "/visuals/generate" -Body @{
            selection = @{
                provider_id = "comfyui-image-generation"
                base_url = $ComfyBase
                model = "z-image-turbo"
            }
            prompt = $shotPrompts[$index]
            width = 1344
            height = 768
            steps = 8
            seed = 92000 + $index
        } -TimeoutSeconds 1800
        if (-not $response.details.filename) {
            throw "Image generation $($index + 1) did not return a filename."
        }
        $generatedImages += $response.details
    }

    Write-Stage "Releasing the still-image model before Wan video generation"
    try {
        Invoke-RestMethod -Method POST -Uri "$ComfyBase/free" -ContentType "application/json" -Body '{"unload_models":true,"free_memory":true}' -TimeoutSec 30 | Out-Null
    }
    catch {
        Write-Warning "ComfyUI did not confirm the still-image model release; video generation will still be attempted."
    }

    $motionPrompts = @(
        "One smooth cinematic push toward the weather station. Rain crosses the lens, waves break independently against the cliffs, and the amber window glows steadily. Preserve the building, mast, coastline, horizon, and realistic scale. Continuous natural motion, no cuts.",
        "One low controlled tracking move toward the station across wet rocks. Sea spray drifts sideways and distant waves move naturally. Preserve mast and station geometry. Continuous motion, no cuts.",
        "One subtle camera drift through the radio room. Rain streams down the windows and green instrument lamps wake one by one while both silhouettes remain anatomically stable. Continuous motion, no cuts.",
        "One slow macro push toward the transmitter. The analogue needle trembles and the red lamp pulses with restrained intensity while brass switches remain fixed. Continuous motion, no cuts.",
        "One gentle profile move toward the listening operator. Reflected rain slides across the glass, the operator breathes subtly, and the fearful gaze stays consistent. Continuous motion, no cuts.",
        "One restrained wide camera move as the room shudders from a wave impact. Dust falls through the light and both silhouettes react subtly without changing identity. Continuous motion, no cuts.",
        "One precise close push toward the gloved hand. The held switch stays down while green warning lamps illuminate in sequence behind it. Preserve hand anatomy and console geometry. Continuous motion, no cuts.",
        "One slow pull back from the radio mast at dawn. Dark clouds travel across the sky, pale gold light grows through the break, and the sea remains naturally active. Preserve mast and coastline geometry. Continuous motion, no cuts."
    )
    $motionNegativePrompts = @(
        "people, hands, repeated motion, looping motion, frozen frame, warped building, duplicate mast, text, logos, sudden camera movement, camera jump, hard cut, flicker, jitter",
        "people, hands, repeated motion, looping motion, frozen frame, warped building, duplicate mast, text, logos, sudden camera movement, camera jump, hard cut, flicker, jitter",
        "extra people, duplicate people, changing identity, changing clothing, warped anatomy, repeated motion, looping motion, frozen frame, text, logos, sudden camera movement, hard cut, flicker, jitter",
        "people, person, hand, hands, fingers, interaction, touching controls, repeated motion, looping motion, frozen frame, warped console, unreadable text, logos, sudden camera movement, hard cut, flicker, jitter",
        "extra people, duplicate person, changing identity, changing headphones, warped face, warped hands, repeated motion, looping motion, frozen frame, text, logos, hard cut, flicker, jitter",
        "extra people, duplicate people, changing identity, warped anatomy, repeated motion, looping motion, frozen frame, warped room, text, logos, hard cut, flicker, jitter",
        "extra hands, extra fingers, fused fingers, changing glove, warped console, repeated motion, looping motion, frozen frame, text, logos, hard cut, flicker, jitter",
        "people, hands, repeated motion, looping motion, frozen frame, warped coastline, duplicate mast, text, logos, sudden camera movement, camera jump, hard cut, flicker, jitter"
    )
    $generatedVideos = @()
    for ($index = 0; $index -lt $motionPrompts.Count; $index++) {
        Write-Stage "Animating shot $($index + 1) of $($motionPrompts.Count)"
        $response = Invoke-GenerationApiWithRetry -Path "/visuals/video/generate" -Body @{
            selection = @{
                provider_id = "comfyui-video-generation"
                base_url = $ComfyBase
                model = "wan2.2-ti2v-5b"
            }
            source_kind = "generated"
            source_filename = [string]$generatedImages[$index].filename
            prompt = $motionPrompts[$index]
            negative_prompt = $motionNegativePrompts[$index]
            width = 1280
            height = 704
            duration = 5.0
            steps = 20
            seed = 93000 + $index
        } -TimeoutSeconds 1800
        if (-not $response.details.filename) {
            throw "Video generation $($index + 1) did not return a filename."
        }
        $generatedVideos += $response.details
    }

    Write-Stage "Building the visual timeline"
    $visualTrack = Add-TimelineTrack -ProjectId $projectId -Name "Generated Storyboard" -Type "visual"
    $shotDuration = $totalDuration / $shotPrompts.Count
    $visualSegments = @()
    for ($index = 0; $index -lt $shotPrompts.Count; $index++) {
        $start = $index * $shotDuration
        $duration = if ($index -eq $shotPrompts.Count - 1) { $totalDuration - $start } else { $shotDuration }
        $asset = $generatedVideos[$index]
        $mediaType = "video"
        $motion = "static"
        $visualSegments += Add-VisualSegment `
            -ProjectId $projectId `
            -TrackId $visualTrack `
            -Prompt $shotPrompts[$index] `
            -Filename ([string]$asset.filename) `
            -MediaType $mediaType `
            -Motion $motion `
            -StartTime $start `
            -Duration $duration `
            -Provenance $asset.generation_provenance
    }

    Write-Stage "Exporting the authoritative dialogue and visuals"
    $export = Invoke-JsonApi -Method POST -Path "/timeline/$projectId/video-export" -Body @{
        output_filename = $outputName
        width = 1280
        height = 720
        fps = 30
        background_color = "#0b1020"
    } -TimeoutSeconds 3600

    Write-Stage "Reloading the saved project"
    $reloaded = Invoke-JsonApi -Method GET -Path "/timeline/$projectId" -TimeoutSeconds 120
    $reloadedTracks = @($reloaded.project.tracks)
    $reloadedSegments = @($reloadedTracks | ForEach-Object { @($_.segments) })
    if ($reloadedTracks.Count -ne 3 -or $reloadedSegments.Count -ne 16) {
        throw "Reloaded project did not preserve the expected 3 tracks and 16 segments."
    }

    $containerOutput = "/app/shared/audio/outputs/$outputName"
    $probeRaw = docker exec draft-to-take-backend ffprobe -v error -show_entries "stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels:format=duration,size" -of json $containerOutput
    if ($LASTEXITCODE -ne 0) {
        throw "FFprobe could not inspect $outputName."
    }
    $probe = $probeRaw | ConvertFrom-Json
    $videoStream = @($probe.streams | Where-Object { $_.codec_type -eq "video" } | Select-Object -First 1)
    $audioStream = @($probe.streams | Where-Object { $_.codec_type -eq "audio" } | Select-Object -First 1)
    if (-not $videoStream -or $videoStream[0].codec_name -ne "h264") {
        throw "Expected an H.264 video stream."
    }
    if (-not $audioStream -or $audioStream[0].codec_name -ne "aac") {
        throw "Expected an AAC audio stream."
    }

    $firstHash = docker exec draft-to-take-backend ffmpeg -v error -ss 0.5 -i $containerOutput -frames:v 1 -f md5 -
    $lastSample = [math]::Max(0.5, $totalDuration - 0.5)
    $lastHash = docker exec draft-to-take-backend ffmpeg -v error -ss $lastSample -i $containerOutput -frames:v 1 -f md5 -
    if (-not $firstHash -or -not $lastHash -or $firstHash -eq $lastHash) {
        throw "Exported video frame checks did not prove changing visual content."
    }

    $summary = [ordered]@{
        success = $true
        project_id = $projectId
        project_name = $projectName
        output_filename = $outputName
        output_path = [string]$export.output_path
        duration = [double]$probe.format.duration
        file_size = [int64]$probe.format.size
        dialogue_segments = $generatedDialogue.Count
        visual_segments = $visualSegments.Count
        generated_images = @($generatedImages | ForEach-Object { $_.filename })
        generated_videos = @($generatedVideos | ForEach-Object { $_.filename })
        video_codec = [string]$videoStream[0].codec_name
        video_size = "$($videoStream[0].width)x$($videoStream[0].height)"
        audio_codec = [string]$audioStream[0].codec_name
        first_frame_hash = [string]$firstHash
        last_frame_hash = [string]$lastHash
        reload_tracks = $reloadedTracks.Count
        reload_segments = $reloadedSegments.Count
    }

    $hostOutputDir = Join-Path "shared\audio\outputs" ""
    $summaryPath = Join-Path $hostOutputDir "$([IO.Path]::GetFileNameWithoutExtension($outputName)).smoke.json"
    $summary | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $summaryPath -Encoding UTF8
    Write-Stage "PASSED"
    $summary | ConvertTo-Json -Depth 20
}
catch {
    Write-Error "Dialogue-to-video production smoke failed. Project id: $projectId. $($_.Exception.Message)"
    exit 1
}
