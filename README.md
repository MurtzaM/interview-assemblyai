# AssemblyAI STT and TTS reference app

A minimal reference application prepared for Relay by the AssemblyAI FDE team. It demonstrates AssemblyAI’s streaming Speech-to-Text (STT) and Text-to-Speech (TTS) capabilities using a simple FastAPI Python backend and plain JavaScript frontend.

The application includes live microphone transcription and text-to-speech generation with browser playback. It is intended to help Relay engineers understand, test, and validate the AssemblyAI integration. 

The AssemblyAI API key is securely stored on the backend as an environment variable and is never exposed to the browser.

## Tech stack

- **Backend:** Python with FastAPI, served locally by Uvicorn.
- **AssemblyAI integration:** The official AssemblyAI Python SDK handles real-time STT over a WebSocket and TTS synthesis through the backend.
- **Frontend:** Plain HTML, CSS, and JavaScript; no frontend framework or build step.
- **Audio flow:** The browser captures microphone audio and streams 16 kHz PCM to the backend for transcription. For TTS, the browser sends text to the backend and plays the returned WAV audio.
- **Credentials:** `ASSEMBLYAI_API_KEY` is read by the backend from the environment and is not included in frontend requests to AssemblyAI.

## Requirements

- Python 3.10 or newer
- An AssemblyAI API key with access to real-time transcription and TTS. [Sign up here for an API key](https://www.assemblyai.com/dashboard/signup).

## Run locally

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
export ASSEMBLYAI_API_KEY="your-assemblyai-api-key"
uvicorn main:app --reload
```

Open [http://localhost:8000](http://localhost:8000) for Streaming STT or [http://localhost:8000/tts](http://localhost:8000/tts) for Text-to-Speech. The browser will ask for microphone permission on the STT page. Microphone access requires HTTPS or localhost.

The STT page sends 16 kHz PCM microphone audio to the FastAPI WebSocket, which uses the AssemblyAI Python SDK's async real-time transcriber. The TTS page posts text to the backend; the backend uses the SDK to return a WAV file for browser playback. The default TTS voice is `aai-jane`.
