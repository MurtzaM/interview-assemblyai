# AssemblyAI STT and TTS reference app

A minimal reference application prepared for Relay by the AssemblyAI FDE team. It demonstrates AssemblyAI’s streaming Speech-to-Text (STT) and Text-to-Speech (TTS) capabilities using a simple FastAPI Python backend and plain JavaScript frontend.

The application includes live microphone transcription and text-to-speech generation with browser playback. It is intended to help Relay engineers understand, test, and validate the AssemblyAI integration. 

The AssemblyAI API key is securely stored on the backend as an environment variable and is never exposed to the browser.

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
