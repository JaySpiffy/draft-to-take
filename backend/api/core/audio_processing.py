"""
Audio Processing module for standalone FastAPI implementation.
Handles audio manipulation, analysis, and speaker similarity without Gradio dependencies.
"""

import importlib.util
import os
import sys
import torch
import numpy as np
from pathlib import Path
from typing import Optional, Tuple, List, Dict, Any, Generator
import traceback
import warnings

from .app_paths import PRETRAINED_MODELS_DIR, SOURCE_CLIPS_DIR, SPEAKERS_DIR
from .audio_quality_judge import build_quality_judge_report
from ..config import settings
from ..exceptions import AudioRestorationError

# Suppress warnings for cleaner output
warnings.filterwarnings("ignore")

# SpeechBrain availability flag
SPEECHBRAIN_AVAILABLE = False
speaker_similarity_model = None
CAMPLUS_AVAILABLE = False
campplus_similarity_model = None


def _remove_speechbrain_lazy_redirects() -> None:
    """Remove SpeechBrain deprecated lazy redirects that can trip import inspection."""
    for module_name, module in list(sys.modules.items()):
        if module_name.startswith("speechbrain.") and "LazyModule" in repr(module):
            sys.modules.pop(module_name, None)


# Try to import SpeechBrain
try:
    from speechbrain.inference import EncoderClassifier
    from speechbrain.utils.fetching import LocalStrategy
    SPEECHBRAIN_AVAILABLE = True
    print("SpeechBrain successfully imported")
except ImportError:
    LocalStrategy = None
    print("SpeechBrain not available. Speaker similarity analysis will be disabled.")
except Exception as e:
    LocalStrategy = None
    print(f"Error importing SpeechBrain: {e}")
finally:
    _remove_speechbrain_lazy_redirects()

try:
    from huggingface_hub import hf_hub_download
    from indextts.s2mel.modules.campplus.DTDNN import CAMPPlus
    CAMPLUS_AVAILABLE = True
except ImportError:
    print("Warning: CAMPPlus not available. Optional similarity reranking will be disabled.")
except Exception as e:
    print(f"Warning: Could not import CAMPPlus similarity model: {e}")

# Try to import required libraries with fallbacks
try:
    import moviepy.editor as mp
    MOVIEPY_AVAILABLE = True
    # Suppress moviepy warnings
    warnings.filterwarnings("ignore", module="moviepy")
except ImportError:
    MOVIEPY_AVAILABLE = False
    print("Warning: moviepy not available. Video extraction will be disabled.")

try:
    import noisereduce as nr
    NOISEREDUCE_AVAILABLE = True
except ImportError:
    NOISEREDUCE_AVAILABLE = False
    print("Warning: noisereduce not available. Noise reduction will be disabled.")

DEEPFILTERNET_AVAILABLE = importlib.util.find_spec("df") is not None
deepfilter_init_df = None
deepfilter_enhance = None

if not DEEPFILTERNET_AVAILABLE:
    print("Warning: DeepFilterNet not available. Neural noise cleanup will be disabled.")

# Import SpeechBrain for vocal separation
try:
    from speechbrain.inference import SepformerSeparation as separator
    SPEECHBRAIN_SEPARATION_AVAILABLE = True
    print("SpeechBrain separation models available for vocal separation")
except ImportError:
    print("Warning: SpeechBrain not available for vocal separation")
    SPEECHBRAIN_SEPARATION_AVAILABLE = False
    separator = None
except Exception as e:
    print(f"Warning: Could not load SpeechBrain separation: {e}")
    SPEECHBRAIN_SEPARATION_AVAILABLE = False
    separator = None
finally:
    _remove_speechbrain_lazy_redirects()

try:
    from scipy.io import wavfile
    SCIPY_AVAILABLE = True
except ImportError:
    SCIPY_AVAILABLE = False
    print("Warning: scipy not available. Audio processing will be disabled.")

try:
    from pydub import AudioSegment
    PYDUB_AVAILABLE = True
except ImportError:
    PYDUB_AVAILABLE = False
    print("Warning: pydub not available. Audio processing features will be disabled.")
    AudioSegment = None

deepfilter_model = None
deepfilter_state = None


def _load_deepfilter_module() -> bool:
    """Import DeepFilterNet only when neural cleanup is actually requested."""
    global DEEPFILTERNET_AVAILABLE, deepfilter_init_df, deepfilter_enhance

    if not DEEPFILTERNET_AVAILABLE:
        return False
    if deepfilter_init_df is not None and deepfilter_enhance is not None:
        return True

    try:
        from df.enhance import init_df as init_df, enhance as enhance
    except ImportError:
        DEEPFILTERNET_AVAILABLE = False
        return False

    deepfilter_init_df = init_df
    deepfilter_enhance = enhance
    return True

# Constants for speaker similarity
SPEAKER_MODEL_SOURCE = "speechbrain/spkrec-ecapa-voxceleb"
SPEAKER_MODEL_SAVEDIR = str(PRETRAINED_MODELS_DIR / "spkrec-ecapa-voxceleb")
CAMPPLUS_MODEL_SOURCE = "funasr/campplus"
CAMPPLUS_MODEL_FILENAME = "campplus_cn_common.bin"
SIMILARITY_THRESHOLD = 0.60  # Default threshold for auto-regen
AUTO_REGEN_ATTEMPTS = 1     # Number of auto-regeneration attempts
SPEAKER_ANALYSIS_DEVICE = os.getenv("INDTEXTS_SPEAKER_ANALYSIS_DEVICE", "cpu").strip().lower()


