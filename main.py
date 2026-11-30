import logging
import os
from pathlib import Path

import assemblyai as aai
import httpx
from assemblyai.streaming.v3 import (
    AsyncRealTimeTranscriber,
    RealTimeError,
    RealTimeEvents,
    RealTimeParameters,
    RealTimeTranscriberOptions,
    TurnEvent,
)
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

BASE_DIR = Path(__file__).parent
app = FastAPI(title="AssemblyAI STT and TTS reference app")
app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")


class SpeechRequest(BaseModel):
    text: str = Field(min_length=1, max_length=5000)


def get_api_key() -> str:
    # Keep credentials backend-only; the browser talks to this app, not AssemblyAI.
    api_key = os.getenv("ASSEMBLYAI_API_KEY")
    if not api_key:
        raise HTTPException(
            status_code=500,
            detail="Set the ASSEMBLYAI_API_KEY environment variable on the backend.",
        )
    return api_key


@app.get("/")
async def streaming_page() -> FileResponse:
    return FileResponse(BASE_DIR / "static" / "index.html")


@app.get("/tts")
async def tts_page() -> FileResponse:
    return FileResponse(BASE_DIR / "static" / "tts.html")


@app.post("/api/tts")
async def generate_speech(request: SpeechRequest) -> Response:
    text = request.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Enter some text to generate speech.")

    tts = aai.TextToSpeech(api_key=get_api_key())
    try:
        # synthesize() is synchronous, so run it off the event loop; WAV output
        # can be played directly by the browser's <audio> element.
        result = await run_in_threadpool(
            tts.synthesize,
            text,
            aai.TTSConfig(voice_id="aai-jane", container=aai.TTSContainer.wav),
        )
    except aai.TTSError as exc:
        logger.exception("AssemblyAI rejected the TTS request")
        raise HTTPException(
            status_code=502,
            detail="AssemblyAI could not generate speech. Check your API key and TTS access.",
        ) from exc
    except httpx.HTTPError as exc:
        logger.exception("Could not reach AssemblyAI TTS")
        raise HTTPException(
            status_code=502, detail="Could not reach AssemblyAI to generate speech."
        ) from exc
    finally:
        tts.close()

    return Response(content=result.audio, media_type="audio/wav")


@app.websocket("/ws/transcribe")
async def transcribe(websocket: WebSocket) -> None:
    await websocket.accept()
    api_key = os.getenv("ASSEMBLYAI_API_KEY")
    if not api_key:
        await websocket.send_json(
            {
                "type": "error",
                "message": "Set the ASSEMBLYAI_API_KEY environment variable on the backend.",
            }
        )
        await websocket.close(code=1011)
        return

    async def send_turn(_client: AsyncRealTimeTranscriber, event: TurnEvent) -> None:
        # Relay both partial and completed turns so the browser can update live.
        await websocket.send_json(
            {
                "type": "turn",
                "text": event.transcript,
                "end_of_turn": event.end_of_turn,
            }
        )

    connection_error: RealTimeError | None = None

    async def send_error(_client: AsyncRealTimeTranscriber, error: RealTimeError) -> None:
        nonlocal connection_error
        connection_error = error

        if error.code in (401, 403):
            message = (
                "AssemblyAI rejected streaming authentication. Check that the "
                "backend API key is valid and has streaming access."
            )
        elif error.code is not None:
            message = str(error) or f"AssemblyAI streaming error (code {error.code})."
        else:
            message = (
                "Could not connect to AssemblyAI streaming. Check the network "
                "connection and try again."
            )

        logger.error("AssemblyAI streaming connection failed: %s", message)
        await websocket.send_json({"type": "error", "message": message})

    async def audio_chunks():
        # The browser sends mono 16 kHz signed 16-bit PCM as binary WebSocket frames.
        while True:
            try:
                yield await websocket.receive_bytes()
            except WebSocketDisconnect:
                return

    # Allow time for the upstream WebSocket handshake; the SDK reports failures
    # through its Error event, including failures where connect() returns.
    options = RealTimeTranscriberOptions(api_key=api_key, connect_timeout=10.0)
    async with AsyncRealTimeTranscriber(options) as transcriber:
        transcriber.on(RealTimeEvents.Turn, send_turn)
        transcriber.on(RealTimeEvents.Error, send_error)
        await transcriber.connect(
            RealTimeParameters(sample_rate=16000, speech_model="universal-3-5-pro")
        )
        if connection_error is not None:
            await websocket.close(code=1011)
            return
        await websocket.send_json({"type": "ready"})
        await transcriber.stream(audio_chunks())