def _speechbrain_local_strategy():
    """Avoid privileged symlink creation in native Windows installs."""
    if LocalStrategy is None:
        return None
    if os.name == "nt":
        return LocalStrategy.COPY_SKIP_CACHE
    return LocalStrategy.SYMLINK


def initialize_deepfilter_model(log_level: str = "ERROR") -> bool:
    """
    Lazily initialize DeepFilterNet for optional speech cleanup.

    Returns:
        bool: True when the model is ready for inference.
    """
    global deepfilter_model, deepfilter_state

    if not _load_deepfilter_module() or deepfilter_init_df is None:
        return False

    if deepfilter_model is not None and deepfilter_state is not None:
        return True

    try:
        deepfilter_model, deepfilter_state, _ = deepfilter_init_df(log_level=log_level)
        return True
    except Exception as e:
        print(f"Warning: failed to initialize DeepFilterNet: {e}")
        traceback.print_exc()
        deepfilter_model = None
        deepfilter_state = None
        return False


def apply_deepfilter_noise_reduction(
    audio_data: np.ndarray,
    sample_rate: int,
    *,
    noise_reduction_strength: float = 0.35,
) -> Optional[np.ndarray]:
    """
    Apply DeepFilterNet speech cleanup to mono audio.

    Args:
        audio_data: Audio data as int PCM or float32 samples.
        sample_rate: Source sampling rate.
        noise_reduction_strength: 0..1 user strength control.

    Returns:
        np.ndarray | None: Cleaned float32 waveform in the original sampling rate,
        or None if DeepFilterNet is unavailable or inference fails.
    """
    if not initialize_deepfilter_model():
        return None

    try:
        import torchaudio.functional as AF

        if audio_data.ndim > 1:
            audio_data = np.mean(audio_data, axis=1)

        if np.issubdtype(audio_data.dtype, np.integer):
            scale = max(abs(np.iinfo(audio_data.dtype).min), np.iinfo(audio_data.dtype).max)
            samples = audio_data.astype(np.float32) / float(scale)
        else:
            samples = audio_data.astype(np.float32)
            peak = float(np.max(np.abs(samples))) if samples.size else 0.0
            if peak > 1.5:
                samples = samples / peak

        audio_tensor = torch.from_numpy(samples).unsqueeze(0)
        target_sample_rate = int(deepfilter_state.sr())

        if sample_rate != target_sample_rate:
            audio_tensor = AF.resample(audio_tensor, sample_rate, target_sample_rate)

        attenuation_limit_db = round(6.0 + (18.0 * max(0.0, min(1.0, noise_reduction_strength))), 2)
        enhanced = deepfilter_enhance(
            deepfilter_model,
            deepfilter_state,
            audio_tensor,
            pad=True,
            atten_lim_db=attenuation_limit_db,
        )

        if sample_rate != target_sample_rate:
            enhanced = AF.resample(enhanced, target_sample_rate, sample_rate)

        cleaned = enhanced.squeeze(0).cpu().numpy().astype(np.float32)
        return np.clip(cleaned, -1.0, 1.0)
    except Exception as e:
        print(f"Warning: DeepFilterNet cleanup failed: {e}")
        traceback.print_exc()
        return None

def initialize_speaker_model(device: str = "cpu") -> bool:
    """
    Initialize the SpeechBrain speaker similarity model.
    
    Args:
        device: Device to use ("cuda" or "cpu")
    
    Returns:
        bool: True if successful, False otherwise
    """
    global speaker_similarity_model, SPEECHBRAIN_AVAILABLE
    
    if not SPEECHBRAIN_AVAILABLE:
        return False
        
    try:
        print(f"Loading speaker embedding model ({SPEAKER_MODEL_SOURCE})...")
        Path(SPEAKER_MODEL_SAVEDIR).mkdir(parents=True, exist_ok=True)
        
        requested_device = (device or "cpu").strip().lower()
        device_str = "cuda" if requested_device.startswith("cuda") and torch.cuda.is_available() else "cpu"
        run_opts = {"device": device_str}
        
        load_options = {
            "source": SPEAKER_MODEL_SOURCE,
            "savedir": SPEAKER_MODEL_SAVEDIR,
            "run_opts": run_opts,
        }
        local_strategy = _speechbrain_local_strategy()
        if local_strategy is not None:
            load_options["local_strategy"] = local_strategy

        speaker_similarity_model = EncoderClassifier.from_hparams(
            **load_options
        )
        speaker_similarity_model.eval()
        print("Speaker embedding model loaded successfully.")
        return True
        
    except Exception as e:
        print(f"Error loading SpeechBrain speaker model: {e}")
        traceback.print_exc()
        speaker_similarity_model = None
        SPEECHBRAIN_AVAILABLE = False
        return False


def initialize_campplus_similarity_model(device: str = "cpu") -> bool:
    """
    Initialize the optional CAMPPlus speaker similarity model.

    Args:
        device: Device to use ("cuda", "cuda:1", or "cpu")

    Returns:
        bool: True if successful, False otherwise
    """
    global campplus_similarity_model, CAMPLUS_AVAILABLE

    if not CAMPLUS_AVAILABLE:
        return False

    if campplus_similarity_model is not None:
        return True

    try:
        requested_device = (device or "cpu").strip().lower()
        device_str = requested_device if requested_device.startswith("cuda") and torch.cuda.is_available() else "cpu"
        print(f"Loading CAMPPlus speaker similarity model ({CAMPPLUS_MODEL_SOURCE})...")
        checkpoint_path = hf_hub_download(CAMPPLUS_MODEL_SOURCE, filename=CAMPPLUS_MODEL_FILENAME)
        model = CAMPPlus(feat_dim=80, embedding_size=192)
        model.load_state_dict(torch.load(checkpoint_path, map_location="cpu"))
        campplus_similarity_model = model.to(device_str)
        campplus_similarity_model.eval()
        print("CAMPPlus speaker similarity model loaded successfully.")
        return True
    except Exception as e:
        print(f"Error loading CAMPPlus similarity model: {e}")
        traceback.print_exc()
        campplus_similarity_model = None
        return False


def _normalize_similarity_backend(similarity_backend: Optional[str]) -> str:
    """Normalize speaker similarity backend selection."""
    allowed = {"auto", "speechbrain", "campplus", "fusion"}
    normalized = str(similarity_backend or settings.similarity_backend or "speechbrain").strip().lower()
    return normalized if normalized in allowed else "speechbrain"


def _score_available(value: Optional[float]) -> bool:
    """Return whether a similarity score is usable."""
    return value is not None and value > -1.0

def analyze_speaker_similarity(
    model: Any, 
    reference_audio_path: str, 
    generated_audio_path: str,
    device: str = "cpu"
) -> float:
    """
    Analyze speaker similarity between reference and generated audio.
    
    Args:
        model: SpeechBrain model instance
        reference_audio_path: Path to reference audio file
        generated_audio_path: Path to generated audio file
        device: Device to use for computation
    
    Returns:
        float: Similarity score between 0.0 and 1.0, or -1.0 on error
    """
    if model is None or not SPEECHBRAIN_AVAILABLE:
        return -1.0
        
    try:
        # Check if files exist
        if not Path(reference_audio_path).is_file() or not Path(generated_audio_path).is_file():
            return -1.0
            
        # Load audio files using torchaudio and process them properly
        try:
            import torchaudio
        except ImportError:
            print("Error: torchaudio is required for speaker similarity analysis")
            return -1.0
            
        # Target sampling rate expected by SpeechBrain models
        target_sr = 16000
        
        # Load and prepare reference audio
        ref_sig, ref_sr = torchaudio.load(reference_audio_path)
        if ref_sr != target_sr:
            ref_sig = torchaudio.functional.resample(ref_sig, ref_sr, target_sr)
        if ref_sig.shape[0] > 1:  # Ensure mono
            ref_sig = torch.mean(ref_sig, dim=0, keepdim=True)
        ref_sig = ref_sig.to(device)
        
        # Load and prepare generated audio
        gen_sig, gen_sr = torchaudio.load(generated_audio_path)
        if gen_sr != target_sr:
            gen_sig = torchaudio.functional.resample(gen_sig, gen_sr, target_sr)
        if gen_sig.shape[0] > 1:  # Ensure mono
            gen_sig = torch.mean(gen_sig, dim=0, keepdim=True)
        gen_sig = gen_sig.to(device)
        
        # Compute embeddings using the audio tensors (not file paths)
        with torch.no_grad():
            ref_embedding = model.encode_batch(ref_sig)
            gen_embedding = model.encode_batch(gen_sig)
        
        # Calculate cosine similarity between the embeddings
        similarity = torch.nn.functional.cosine_similarity(
            ref_embedding.squeeze(), gen_embedding.squeeze(), dim=0
        )
        
        return similarity.item()
        
    except Exception as e:
        print(f"Error in speaker similarity analysis: {e}")
        return -1.0


def analyze_speaker_similarity_campplus(
    model: Any,
    reference_audio_path: str,
    generated_audio_path: str,
    device: str = "cpu"
) -> float:
    """
    Analyze speaker similarity with the optional CAMPPlus embedding model.

    Args:
        model: CAMPPlus model instance
        reference_audio_path: Path to reference audio
        generated_audio_path: Path to generated audio
        device: Device to use for computation

    Returns:
        float: Cosine similarity between 0-ish and 1-ish, or -1.0 on error
    """
    if model is None or not CAMPLUS_AVAILABLE:
        return -1.0

    try:
        if not Path(reference_audio_path).is_file() or not Path(generated_audio_path).is_file():
            return -1.0

        try:
            import torchaudio
        except ImportError:
            print("Error: torchaudio is required for CAMPPlus speaker similarity analysis")
            return -1.0

        target_sr = 16000
        requested_device = (device or "cpu").strip().lower()
        device_str = requested_device if requested_device.startswith("cuda") and torch.cuda.is_available() else "cpu"

        def load_feature_bank(audio_path: str) -> torch.Tensor:
            signal, sample_rate = torchaudio.load(audio_path)
            if sample_rate != target_sr:
                signal = torchaudio.functional.resample(signal, sample_rate, target_sr)
            if signal.shape[0] > 1:
                signal = torch.mean(signal, dim=0, keepdim=True)
            signal = signal.to(device_str)
            features = torchaudio.compliance.kaldi.fbank(
                signal,
                num_mel_bins=80,
                dither=0,
                sample_frequency=target_sr,
            )
            return features - features.mean(dim=0, keepdim=True)

        ref_feat = load_feature_bank(reference_audio_path)
        gen_feat = load_feature_bank(generated_audio_path)

        with torch.no_grad():
            ref_embedding = model(ref_feat.unsqueeze(0))
            gen_embedding = model(gen_feat.unsqueeze(0))

        similarity = torch.nn.functional.cosine_similarity(
            ref_embedding.squeeze(), gen_embedding.squeeze(), dim=0
        )
        return similarity.item()

    except Exception as e:
        print(f"Error in CAMPPlus speaker similarity analysis: {e}")
        return -1.0


def analyze_speaker_similarity_multi_backend(
    speechbrain_model: Any,
    reference_audio_path: str,
    generated_audio_path: str,
    device: str = "cpu",
    similarity_backend: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Analyze speaker similarity using one or more optional backends.

    Returns:
        Dict[str, Any]: Final similarity score plus backend breakdown.
    """
    requested_backend = _normalize_similarity_backend(similarity_backend)
    speechbrain_score: Optional[float] = None
    campplus_score: Optional[float] = None

    if requested_backend in {"speechbrain", "fusion", "auto"} and speechbrain_model is not None and SPEECHBRAIN_AVAILABLE:
        score = analyze_speaker_similarity(
            speechbrain_model,
            reference_audio_path,
            generated_audio_path,
            device,
        )
        if _score_available(score):
            speechbrain_score = score

    if requested_backend in {"campplus", "fusion", "auto"} and initialize_campplus_similarity_model(device):
        score = analyze_speaker_similarity_campplus(
            campplus_similarity_model,
            reference_audio_path,
            generated_audio_path,
            device,
        )
        if _score_available(score):
            campplus_score = score

    backend_used = requested_backend
    similarity_score = -1.0

    if requested_backend == "speechbrain":
        similarity_score = speechbrain_score if speechbrain_score is not None else -1.0
    elif requested_backend == "campplus":
        similarity_score = campplus_score if campplus_score is not None else -1.0
    else:
        available_scores = [
            score for score in (speechbrain_score, campplus_score) if _score_available(score)
        ]
        if len(available_scores) == 2:
            similarity_score = float(sum(available_scores) / len(available_scores))
            backend_used = "fusion"
        elif speechbrain_score is not None:
            similarity_score = float(speechbrain_score)
            backend_used = "speechbrain"
        elif campplus_score is not None:
            similarity_score = float(campplus_score)
            backend_used = "campplus"
        else:
            similarity_score = -1.0
            backend_used = "unavailable"

    return {
        "similarity": similarity_score,
        "backend_used": backend_used,
        "requested_backend": requested_backend,
        "breakdown": {
            "speechbrain": speechbrain_score,
            "campplus": campplus_score,
        },
    }

def batch_similarity_analysis(
    model: Any,
    reference_audio_path: str,
    generated_audio_paths: List[str],
    device: str = "cpu"
) -> List[Tuple[str, float]]:
    """
    Perform batch similarity analysis on multiple generated audio files.
    
    Args:
        model: SpeechBrain model instance
        reference_audio_path: Path to reference audio file
        generated_audio_paths: List of paths to generated audio files
        device: Device to use for computation
    
    Returns:
        List: (audio_path, similarity_score) tuples
    """
    results = []
    
    if model is None or not SPEECHBRAIN_AVAILABLE:
        return [(-1.0) for _ in generated_audio_paths]
        
    for audio_path in generated_audio_paths:
        score = analyze_speaker_similarity(model, reference_audio_path, audio_path, device)
        results.append((audio_path, score))
        
    return results

def ensure_dirs_exist() -> Tuple[bool, str]:
    """
    Ensure required directories exist.
    
    Returns:
        Tuple: (success, message)
    """
    try:
        SOURCE_CLIPS_DIR.mkdir(parents=True, exist_ok=True)
        SPEAKERS_DIR.mkdir(parents=True, exist_ok=True)
        return True, "Directories ready"
    except Exception as e:
        return False, f"Error creating directories: {str(e)}"

def extract_audio_from_video(video_file: str, output_name: str) -> str:
    """
    Extract audio from video file and save to source_clips directory.
    
    Args:
        video_file: Path to video file
        output_name: Output filename
    
    Returns:
        str: Success/error message
    """
    if not MOVIEPY_AVAILABLE:
        return "Error: moviepy library not available"
    
    try:
        # Ensure directories exist
        success, msg = ensure_dirs_exist()
        if not success:
            return msg
        
        # Validate output name
        if not output_name.endswith('.wav'):
            output_name += '.wav'
        
        output_path = SOURCE_CLIPS_DIR / output_name
        
        # Extract audio using moviepy
        video = mp.VideoFileClip(video_file)
        audio = video.audio
        
        if audio is None:
            return "Error: No audio track found in video"
        
        # Write audio to file with high quality settings
        audio.write_audiofile(str(output_path), verbose=False, logger=None,
                            fps=44100, bitrate='192k')
        
        # Close the video and audio to free resources
        audio.close()
        video.close()
        
        return f"Success: Audio extracted to {output_name}"
        
    except Exception as e:
        return f"Error extracting audio: {str(e)}"

def trim_audio_segment(original_audio: str, output_name: str) -> str:
    """
    Trim audio segment (placeholder - would need time selection UI).
    
    Args:
        original_audio: Path to original audio file
        output_name: Output filename
    
    Returns:
        str: Success/error message
    """
    if not SCIPY_AVAILABLE:
        return "Error: scipy library not available"
    
    try:
        # Ensure directories exist
        success, msg = ensure_dirs_exist()
        if not success:
            return msg
        
        # Validate output name
        if not output_name.endswith('.wav'):
            output_name += '.wav'
        
        output_path = SOURCE_CLIPS_DIR / output_name
        
        # For now, just copy the file as a placeholder
        # In a real implementation, you'd need time selection UI
        import shutil
        shutil.copy2(original_audio, output_path)
        
        return f"Success: Audio copied to {output_name} (trimming UI not implemented)"
        
    except Exception as e:
        return f"Error processing audio: {str(e)}"

def separate_vocals(audio_data: np.ndarray, sample_rate: int) -> np.ndarray:
    """
    Separate vocals from background using SpeechBrain's Sepformer model.
    
    Args:
        audio_data: Audio data as numpy array
        sample_rate: Sample rate of the audio
    
    Returns:
        np.ndarray: Separated vocal track
    """
    if not SPEECHBRAIN_SEPARATION_AVAILABLE or not torch.cuda.is_available():
        return audio_data
    
    try:
        # Load the separation model
        load_options = {
            "source": "speechbrain/sepformer-whamr",
            "savedir": str(PRETRAINED_MODELS_DIR / "sepformer-whamr"),
        }
        local_strategy = _speechbrain_local_strategy()
        if local_strategy is not None:
            load_options["local_strategy"] = local_strategy
        model = separator.from_hparams(**load_options)
        
        # Convert to tensor format expected by SpeechBrain
        audio_tensor = torch.tensor(audio_data).float()
        if len(audio_tensor.shape) == 1:
            audio_tensor = audio_tensor.unsqueeze(0).unsqueeze(0)  # [batch, channels, samples]
        else:
            audio_tensor = audio_tensor.unsqueeze(0)  # [batch, channels, samples]
        
        # Separate sources
        separated_sources = model.separate_batch(audio_tensor)
        
        # Return the first source (typically vocals)
        vocals = separated_sources[:, 0, :].squeeze().numpy()
        return vocals
        
    except Exception as e:
        print(f"Vocal separation failed: {e}")
        return audio_data

def process_all_source_clips(use_noise_reduction: bool = False,
                           use_vocal_separation: bool = False,
                           normalization_strength: float = 0.5,
                           noise_reduction_strength: float = 0.5,
                           noise_reduction_backend: str = "auto") -> Generator[str, None, None]:
    """
    Process all source clips through vocal separation and normalization.
    
    Args:
        use_noise_reduction: Whether to apply noise reduction
        use_vocal_separation: Whether to use SpeechBrain for vocal separation
        normalization_strength: Strength of normalization (0.0 to 1.0)
        noise_reduction_strength: Strength of noise reduction (0.0 to 1.0)
        noise_reduction_backend: deepfilter or classic; legacy auto means deepfilter
    
    Yields:
        str: Progress updates
    """
    # Ensure directories exist
    success, msg = ensure_dirs_exist()
    if not success:
        yield f"Error: {msg}"
        return
    
    # Get list of files to process
    source_files = list(SOURCE_CLIPS_DIR.glob("*.wav"))
    speaker_files = {f.name for f in SPEAKERS_DIR.glob("*.wav")}
    
    # Filter files that haven't been processed yet
    files_to_process = [f for f in source_files if f.name not in speaker_files]
    
    if not files_to_process:
        yield "No new files to process"
        return
    
    yield f"Found {len(files_to_process)} files to process"
    yield f"Source files: {[f.name for f in source_files]}"
    yield f"Speaker files: {list(speaker_files)}"
    yield f"Files to process: {[f.name for f in files_to_process]}"
    
    for i, source_file in enumerate(files_to_process):
        try:
            yield f"Processing {source_file.name} ({i+1}/{len(files_to_process)})"
            yield f"File size: {source_file.stat().st_size} bytes"
            
            # Read audio file
            if SCIPY_AVAILABLE:
                sample_rate, audio_data = wavfile.read(source_file)
                yield f"Original: {sample_rate}Hz, shape: {audio_data.shape}, dtype: {audio_data.dtype}"
                
                # Convert to mono if stereo
                if len(audio_data.shape) > 1:
                    yield "Converting stereo to mono..."
                    audio_data = np.mean(audio_data, axis=1)
                    yield f"Mono shape: {audio_data.shape}"
                
                # Apply vocal separation if requested
                if use_vocal_separation:
                    yield f"Applying vocal separation using SpeechBrain..."
                    audio_data = separate_vocals(audio_data, sample_rate)
                    yield "Vocal separation completed"
                
                # Apply noise reduction if requested with controlled strength
                if use_noise_reduction:
                    requested_backend = (noise_reduction_backend or "auto").strip().lower()
                    resolved_backend = "deepfilter" if requested_backend == "auto" else requested_backend

                    if resolved_backend == "deepfilter":
                        yield f"Applying DeepFilterNet cleanup (strength: {noise_reduction_strength:.2f})..."
                        deepfilter_audio = apply_deepfilter_noise_reduction(
                            audio_data,
                            sample_rate,
                            noise_reduction_strength=noise_reduction_strength,
                        )
                        if deepfilter_audio is not None:
                            audio_data = deepfilter_audio
                            yield "DeepFilterNet cleanup completed"
                        else:
                            raise AudioRestorationError(
                                "DeepFilterNet could not load or complete inference during batch cleanup. "
                                "No alternate processor was used.",
                                details={
                                    "provider_engine_id": "deepfilternet-restoration",
                                    "model_id": "deepfilternet-3",
                                    "source_filename": source_file.name,
                                    "fallback_used": False,
                                },
                            )
                    elif NOISEREDUCE_AVAILABLE:
                        yield f"Applying classic noise reduction (strength: {noise_reduction_strength:.2f})..."
                        audio_data = nr.reduce_noise(y=audio_data, sr=sample_rate, prop_decrease=noise_reduction_strength)
                        yield "Classic noise reduction completed"
                    else:
                        raise AudioRestorationError(
                            "Classic noise reduction was selected, but its dependency is unavailable.",
                            details={
                                "processor_id": "classic-noisereduce",
                                "source_filename": source_file.name,
                                "fallback_used": False,
                            },
                        )
                
                # Apply normalization with controlled strength
                yield f"Applying normalization (strength: {normalization_strength:.2f})..."
                
                # Convert to float32 for safe processing
                if np.issubdtype(audio_data.dtype, np.integer):
                    # Convert integer data to float32 in [-1, 1] range
                    audio_data = audio_data.astype(np.float32) / 32768.0
                
                # Apply normalization based on strength parameter
                max_val = np.max(np.abs(audio_data))
                if max_val > 0:  # Avoid division by zero
                    # Scale normalization based on strength parameter
                    target_max = 0.1 + (0.9 * normalization_strength)  # Range: 0.1 to 1.0
                    if max_val < target_max:
                        audio_data = audio_data / max_val * target_max
                
                # Convert back to 16-bit PCM
                audio_data = (audio_data * 32767).astype(np.int16)
                
                # Save processed audio with consistent sample rate
                output_path = SPEAKERS_DIR / source_file.name
                wavfile.write(output_path, sample_rate, audio_data)  # Keep original sample rate
                yield f"Saved to: {output_path}"
                
                # Verify the file was created
                if output_path.exists():
                    yield f"✓ Successfully processed {source_file.name} -> {output_path.name}"
                    yield f"Output file size: {output_path.stat().st_size} bytes"
                else:
                    yield f"✗ ERROR: Output file {output_path} was not created!"
                
            else:
                # Fallback: just copy the file if scipy not available
                output_path = SPEAKERS_DIR / source_file.name
                shutil.copy2(source_file, output_path)
                yield f"✓ Copied {source_file.name} (scipy not available)"
                
        except Exception as e:
            yield f"✗ Error processing {source_file.name}: {str(e)}"
            yield f"Error details: {traceback.format_exc()}"
            continue
    
    # Final verification
    processed_files = list(SPEAKERS_DIR.glob("*.wav"))
    yield f"Processing complete! Final speaker files: {[f.name for f in processed_files]}"

def refresh_speaker_lists() -> Tuple[str, str]:
    """
    Refresh and return formatted lists of source clips and speakers.
    
    Returns:
        Tuple: (source_clips_list, speakers_list)
    """
    # Ensure directories exist
    ensure_dirs_exist()
    
    # Get source clips
    source_files = list(SOURCE_CLIPS_DIR.glob("*.wav"))
    source_list = "\n".join([f"• {f.name} ({f.stat().st_size / 1024:.1f} KB)" 
                           for f in sorted(source_files, key=lambda x: x.name)])
    
    if not source_list:
        source_list = "No source clips found"
    
    # Get speakers
    speaker_files = list(SPEAKERS_DIR.glob("*.wav"))
    speaker_list = "\n".join([f"• {f.name} ({f.stat().st_size / 1024:.1f} KB)" 
                            for f in sorted(speaker_files, key=lambda x: x.name)])
    
    if not speaker_list:
        speaker_list = "No speaker files found"
    
    return source_list, speaker_list

def check_audio_quality(audio_path: str) -> str:
    """
    Check basic audio quality metrics for debugging.
    
    Args:
        audio_path: Path to audio file
    
    Returns:
        str: Quality information string
    """
    if not SCIPY_AVAILABLE:
        return "scipy not available for quality checking"
    
    try:
        sample_rate, audio_data = wavfile.read(audio_path)
        
        info = f"Sample rate: {sample_rate} Hz\n"
        if len(audio_data.shape) > 1:
            info += f"Channels: {audio_data.shape[1]}\n"
            info += f"Duration: {len(audio_data) / sample_rate:.2f} seconds\n"
            info += f"Data type: {audio_data.dtype}\n"
            info += f"Max amplitude: {np.max(np.abs(audio_data))}\n"
        else:
            info += f"Channels: 1\n"
            info += f"Duration: {len(audio_data) / sample_rate:.2f} seconds\n"
            info += f"Data type: {audio_data.dtype}\n"
            info += f"Max amplitude: {np.max(np.abs(audio_data))}\n"
        
        return info
        
    except Exception as e:
        return f"Error checking audio quality: {str(e)}"

# Additional imports for robotic speech detection
try:
    import librosa
    import scipy.signal as signal
    import scipy.stats as stats
    LIBROSA_AVAILABLE = True
except ImportError:
    LIBROSA_AVAILABLE = False
    print("Warning: librosa not available. Robotic speech detection will be disabled.")


def _clamp_unit_interval(value: float) -> float:
    try:
        return max(0.0, min(1.0, float(value)))
    except (TypeError, ValueError):
        return 0.0


def _smoothstep(value: float, edge0: float, edge1: float) -> float:
    if edge1 <= edge0:
        return 1.0 if value >= edge1 else 0.0
    ratio = _clamp_unit_interval((value - edge0) / (edge1 - edge0))
    return ratio * ratio * (3.0 - 2.0 * ratio)


def _inverse_smoothstep(value: float, edge0: float, edge1: float) -> float:
    return 1.0 - _smoothstep(value, edge0, edge1)


def _band_extremeness_score(
    value: float,
    *,
    inner_low: float,
    inner_high: float,
    outer_low: float,
    outer_high: float,
) -> float:
    if value < inner_low:
        return 1.0 - _smoothstep(value, outer_low, inner_low)
    if value > inner_high:
        return _smoothstep(value, inner_high, outer_high)
    return 0.0


def _calculate_robotic_speech_score(
    *,
    pitch_variability: Optional[float],
    flux_variability: float,
    energy_variability: float,
    zcr_variability: float,
    onset_rate: float,
) -> float:
    """
    Convert lightweight prosody features into a softer 0-1 roboticity score.

    The earlier implementation clipped most real-world clips into the same
    extreme sub-scores, which made the final result collapse around ~0.25.
    These smoother bands keep the score responsive without pretending to be a
    perfect perceptual model.
    """
    pitch_flatness_score = (
        0.45
        if pitch_variability is None
        else _inverse_smoothstep(pitch_variability, 0.6, 1.8)
    )
    energy_flatness_score = _inverse_smoothstep(energy_variability, 0.14, 0.38)
    zcr_flatness_score = _inverse_smoothstep(zcr_variability, 0.10, 0.32)
    onset_density_score = _smoothstep(onset_rate, 4.2, 6.4)
    flux_extremeness_score = _band_extremeness_score(
        flux_variability,
        inner_low=0.15,
        inner_high=0.95,
        outer_low=0.03,
        outer_high=1.6,
    )

    robotic_score = (
        pitch_flatness_score * 0.30 +
        energy_flatness_score * 0.28 +
        zcr_flatness_score * 0.14 +
        onset_density_score * 0.18 +
        flux_extremeness_score * 0.10
    )

    return _clamp_unit_interval(robotic_score)

def detect_robotic_speech(audio_path: str) -> float:
    """
    Detect robotic speech characteristics using spectral and prosodic analysis.
    Returns robotic score (0.0 = natural, 1.0 = highly robotic)
    """
    if not LIBROSA_AVAILABLE or not SCIPY_AVAILABLE:
        return 0.0  # Return neutral score if dependencies not available
    
    try:
        # Load audio file
        y, sr = librosa.load(audio_path, sr=16000)
        if len(y) == 0:
            return 0.0

        duration_seconds = max(len(y) / float(sr), 1e-6)
        hop_length = 256

        # 1. Pitch variability analysis.
        # Use a framewise f0 estimate instead of raw piptrack bins so the
        # score reflects contour movement rather than pitch bin spread.
        try:
            f0 = librosa.yin(y, fmin=65, fmax=400, sr=sr, frame_length=2048, hop_length=hop_length)
            voiced_f0 = f0[np.isfinite(f0) & (f0 > 0)]
            if len(voiced_f0) >= 8:
                semitone_offsets = 12.0 * np.log2(voiced_f0 / np.median(voiced_f0))
                pitch_variability = float(np.std(semitone_offsets))
            else:
                pitch_variability = None
        except Exception:
            pitch_variability = None

        # 2. Spectral flux analysis.
        spectral_flux = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop_length)
        flux_variability = float(np.std(spectral_flux) / np.mean(spectral_flux)) if np.mean(spectral_flux) > 0 else 0.0

        # 3. Energy dynamics (robotic speech often has flatter energy movement).
        rms_energy = librosa.feature.rms(y=y, hop_length=hop_length)[0]
        energy_variability = float(np.std(rms_energy) / np.mean(rms_energy)) if np.mean(rms_energy) > 0 else 0.0

        # 4. Zero-crossing rate stability.
        zcr = librosa.feature.zero_crossing_rate(y=y, hop_length=hop_length)[0]
        zcr_variability = float(np.std(zcr) / np.mean(zcr)) if np.mean(zcr) > 0 else 0.0

        # 5. Onset density acts as a rough speaking-rate proxy. Very dense
        # transient patterns often line up with rushed or machine-gun delivery.
        onset_frames = librosa.onset.onset_detect(y=y, sr=sr, hop_length=hop_length, backtrack=False, units="frames")
        onset_rate = float(len(onset_frames) / duration_seconds)

        robotic_score = _calculate_robotic_speech_score(
            pitch_variability=pitch_variability,
            flux_variability=flux_variability,
            energy_variability=energy_variability,
            zcr_variability=zcr_variability,
            onset_rate=onset_rate,
        )

        return _clamp_unit_interval(robotic_score)
        
    except Exception as e:
        print(f"Error in robotic speech detection: {e}")
        return 0.0

def analyze_speaker_similarity_with_quality(
    model: Any,
    reference_audio_path: str,
    generated_audio_path: str,
    device: str = "cpu",
    similarity_backend: Optional[str] = None,
    intended_text: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Enhanced similarity analysis with robotic speech detection.
    Returns comprehensive quality assessment.
    """
    # Get traditional similarity score
    similarity_result = analyze_speaker_similarity_multi_backend(
        model,
        reference_audio_path,
        generated_audio_path,
        device=device,
        similarity_backend=similarity_backend,
    )
    similarity_score = similarity_result["similarity"]
    
    # Get robotic detection score
    robotic_score = detect_robotic_speech(generated_audio_path)

    judge_report = build_quality_judge_report(
        generated_audio_path,
        reference_audio_path=reference_audio_path,
        intended_text=intended_text,
        similarity_result=similarity_result,
        robotic_score=robotic_score,
    )
    quality_score = judge_report["scores"]["overall"]
    
    return {
        'similarity': similarity_score,
        'robotic_score': robotic_score,
        'quality_score': quality_score,
        'similarity_backend_used': similarity_result["backend_used"],
        'similarity_requested_backend': similarity_result["requested_backend"],
        'similarity_breakdown': similarity_result["breakdown"],
        'audio_health': judge_report["audio_health"],
        'quality_verdict': judge_report["verdict"],
        'quality_recommendations': judge_report["recommendations"],
        'judge_report': judge_report,
    }

def concatenate_audio_files(
    audio_files: List[str],
    output_path: str,
    overlap_plan_text: Optional[str] = None,
    output_format: Optional[str] = None,
    output_bitrate_kbps: int = 192,
    normalize_segments: bool = True,
    target_level_dbfs: float = -19.0,
    peak_limit_dbfs: float = -1.0,
    normalize_final_mix: bool = True,
    trim_leading_silence: bool = True,
    trim_trailing_silence: bool = True,
    trim_silence_threshold_dbfs: float = -42.0,
    trim_min_silence_len_ms: int = 120,
    fade_in_ms: int = 0,
    fade_out_ms: int = 60,
    scene_pacing_profile: str = "balanced",
    scene_gap_ms: int = 140,
    respect_punctuation_pauses: bool = True,
    line_texts: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """
    Concatenate multiple audio files into a single file.
    
    Args:
        audio_files: List of paths to audio files to concatenate
        output_path: Path for the output concatenated audio file
        
    Returns:
        bool: True if successful, False otherwise
    """
    if not PYDUB_AVAILABLE:
        print("Error: pydub not available for audio concatenation")
        return False
        
    try:
        print(f"DEBUG: Concatenating {len(audio_files)} audio files")
        if not audio_files:
            print("DEBUG: No audio files to concatenate")
            return False

        from .audio_mixing import mix_audio_files

        result = mix_audio_files(
            audio_files,
            output_path,
            overlap_plan_text=overlap_plan_text,
            output_format=output_format,
            output_bitrate_kbps=output_bitrate_kbps,
            normalize_segments=normalize_segments,
            target_level_dbfs=target_level_dbfs,
            peak_limit_dbfs=peak_limit_dbfs,
            normalize_final_mix=normalize_final_mix,
            trim_leading_silence=trim_leading_silence,
            trim_trailing_silence=trim_trailing_silence,
            trim_silence_threshold_dbfs=trim_silence_threshold_dbfs,
            trim_min_silence_len_ms=trim_min_silence_len_ms,
            fade_in_ms=fade_in_ms,
            fade_out_ms=fade_out_ms,
            scene_pacing_profile=scene_pacing_profile,
            scene_gap_ms=scene_gap_ms,
            respect_punctuation_pauses=respect_punctuation_pauses,
            line_texts=line_texts,
        )
        if result.get("success"):
            print(f"DEBUG: Exported concatenated audio to: {output_path}")
            print(f"DEBUG: Mix plan applied: {result.get('plan_applied', False)}")
            print(f"DEBUG: Segment leveling applied: {result.get('normalization', {}).get('normalize_segments', False)}")
            return result

        print("DEBUG: Failed to create concatenated audio file")
        return {"success": False, "output_path": output_path}
            
    except Exception as e:
        print(f"Error concatenating audio files: {str(e)}")
        traceback.print_exc()
        return {"success": False, "output_path": output_path, "error": str(e)}

# Initialize the model if SpeechBrain is available
if SPEECHBRAIN_AVAILABLE:
    device = SPEAKER_ANALYSIS_DEVICE
    initialize_speaker_model(device)

# Initialize directories on import
ensure_dirs_exist()
